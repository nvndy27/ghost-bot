//! What the Start menu lists, and opening one of those. Never a path or a command from outside.
use super::{may_go_on, os, Fail, Outcome};
use serde::Serialize;
use windows::core::{w, PWSTR};
use windows::Win32::System::Com::{CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE};
use windows::Win32::UI::Shell::{
    BHID_EnumItems, FOLDERID_AppsFolder, IEnumShellItems, ILFree, IShellItem, SHGetIDListFromObject, SHGetKnownFolderItem, ShellExecuteExW, KF_FLAG_DEFAULT,
    SEE_MASK_FLAG_NO_UI, SEE_MASK_INVOKEIDLIST, SEE_MASK_NOASYNC, SHELLEXECUTEINFOW, SIGDN, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING,
};
use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY, SW_SHOWNORMAL};

#[derive(Serialize)]
pub struct App {
    id: String,
    name: String,
}

/// The shell wants a thread of its own kind, which the one that captures is not.
fn on_shell_thread<T: Send + 'static>(work: impl FnOnce() -> Outcome<T> + Send + 'static) -> Outcome<T> {
    std::thread::spawn(move || {
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) }.ok().map_err(os)?;
        let result = work();
        unsafe { CoUninitialize() };
        result
    })
    .join()
    .unwrap_or_else(|_| Err(("failed", "Windows did not answer about its apps.".into())))
}

fn text(item: &IShellItem, kind: SIGDN) -> Option<String> {
    unsafe {
        let raw: PWSTR = item.GetDisplayName(kind).ok()?;
        let value = raw.to_string().ok();
        CoTaskMemFree(Some(raw.0 as *const _));
        value.filter(|v| !v.trim().is_empty())
    }
}

fn items() -> Outcome<Vec<(App, IShellItem)>> {
    let mut found = Vec::new();
    unsafe {
        let folder: IShellItem = SHGetKnownFolderItem(&FOLDERID_AppsFolder, KF_FLAG_DEFAULT, None).map_err(os)?;
        let list: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems).map_err(os)?;
        while found.len() < 2000 {
            let mut next = [None];
            let mut count = 0;
            if list.Next(&mut next, Some(&mut count)).is_err() || count == 0 {
                break;
            }
            let Some(item) = next[0].take() else { break };
            if let (Some(name), Some(id)) = (text(&item, SIGDN_NORMALDISPLAY), text(&item, SIGDN_PARENTRELATIVEPARSING)) {
                // Web pages that programs leave in the Start menu are not apps.
                if !id.contains("://") && id.len() < 1000 && name.len() < 200 {
                    found.push((App { id, name }, item));
                }
            }
        }
    }
    Ok(found)
}

pub fn list() -> Outcome<Vec<App>> {
    on_shell_thread(|| Ok(items()?.into_iter().map(|(app, _)| app).collect()))
}

pub fn open(id: String, epoch: u64) -> Outcome<()> {
    on_shell_thread(move || {
        let (_, item) = items()?.into_iter().find(|(app, _)| app.id == id).ok_or::<Fail>(("bad_request", "That app is not in the Start menu.".into()))?;
        may_go_on(epoch)?;
        unsafe {
            // The new app may take the front only from the program with the latest input.
            super::input::nudge();
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            let place = SHGetIDListFromObject(&item).map_err(os)?;
            let mut run = SHELLEXECUTEINFOW {
                cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
                fMask: SEE_MASK_INVOKEIDLIST | SEE_MASK_FLAG_NO_UI | SEE_MASK_NOASYNC,
                lpVerb: w!("open"),
                lpIDList: place as *mut _,
                nShow: SW_SHOWNORMAL.0,
                ..Default::default()
            };
            let result = ShellExecuteExW(&mut run).map_err(os);
            ILFree(Some(place));
            result
        }
    })
}
