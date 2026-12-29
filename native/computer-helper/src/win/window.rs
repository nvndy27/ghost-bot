use super::{fail, main_window, os, own_pids, Fail, Outcome};
use crate::guard::{Allowed, Hit};
use serde::Serialize;
use std::path::Path;
use windows::core::{BOOL, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
use windows::Win32::Security::{GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY};
use windows::Win32::System::Threading::{
    GetCurrentProcess, OpenProcess, OpenProcessToken, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumChildWindows, EnumWindows, GetAncestor, GetClassNameW, GetForegroundWindow, GetWindowLongPtrW, GetWindowTextW, GetWindowThreadProcessId,
    IsIconic, IsWindow, IsWindowVisible, SetForegroundWindow, ShowWindow, WindowFromPoint, GA_ROOT, GWL_EXSTYLE, SW_RESTORE, WS_EX_TOOLWINDOW,
};

#[derive(Serialize)]
pub struct Info {
    hwnd: isize,
    pid: u32,
    exe: String,
    app: String,
    title: String,
    elevated: bool,
    own: bool,
    /// Ghost Bot's main window, which the bot may use.
    ghost: bool,
}

pub fn pid(hwnd: HWND) -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    pid
}

fn class(hwnd: HWND) -> String {
    let mut name = [0u16; 128];
    let length = unsafe { GetClassNameW(hwnd, &mut name) };
    String::from_utf16_lossy(&name[..length.max(0) as usize])
}

fn title(hwnd: HWND) -> String {
    let mut text = [0u16; 256];
    let length = unsafe { GetWindowTextW(hwnd, &mut text) };
    String::from_utf16_lossy(&text[..length.max(0) as usize])
}

fn exe(pid: u32) -> Option<String> {
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
        let mut path = [0u16; 1024];
        let mut length = path.len() as u32;
        let read = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(path.as_mut_ptr()), &mut length);
        let _ = CloseHandle(process);
        read.ok()?;
        Some(String::from_utf16_lossy(&path[..length as usize]))
    }
}

fn token_elevated(process: HANDLE) -> Option<bool> {
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(process, TOKEN_QUERY, &mut token).ok()?;
        let mut elevation = TOKEN_ELEVATION::default();
        let mut size = 0;
        let read = GetTokenInformation(token, TokenElevation, Some(&mut elevation as *mut _ as *mut _), size_of::<TOKEN_ELEVATION>() as u32, &mut size);
        let _ = CloseHandle(token);
        read.ok()?;
        Some(elevation.TokenIsElevated != 0)
    }
}

/// Runs above this program: Windows then hides the keyboard from the hooks and drops the clicks.
fn elevated(pid: u32) -> bool {
    static SELF: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    if *SELF.get_or_init(|| token_elevated(unsafe { GetCurrentProcess() }).unwrap_or(false)) {
        return false;
    }
    unsafe {
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return true };
        let result = token_elevated(process).unwrap_or(true);
        let _ = CloseHandle(process);
        result
    }
}

/// Store apps all sit in one host's window; the real app owns a child of it.
fn store_app(hwnd: HWND) -> Option<u32> {
    unsafe extern "system" fn look(child: HWND, found: LPARAM) -> BOOL {
        if class(child) == "Windows.UI.Core.CoreWindow" {
            unsafe { *(found.0 as *mut u32) = pid(child) };
            return false.into();
        }
        true.into()
    }
    let mut found = 0u32;
    unsafe {
        let _ = EnumChildWindows(Some(hwnd), Some(look), LPARAM(&mut found as *mut u32 as isize));
    }
    (found != 0).then_some(found)
}
fn is_shared_host(exe: &str) -> bool {
    exe.to_lowercase().ends_with("\\applicationframehost.exe")
}

fn info(hwnd: HWND) -> Option<Info> {
    let own_pid = pid(hwnd);
    let mut path = exe(own_pid)?;
    if is_shared_host(&path) {
        // Unknown app: better no window than a permission for every Store app.
        path = exe(store_app(hwnd)?)?;
    }
    let app = Path::new(&path.replace('\\', "/")).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    Some(Info { hwnd: hwnd.0 as isize, pid: own_pid, exe: path.to_lowercase(), app, title: title(hwnd), elevated: elevated(own_pid),
        own: is_own(hwnd), ghost: hwnd.0 as isize == main_window() })
}

/// A window of Ghost Bot the bot may not use.
fn is_own(hwnd: HWND) -> bool {
    own_pids().contains(&pid(hwnd)) && hwnd.0 as isize != main_window()
}

fn is_app_window(hwnd: HWND) -> bool {
    is_app(hwnd) && !unsafe { IsIconic(hwnd) }.as_bool()
}

/// Also one that is minimized.
fn is_app(hwnd: HWND) -> bool {
    let mut cloaked = 0u32;
    unsafe {
        let _ = DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4);
        IsWindowVisible(hwnd).as_bool() && cloaked == 0
            && GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 == 0
            && !matches!(class(hwnd).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd")
    }
}

/// Every top window, front to back.
pub fn stack() -> Vec<HWND> {
    unsafe extern "system" fn add(hwnd: HWND, list: LPARAM) -> BOOL {
        unsafe { (*(list.0 as *mut Vec<HWND>)).push(hwnd) };
        true.into()
    }
    let mut list: Vec<HWND> = Vec::new();
    unsafe {
        let _ = EnumWindows(Some(add), LPARAM(&mut list as *mut _ as isize));
    }
    list
}

pub fn all() -> Vec<Info> {
    stack().into_iter().filter(|h| is_app(*h) && !title(*h).is_empty()).filter_map(info).filter(|i| !i.own).take(100).collect()
}

/// The app in front. When that is Ghost Bot's own bar, the app right behind it.
pub fn front() -> Option<Info> {
    let front = unsafe { GetForegroundWindow() };
    if !front.is_invalid() && !is_own(front) && is_app_window(front) {
        return info(front);
    }
    stack().into_iter().find(|h| is_app_window(*h) && !title(*h).is_empty() && !is_own(*h)).and_then(info)
}

pub fn alive(hwnd: HWND) -> Outcome<()> {
    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() || !IsWindowVisible(hwnd).as_bool() {
            return fail("window_gone");
        }
        if IsIconic(hwnd).as_bool() {
            return Err(("failed", "The window is minimized.".into()));
        }
    }
    Ok(())
}

pub fn focus(hwnd: HWND) -> Outcome<()> {
    unsafe {
        if !IsWindow(Some(hwnd)).as_bool() {
            return fail("window_gone");
        }
        if GetForegroundWindow() == hwnd {
            return Ok(());
        }
        if IsIconic(hwnd).as_bool() {
            let _ = ShowWindow(hwnd, SW_RESTORE);
        }
        for _ in 0..5 {
            // Windows lets only the program with the latest input change the front window; this key means nothing to any app.
            super::input::nudge();
            let _ = SetForegroundWindow(hwnd);
            std::thread::sleep(std::time::Duration::from_millis(40));
            if GetForegroundWindow() == hwnd {
                return Ok(());
            }
        }
    }
    Err(("failed", "Windows did not bring that app to the front.".into()))
}

/// What is really visible, without the invisible resize border.
pub fn bounds(hwnd: HWND) -> Outcome<(i32, i32, i32, i32)> {
    let mut r = RECT::default();
    unsafe { DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as *mut _, size_of::<RECT>() as u32) }.map_err(os)?;
    if r.right <= r.left || r.bottom <= r.top {
        return fail::<_>("window_gone").map_err(|e: Fail| e);
    }
    Ok((r.left, r.top, r.right - r.left, r.bottom - r.top))
}

pub fn allowed(hwnd: HWND) -> Outcome<Allowed> {
    alive(hwnd)?;
    let pid = pid(hwnd);
    Ok(Allowed { root: hwnd.0 as isize, pid, shared_host: exe(pid).is_none_or(|e| is_shared_host(&e)) })
}

fn hit(hwnd: HWND) -> Hit {
    let root = unsafe { GetAncestor(hwnd, GA_ROOT) };
    let pid = pid(root);
    Hit { root: root.0 as isize, pid, elevated: elevated(pid) }
}
pub fn at((x, y): (i32, i32)) -> Hit {
    hit(unsafe { WindowFromPoint(POINT { x, y }) })
}
pub fn typing_into() -> Hit {
    hit(unsafe { GetForegroundWindow() })
}
