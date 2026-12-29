//! One JSON object per line, in both directions.
use serde::Deserialize;

#[derive(Deserialize, Debug)]
pub struct Request {
    pub id: u64,
    #[serde(flatten)]
    pub op: Op,
}

#[derive(Deserialize, Debug)]
#[serde(tag = "op", rename_all = "lowercase")]
pub enum Op {
    Foreground,
    Windows,
    Focus { hwnd: isize },
    /// What the Start menu lists.
    Apps,
    /// Opens one of those, by the id it was listed with.
    Open { app: String, epoch: u64 },
    Capture { hwnd: isize, longest: usize },
    Inspect { hwnd: isize, at: Option<Point>, picture: Option<u64> },
    Act { epoch: u64, hwnd: isize, picture: u64, act: Act },
    Resume,
    /// These two are handled the moment they are read, also while an act is running. Hold still hears Esc twice.
    Hold,
    Halt,
    /// Test builds only: input that counts as the person's own, after a wait, so it can arrive while the caller hangs.
    #[cfg(feature = "test-input")]
    Person { after_ms: u64, esc: u32, moves: i32, clicks: u32 },
    /// Which shortcuts to report. `mute` only during a call.
    Listen { open: bool, mute: bool },
}

#[derive(Deserialize, Debug, Clone, Copy)]
pub struct Point {
    pub x: f64,
    pub y: f64,
}

#[derive(Deserialize, Debug)]
#[serde(tag = "action", rename_all = "lowercase")]
pub enum Act {
    Click { x: f64, y: f64, right: bool, double: bool },
    Type { text: String },
    Key { keys: String },
    Scroll { x: f64, y: f64, dx: i32, dy: i32 },
    #[serde(rename_all = "camelCase")]
    Drag { x: f64, y: f64, to_x: f64, to_y: f64 },
}

/// "ctrl+shift+t" to key codes, modifiers first. The daemon already refused system keys; Win is not here at all.
pub fn key_codes(keys: &str) -> Option<Vec<u16>> {
    let mut codes = Vec::new();
    let parts: Vec<&str> = keys.split('+').collect();
    let (last, held) = parts.split_last()?;
    for part in held {
        codes.push(match *part {
            "ctrl" => 0x11,
            "alt" => 0x12,
            "shift" => 0x10,
            _ => return None,
        });
    }
    let named = match *last {
        "enter" => 0x0D,
        "tab" => 0x09,
        "esc" => 0x1B,
        "backspace" => 0x08,
        "delete" => 0x2E,
        "space" => 0x20,
        "up" => 0x26,
        "down" => 0x28,
        "left" => 0x25,
        "right" => 0x27,
        "home" => 0x24,
        "end" => 0x23,
        "pageup" => 0x21,
        "pagedown" => 0x22,
        other => {
            let bytes = other.as_bytes();
            match bytes {
                [c] if c.is_ascii_lowercase() || c.is_ascii_digit() => u16::from(c.to_ascii_uppercase()),
                [b'f', ..] => 0x6F + other[1..].parse::<u16>().ok().filter(|n| (1..=12).contains(n))?,
                _ => return None,
            }
        }
    };
    codes.push(named);
    Some(codes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_daemon_sends() {
        let r: Request = serde_json::from_str(r#"{"id":3,"op":"act","epoch":2,"hwnd":9,"picture":4,"act":{"action":"drag","x":1,"y":2,"toX":3,"toY":4}}"#).unwrap();
        assert!(matches!(r.op, Op::Act { epoch: 2, act: Act::Drag { to_x, .. }, .. } if to_x == 3.0));
        let r: Request = serde_json::from_str(r#"{"id":1,"op":"inspect","hwnd":9}"#).unwrap();
        assert!(matches!(r.op, Op::Inspect { at: None, .. }));
        assert!(serde_json::from_str::<Request>(r#"{"id":1,"op":"run","command":"calc"}"#).is_err());
    }

    #[test]
    fn knows_keys_and_refuses_others() {
        assert_eq!(key_codes("ctrl+shift+t"), Some(vec![0x11, 0x10, 0x54]));
        assert_eq!(key_codes("f12"), Some(vec![0x7B]));
        assert_eq!(key_codes("enter"), Some(vec![0x0D]));
        for bad in ["win+r", "f13", "", "ctrl", "é", "ctrl+", "a+b"] {
            assert!(key_codes(bad).is_none(), "{bad}");
        }
    }
}
