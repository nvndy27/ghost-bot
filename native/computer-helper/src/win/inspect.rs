use super::{os, window, Outcome};
use crate::guard::Allowed;
use serde::Serialize;
use windows::core::Interface;
use windows::Win32::Foundation::POINT;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::UI::Accessibility::{CUIAutomation8, IUIAutomation, IUIAutomation2, IUIAutomationElement};

#[derive(Serialize, Default)]
pub struct Control {
    name: String,
    role: String,
    password: bool,
}

/// Reads what Windows says a control is, the way a screen reader does.
pub struct Reader(IUIAutomation);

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
        Ok(Self(automation))
    }

    /// The control at a screen point, or the one with the cursor. None when Windows gives no name, and the bot then asks.
    pub fn read(&self, place: Option<(i32, i32)>, target: &Allowed) -> Option<Control> {
        unsafe {
            let element = match place {
                Some((x, y)) => {
                    let hit = window::at((x, y));
                    if hit.root != target.root && hit.pid != target.pid {
                        return None;
                    }
                    self.0.ElementFromPoint(POINT { x, y }).ok()?
                }
                None => self.0.GetFocusedElement().ok()?,
            };
            let mut control = describe(&element);
            // The text or picture inside a button is a control of its own; its button is one or two steps up.
            if let Ok(walker) = self.0.ControlViewWalker() {
                let mut at = element;
                for _ in 0..3 {
                    if !control.name.is_empty() || control.password {
                        break;
                    }
                    let Ok(parent) = walker.GetParentElement(&at) else { break };
                    let up = describe(&parent);
                    control = Control { password: up.password, ..up };
                    at = parent;
                }
            }
            (!control.name.is_empty() || control.password).then_some(control)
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
