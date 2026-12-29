//! Hears every key and click on the computer, on its own thread, and does as little as possible there:
//! Windows removes a hook that is slow. What was typed is never kept or sent anywhere.
use super::{main_window, now_us, own_pids, send, stop, window, ARMED, LAST_INPUT_US, USER_ACTIVE, WORKS_IN};
use crate::guard::{source, DoubleEsc, Source, HOLD_MS};
use serde_json::json;
use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::mpsc;
use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::StationsAndDesktops::{CloseDesktop, GetUserObjectInformationW, OpenInputDesktop, DESKTOP_CONTROL_FLAGS, DESKTOP_READOBJECTS, UOI_NAME};
use windows::Win32::UI::WindowsAndMessaging::*;

static OPEN: AtomicBool = AtomicBool::new(false);
static MUTE: AtomicBool = AtomicBool::new(false);
pub fn listen(open: bool, mute: bool) {
    OPEN.store(open, SeqCst);
    MUTE.store(mute, SeqCst);
}

struct Ears {
    esc: DoubleEsc,
    down: [bool; 256],
    /// The shortcut key that is down, its report and the timer that turns it into a hold.
    shortcut: Option<(u32, &'static str, usize)>,
    from: Option<POINT>,
    last_move_us: u64,
}
thread_local! {
    static EARS: RefCell<Ears> = const { RefCell::new(Ears { esc: DoubleEsc::new(), down: [false; 256], shortcut: None, from: None, last_move_us: 0 }) };
}

pub fn start() -> bool {
    let (tell, told) = mpsc::channel();
    std::thread::spawn(move || unsafe {
        let module = GetModuleHandleW(None).ok().map(Into::into);
        let keys = SetWindowsHookExW(WH_KEYBOARD_LL, Some(on_key), module, 0);
        let mouse = SetWindowsHookExW(WH_MOUSE_LL, Some(on_mouse), module, 0);
        let ok = keys.is_ok() && mouse.is_ok();
        let _ = tell.send(ok);
        if !ok {
            return;
        }
        let watch = SetTimer(None, 0, 500, None);
        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).as_bool() {
            if message.message != WM_TIMER {
                continue;
            }
            if message.wParam.0 == watch {
                if ARMED.load(SeqCst) && !on_normal_desktop() {
                    stop();
                    send(json!({ "event": "locked" }));
                }
                continue;
            }
            let _ = KillTimer(None, message.wParam.0);
            EARS.with_borrow_mut(|ears| {
                if let Some((_, name, timer)) = &mut ears.shortcut {
                    if *timer == message.wParam.0 {
                        *timer = 0;
                        send(json!({ "event": "hotkey", "name": name, "state": "held" }));
                    }
                }
            });
        }
    });
    told.recv().unwrap_or(false)
}

/// The lock screen and the administrator question are other desktops; no key is heard there.
fn on_normal_desktop() -> bool {
    unsafe {
        let Ok(desktop) = OpenInputDesktop(DESKTOP_CONTROL_FLAGS(0), false, DESKTOP_READOBJECTS) else { return false };
        let mut name = [0u16; 64];
        let read = GetUserObjectInformationW(HANDLE(desktop.0), UOI_NAME, Some(name.as_mut_ptr().cast()), size_of_val(&name) as u32, None);
        let _ = CloseDesktop(desktop);
        read.is_ok() && String::from_utf16_lossy(&name).trim_end_matches('\0').eq_ignore_ascii_case("default")
    }
}

/// Over Ghost Bot, whose buttons pause nothing. While the bot works in its main window, that is an app like any other.
fn over_own(root: HWND) -> bool {
    let hwnd = root.0 as isize;
    own_pids().contains(&window::pid(root)) && !(hwnd == main_window() && hwnd == WORKS_IN.load(SeqCst))
}

/// `press` pauses the bot, `move` only makes it wait.
fn person(kind: &str, own: bool) {
    USER_ACTIVE.store(true, SeqCst);
    send(json!({ "event": "user_input", "kind": kind, "own": own }));
}

unsafe extern "system" fn on_key(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let k = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        let who = source(k.flags.contains(LLKHF_INJECTED), k.dwExtraInfo);
        let down = matches!(wparam.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
        if who != Source::Own && EARS.with_borrow_mut(|ears| hear(ears, k.vkCode, down, who, u64::from(k.time))) {
            return LRESULT(1);
        }
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

/// True keeps the key from the app in front.
fn hear(ears: &mut Ears, code: u32, down: bool, who: Source, at_ms: u64) -> bool {
    let slot = (code & 0xFF) as usize;
    let repeat = down && ears.down[slot];
    ears.down[slot] = down;
    if !down {
        if let Some((held, name, timer)) = ears.shortcut {
            if held == code {
                ears.shortcut = None;
                if timer != 0 {
                    let _ = unsafe { KillTimer(None, timer) };
                }
                send(json!({ "event": "hotkey", "name": name, "state": "up" }));
                return true;
            }
        }
        return false;
    }
    if ears.esc.key_down(code == 0x1B, repeat, who, at_ms) && ARMED.load(SeqCst) {
        let heard = now_us();
        stop();
        send(json!({ "event": "stopped" }));
        // How fast it was, for the check on a real computer: read once the act has surely ended.
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(400));
            send(json!({ "event": "stop_time", "escAtUs": heard, "lastInputAtUs": LAST_INPUT_US.load(SeqCst) }));
        });
        return false;
    }
    let ctrl = ears.down[0xA2] || ears.down[0xA3] || ears.down[0x11];
    let alt = ears.down[0xA4] || ears.down[0xA5] || ears.down[0x12];
    let name = match code {
        0x47 if OPEN.load(SeqCst) => Some("open"),
        0x4D if MUTE.load(SeqCst) => Some("mute"),
        _ => None,
    };
    if let (Some(name), true, true) = (name, ctrl, alt) {
        if !repeat {
            let timer = unsafe { SetTimer(None, 0, HOLD_MS as u32, None) };
            ears.shortcut = Some((code, name, timer));
            send(json!({ "event": "hotkey", "name": name, "state": "down" }));
        }
        return true;
    }
    if who == Source::Physical && !repeat && ARMED.load(SeqCst) {
        // Ctrl, Alt and Shift alone may be the start of a shortcut: the bot waits, but is not paused.
        let modifier = matches!(code, 0x10..=0x12 | 0xA0..=0xA5);
        person(if modifier { "move" } else { "press" }, over_own(unsafe { GetForegroundWindow() }));
    }
    false
}

unsafe extern "system" fn on_mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 && ARMED.load(SeqCst) {
        let m = unsafe { &*(lparam.0 as *const MSLLHOOKSTRUCT) };
        let who = source(m.flags & LLMHF_INJECTED != 0, m.dwExtraInfo);
        if who != Source::Physical {
            // The bot put the pointer somewhere else: the person's next move is measured from there.
            EARS.with_borrow_mut(|ears| ears.from = Some(m.pt));
        } else {
            let own = || over_own(unsafe { GetAncestor(WindowFromPoint(m.pt), GA_ROOT) });
            match wparam.0 as u32 {
                WM_MOUSEMOVE => EARS.with_borrow_mut(|ears| {
                    // A desk that shakes is not a person.
                    let from = *ears.from.get_or_insert(m.pt);
                    if (from.x - m.pt.x).abs() + (from.y - m.pt.y).abs() < 4 {
                        return;
                    }
                    ears.from = Some(m.pt);
                    USER_ACTIVE.store(true, SeqCst);
                    let now = now_us();
                    if now - ears.last_move_us > 100_000 {
                        ears.last_move_us = now;
                        person("move", own());
                    }
                }),
                WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN | WM_MOUSEWHEEL | WM_MOUSEHWHEEL => person("press", own()),
                _ => {}
            }
        }
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}
