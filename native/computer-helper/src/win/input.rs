use super::{now_us, Outcome, LAST_INPUT_US, STARTED};
use crate::guard::OWN_TAG;
use std::sync::atomic::Ordering::SeqCst;
use std::sync::Mutex;
use std::thread::sleep;
use std::time::Duration;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_SWAPBUTTON, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN};

type Ready<'a> = &'a dyn Fn(Option<(i32, i32)>) -> Outcome<()>;

/// What this program holds down right now.
static HELD: Mutex<Vec<Held>> = Mutex::new(Vec::new());
#[derive(Clone, Copy, PartialEq)]
enum Held {
    Key(u16),
    Button(MOUSE_EVENT_FLAGS),
}

/// Lets go when an act ends, however it ends.
struct Release;
impl Drop for Release {
    fn drop(&mut self) {
        release_all();
    }
}

pub fn release_all() {
    let held: Vec<Held> = std::mem::take(&mut *HELD.lock().unwrap_or_else(|e| e.into_inner()));
    for one in held.into_iter().rev() {
        let _ = send(match one {
            Held::Key(code) => key(code, KEYEVENTF_KEYUP),
            Held::Button(up) => mouse(0, 0, 0, up),
        });
    }
}
fn hold(one: Held) {
    STARTED.store(true, SeqCst);
    HELD.lock().unwrap_or_else(|e| e.into_inner()).push(one);
}
fn let_go(one: Held) {
    HELD.lock().unwrap_or_else(|e| e.into_inner()).retain(|h| *h != one);
}

fn send(input: INPUT) -> Outcome<()> {
    let sent = unsafe { SendInput(&[input], size_of::<INPUT>() as i32) };
    LAST_INPUT_US.store(now_us(), SeqCst);
    if sent == 1 { Ok(()) } else { Err(("failed", "Windows refused the click or key.".into())) }
}

fn key(code: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    let extended = matches!(code, 0x21..=0x28 | 0x2E);
    let scan = unsafe { MapVirtualKeyW(u32::from(code), MAPVK_VK_TO_VSC) } as u16;
    let flags = if extended { flags | KEYEVENTF_EXTENDEDKEY } else { flags };
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(code), wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: OWN_TAG } } }
}
fn letter(unit: u16, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(0), wScan: unit, dwFlags: flags | KEYEVENTF_UNICODE, time: 0, dwExtraInfo: OWN_TAG } } }
}
fn mouse(dx: i32, dy: i32, data: i32, flags: MOUSE_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_MOUSE, Anonymous: INPUT_0 { mi: MOUSEINPUT { dx, dy, mouseData: data as u32, dwFlags: flags, time: 0, dwExtraInfo: OWN_TAG } } }
}

/// A key no app uses, only so that Windows counts this program as the one with the latest input.
pub fn nudge() {
    let _ = send(key(0xE8, KEYBD_EVENT_FLAGS(0)));
    let _ = send(key(0xE8, KEYEVENTF_KEYUP));
}

fn move_to((x, y): (i32, i32)) -> Outcome<()> {
    let (left, top, width, height) = unsafe {
        (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN), GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN))
    };
    // 0 to 65535 across all screens; the middle of the pixel, so rounding cannot land on its neighbour.
    let scale = |v: i32, start: i32, size: i32| (((i64::from(v - start) * 2 + 1) * 65536) / (i64::from(size.max(1)) * 2)) as i32;
    send(mouse(scale(x, left, width), scale(y, top, height), 0, MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK))
}

fn buttons(right: bool) -> (MOUSE_EVENT_FLAGS, MOUSE_EVENT_FLAGS) {
    // Someone left-handed may have swapped them, and Windows swaps sent clicks too.
    if right != (unsafe { GetSystemMetrics(SM_SWAPBUTTON) } != 0) { (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP) } else { (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP) }
}

pub fn click(place: (i32, i32), right: bool, double: bool, ready: Ready) -> Outcome<()> {
    ready(Some(place))?;
    let _release = Release;
    move_to(place)?;
    sleep(Duration::from_millis(30));
    let (down, up) = buttons(right);
    for turn in 0..if double { 2 } else { 1 } {
        if turn > 0 {
            sleep(Duration::from_millis(60));
        }
        ready(Some(place))?;
        hold(Held::Button(up));
        send(mouse(0, 0, 0, down))?;
        sleep(Duration::from_millis(25));
        send(mouse(0, 0, 0, up))?;
        let_go(Held::Button(up));
    }
    Ok(())
}

pub fn drag(from: (i32, i32), to: (i32, i32), ready: Ready) -> Outcome<()> {
    ready(Some(to))?;
    ready(Some(from))?;
    let _release = Release;
    move_to(from)?;
    sleep(Duration::from_millis(40));
    ready(Some(from))?;
    let (down, up) = buttons(false);
    hold(Held::Button(up));
    send(mouse(0, 0, 0, down))?;
    for step in 1..=20 {
        sleep(Duration::from_millis(15));
        let place = (from.0 + (to.0 - from.0) * step / 20, from.1 + (to.1 - from.1) * step / 20);
        ready(Some(place))?;
        move_to(place)?;
    }
    sleep(Duration::from_millis(60));
    ready(Some(to))?;
    send(mouse(0, 0, 0, up))?;
    let_go(Held::Button(up));
    Ok(())
}

pub fn scroll(place: (i32, i32), dx: i32, dy: i32, ready: Ready) -> Outcome<()> {
    ready(Some(place))?;
    move_to(place)?;
    for (count, wheel, sign) in [(dy, MOUSEEVENTF_WHEEL, -120), (dx, MOUSEEVENTF_HWHEEL, 120)] {
        for _ in 0..count.unsigned_abs().min(20) {
            sleep(Duration::from_millis(15));
            ready(Some(place))?;
            STARTED.store(true, SeqCst);
            send(mouse(0, 0, sign * count.signum(), wheel))?;
        }
    }
    Ok(())
}

pub fn press(codes: &[u16], ready: Ready) -> Outcome<()> {
    ready(None)?;
    let _release = Release;
    for code in codes {
        ready(None)?;
        hold(Held::Key(*code));
        send(key(*code, KEYBD_EVENT_FLAGS(0)))?;
        sleep(Duration::from_millis(12));
    }
    Ok(())
}

/// Sent as letters, not as keys: a Vietnamese keyboard program then has nothing to turn into something else.
pub fn type_text(text: &str, ready: Ready) -> Outcome<()> {
    let _release = Release;
    for c in text.replace("\r\n", "\n").chars() {
        ready(None)?;
        STARTED.store(true, SeqCst);
        match c {
            '\n' | '\r' => {
                send(key(0x0D, KEYBD_EVENT_FLAGS(0)))?;
                send(key(0x0D, KEYEVENTF_KEYUP))?;
            }
            '\t' => {
                send(key(0x09, KEYBD_EVENT_FLAGS(0)))?;
                send(key(0x09, KEYEVENTF_KEYUP))?;
            }
            _ => {
                for unit in c.encode_utf16(&mut [0; 2]) {
                    send(letter(*unit, KEYBD_EVENT_FLAGS(0)))?;
                    send(letter(*unit, KEYEVENTF_KEYUP))?;
                }
            }
        }
        sleep(Duration::from_millis(6));
    }
    Ok(())
}

#[cfg(feature = "test-input")]
pub fn as_person(esc: u32, moves: i32, clicks: u32) {
    use crate::guard::TEST_TAG;
    let tagged = |mut input: INPUT| unsafe {
        if input.r#type == INPUT_KEYBOARD { input.Anonymous.ki.dwExtraInfo = TEST_TAG } else { input.Anonymous.mi.dwExtraInfo = TEST_TAG }
        SendInput(&[input], size_of::<INPUT>() as i32);
        sleep(Duration::from_millis(40));
    };
    for _ in 0..esc {
        tagged(key(0x1B, KEYBD_EVENT_FLAGS(0)));
        tagged(key(0x1B, KEYEVENTF_KEYUP));
    }
    for _ in 0..moves {
        tagged(mouse(9, 9, 0, MOUSEEVENTF_MOVE));
    }
    for _ in 0..clicks {
        tagged(mouse(0, 0, 0, MOUSEEVENTF_LEFTDOWN));
        tagged(mouse(0, 0, 0, MOUSEEVENTF_LEFTUP));
    }
}
