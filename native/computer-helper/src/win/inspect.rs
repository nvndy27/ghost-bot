use super::{os, window, Outcome};
use crate::guard::Allowed;
use serde::Serialize;
use std::collections::HashSet;
use std::time::{Duration, Instant};
use windows::core::Interface;
use windows::Win32::Foundation::POINT;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::UI::Accessibility::{CUIAutomation8, IUIAutomation, IUIAutomation2, IUIAutomationElement, UIA_DocumentControlTypeId, UIA_PaneControlTypeId, UIA_WindowControlTypeId};

#[derive(Serialize, Default)]
pub struct Control {
    name: String,
    role: String,
    password: bool,
}

/// Reads what Windows says a control is, the way a screen reader does.
pub struct Reader {
    automation: IUIAutomation,
    /// Windows that were asked before.
    known: HashSet<isize>,
}

/// Browsers and apps built on one describe their controls only after somebody asked, and need a moment for it.
const FIRST_ANSWER: Duration = Duration::from_millis(1500);

impl Reader {
    pub fn new() -> Outcome<Self> {
        let automation: IUIAutomation = unsafe { CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER) }.map_err(os)?;
        if let Ok(limits) = automation.cast::<IUIAutomation2>() {
            // An app that hangs must not hang the bot.
            unsafe {
                let _ = limits.SetConnectionTimeout(1000);
                let _ = limits.SetTransactionTimeout(1000);
            }
        }
        Ok(Self { automation, known: HashSet::new() })
    }

    /// The control at a screen point, or the one with the cursor. None when Windows gives no name, and the bot then asks.
    pub fn read(&mut self, place: Option<(i32, i32)>, target: &Allowed) -> Option<Control> {
        let first = self.known.insert(target.root);
        let since = Instant::now();
        loop {
            let found = self.once(place, target);
            let whole_page = found.as_ref().is_some_and(|(_, page)| *page);
            if !first || (found.is_some() && !whole_page) || since.elapsed() > FIRST_ANSWER {
                return found.map(|(control, _)| control);
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }

    /// The control, and whether it is a whole page of text and not one control in it.
    fn once(&self, place: Option<(i32, i32)>, target: &Allowed) -> Option<(Control, bool)> {
        unsafe {
            let element = match place {
                Some((x, y)) => {
                    let hit = window::at((x, y));
                    if hit.root != target.root && (hit.pid != target.pid || super::own_pids().contains(&hit.pid)) {
                        return None;
                    }
                    self.automation.ElementFromPoint(POINT { x, y }).ok()?
                }
                None => self.automation.GetFocusedElement().ok()?,
            };
            let mut found = element.clone();
            let mut control = describe(&element);
            // The text or picture inside a button is a control of its own; its button is one or two steps up.
            if let Ok(walker) = self.automation.ControlViewWalker() {
                let mut at = element;
                for _ in 0..3 {
                    if !control.name.is_empty() || control.password {
                        break;
                    }
                    let Ok(parent) = walker.GetParentElement(&at) else { break };
                    control = describe(&parent);
                    found = parent.clone();
                    at = parent;
                }
            }
            let kind = found.CurrentControlType().unwrap_or_default();
            // The title of a window says nothing about the place in it.
            if kind == UIA_WindowControlTypeId || kind == UIA_PaneControlTypeId {
                return None;
            }
            (!control.name.is_empty() || control.password).then_some((control, kind == UIA_DocumentControlTypeId))
        }
    }
}

unsafe fn describe(element: &IUIAutomationElement) -> Control {
    unsafe {
        let text = |value: windows::core::Result<windows::core::BSTR>| value.map(|v| v.to_string().chars().take(200).collect()).unwrap_or_default();
        Control { name: text(element.CurrentName()), role: text(element.CurrentLocalizedControlType()),
            password: element.CurrentIsPassword().is_ok_and(|v| v.as_bool()) }
    }
}
