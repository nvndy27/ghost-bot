//! The rules for stopping and for what may be clicked. No Windows calls, so they are tested on any computer.

/// Marks every key and click this program makes ("GBOT").
pub const OWN_TAG: usize = 0x4742_4F54;
#[cfg(feature = "test-input")]
pub const TEST_TAG: usize = 0x5445_5354;
pub const DOUBLE_ESC_MS: u64 = 500;
pub const HOLD_MS: u64 = 400;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Physical,
    Own,
    /// Another program, such as Unikey. It is not the person, but its Esc still stops.
    OtherInjected,
}

pub fn source(injected: bool, extra_info: usize) -> Source {
    if extra_info == OWN_TAG && injected {
        return Source::Own;
    }
    #[cfg(feature = "test-input")]
    if extra_info == TEST_TAG {
        return Source::Physical;
    }
    if injected { Source::OtherInjected } else { Source::Physical }
}

/// Esc twice within half a second, with nothing in between.
pub struct DoubleEsc {
    last: Option<u64>,
}

impl DoubleEsc {
    pub const fn new() -> Self {
        Self { last: None }
    }

    /// `repeat`: the key is held down and Windows sends it again.
    pub fn key_down(&mut self, is_esc: bool, repeat: bool, source: Source, at_ms: u64) -> bool {
        if source == Source::Own || (is_esc && repeat) {
            return false;
        }
        if !is_esc {
            self.last = None;
            return false;
        }
        let twice = self.last.is_some_and(|last| at_ms.saturating_sub(last) <= DOUBLE_ESC_MS);
        self.last = if twice { None } else { Some(at_ms) };
        twice
    }
}

/// The window under the place to click, or in front when typing.
#[derive(Clone, Debug)]
pub struct Hit {
    pub root: isize,
    pub pid: u32,
    pub elevated: bool,
}

#[derive(Clone, Debug)]
pub struct Allowed {
    pub root: isize,
    pub pid: u32,
    /// The process hosts windows of several apps (Store apps), so the same process is not the same app.
    pub shared_host: bool,
}

/// `main_window`: the one window of Ghost Bot itself that may be used. Its bar, its questions and what it draws over apps never are.
pub fn may_act(hit: &Hit, allowed: &Allowed, own_pids: &[u32], main_window: isize) -> Result<(), &'static str> {
    if own_pids.contains(&hit.pid) {
        return if main_window != 0 && hit.root == main_window && allowed.root == main_window { Ok(()) } else { Err("own_window") };
    }
    if hit.elevated {
        return Err("elevated");
    }
    // A menu or a dialog is another window of the same program.
    if hit.root == allowed.root || (hit.pid == allowed.pid && !allowed.shared_host) {
        return Ok(());
    }
    Err("wrong_window")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn esc(d: &mut DoubleEsc, at: u64) -> bool {
        d.key_down(true, false, Source::Physical, at)
    }

    #[test]
    fn stops_on_two_quick_escapes_only() {
        let mut d = DoubleEsc::new();
        assert!(!esc(&mut d, 1000));
        assert!(esc(&mut d, 1499));
        let mut d = DoubleEsc::new();
        assert!(!esc(&mut d, 1000));
        assert!(!esc(&mut d, 1501));
        assert!(esc(&mut d, 1600));
    }

    #[test]
    fn another_key_between_or_a_held_escape_does_not_stop() {
        let mut d = DoubleEsc::new();
        assert!(!esc(&mut d, 0));
        assert!(!d.key_down(false, false, Source::Physical, 50));
        assert!(!esc(&mut d, 100));
        let mut d = DoubleEsc::new();
        assert!(!esc(&mut d, 0));
        for at in 1..20 {
            assert!(!d.key_down(true, true, Source::Physical, at * 30));
        }
    }

    #[test]
    fn the_bots_own_escape_does_not_count_but_another_programs_does() {
        let mut d = DoubleEsc::new();
        assert!(!d.key_down(true, false, Source::Own, 0));
        assert!(!d.key_down(true, false, Source::Own, 100));
        assert!(!esc(&mut d, 200));
        assert!(!d.key_down(false, false, Source::Own, 220)); // the bot is typing meanwhile
        assert!(d.key_down(true, false, Source::OtherInjected, 300));
    }

    #[test]
    fn a_real_key_cannot_pass_as_the_bots_own() {
        assert_eq!(source(true, OWN_TAG), Source::Own);
        assert_eq!(source(false, OWN_TAG), Source::Physical);
        assert_eq!(source(true, 0), Source::OtherInjected);
        assert_eq!(source(false, 0), Source::Physical);
    }

    #[test]
    fn clicks_only_the_allowed_app() {
        let allowed = Allowed { root: 10, pid: 5, shared_host: false };
        let hit = |root, pid, elevated| Hit { root, pid, elevated };
        assert_eq!(may_act(&hit(10, 5, false), &allowed, &[1], 0), Ok(()));
        assert_eq!(may_act(&hit(11, 5, false), &allowed, &[1], 0), Ok(())); // its menu
        assert_eq!(may_act(&hit(12, 6, false), &allowed, &[1], 0), Err("wrong_window"));
        assert_eq!(may_act(&hit(13, 1, false), &allowed, &[1], 0), Err("own_window"));
        assert_eq!(may_act(&hit(10, 5, true), &allowed, &[1], 0), Err("elevated"));
        // Even if someone allowed Ghost Bot itself.
        let ghost = Allowed { root: 13, pid: 1, shared_host: false };
        assert_eq!(may_act(&hit(13, 1, false), &ghost, &[1], 0), Err("own_window"));
        // Its main window, once that is named; never another of its windows, and never by way of another app.
        assert_eq!(may_act(&hit(13, 1, false), &ghost, &[1], 13), Ok(()));
        assert_eq!(may_act(&hit(14, 1, false), &ghost, &[1], 13), Err("own_window"));
        assert_eq!(may_act(&hit(13, 1, false), &allowed, &[1], 13), Err("own_window"));
        let store = Allowed { shared_host: true, ..allowed };
        assert_eq!(may_act(&hit(11, 5, false), &store, &[1], 0), Err("wrong_window"));
    }
}
