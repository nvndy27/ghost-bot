mod apps;
mod capture;
mod hooks;
mod input;
mod inspect;
mod window;

use crate::guard;
use crate::picture::{to_screen, Picture};
use crate::protocol::{key_codes, Act, Op, Point, Request};
use base64::Engine;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering::SeqCst};
use std::sync::{mpsc, OnceLock};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoInitializeEx, COINIT_MULTITHREADED};
use windows::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};

/// Goes up on every stop. An act carries the epoch it was decided in and runs only while the two are the same.
static EPOCH: AtomicU64 = AtomicU64::new(0);
/// The person used the mouse or keyboard since the last `resume`.
static USER_ACTIVE: AtomicBool = AtomicBool::new(false);
/// Between `resume` and a stop. Outside it nothing about the person's input is reported.
static ARMED: AtomicBool = AtomicBool::new(false);
static OWN_PIDS: OnceLock<Vec<u32>> = OnceLock::new();
/// Ghost Bot's main window, the only one of its own the bot may use; 0 for none.
static MAIN_WINDOW: AtomicIsize = AtomicIsize::new(0);
/// The window of the last picture.
static WORKS_IN: AtomicIsize = AtomicIsize::new(0);
/// The running act already pressed something, so ending it early is not the same as never starting it.
static STARTED: AtomicBool = AtomicBool::new(false);
static OUT: OnceLock<mpsc::Sender<Value>> = OnceLock::new();
/// Microseconds since start, for measuring how fast a stop is.
static LAST_INPUT_US: AtomicU64 = AtomicU64::new(0);

type Fail = (&'static str, String);
type Outcome<T> = Result<T, Fail>;
fn fail<T>(code: &'static str) -> Outcome<T> {
    Err((code, String::new()))
}
fn os(error: windows::core::Error) -> Fail {
    ("failed", error.to_string())
}

fn own_pids() -> &'static [u32] {
    OWN_PIDS.get().map_or(&[], Vec::as_slice)
}
fn main_window() -> isize {
    MAIN_WINDOW.load(SeqCst)
}
fn send(value: Value) {
    if let Some(out) = OUT.get() {
        let _ = out.send(value);
    }
}
fn now_us() -> u64 {
    static START: OnceLock<std::time::Instant> = OnceLock::new();
    START.get_or_init(std::time::Instant::now).elapsed().as_micros() as u64
}

/// Asked before every single key and click.
fn may_go_on(epoch: u64) -> Outcome<()> {
    if EPOCH.load(SeqCst) != epoch {
        return fail("stale_epoch");
    }
    if USER_ACTIVE.load(SeqCst) {
        return fail("user_active");
    }
    Ok(())
}

fn stop() {
    EPOCH.fetch_add(1, SeqCst);
    ARMED.store(false, SeqCst);
}

struct Shot {
    id: u64,
    hwnd: isize,
    longest: usize,
    picture: Picture,
}

struct Worker {
    capturer: capture::Capturer,
    reader: inspect::Reader,
    shots: VecDeque<Shot>,
    next: u64,
}

impl Worker {
    fn shot(&self, id: u64, hwnd: isize) -> Outcome<&Shot> {
        self.shots.iter().find(|s| s.id == id && s.hwnd == hwnd).ok_or(("changed", String::new()))
    }

    fn handle(&mut self, op: Op) -> Outcome<Value> {
        match op {
            Op::Foreground => Ok(json!(window::front())),
            Op::Windows => Ok(json!(window::all())),
            Op::Focus { hwnd } => window::focus(HWND(hwnd as _)).map(|()| Value::Null),
            Op::Apps => Ok(json!(apps::list()?)),
            Op::Open { app, epoch } => {
                may_go_on(epoch)?;
                apps::open(app, epoch).map(|()| Value::Null)
            }
            Op::Capture { hwnd, longest } => {
                WORKS_IN.store(hwnd, SeqCst);
                let picture = self.capturer.app(HWND(hwnd as _))?.shrink(longest);
                let (x, y, width, height) = window::bounds(HWND(hwnd as _))?;
                self.next += 1;
                let png = picture.png().map_err(|e| ("failed", e))?;
                let result = json!({ "id": self.next, "hwnd": hwnd, "width": picture.width, "height": picture.height,
                    "screen": { "x": x, "y": y, "width": width, "height": height },
                    "png": base64::engine::general_purpose::STANDARD.encode(png) });
                self.shots.push_back(Shot { id: self.next, hwnd, longest, picture });
                if self.shots.len() > 3 {
                    self.shots.pop_front();
                }
                Ok(result)
            }
            Op::Inspect { hwnd, at, picture } => {
                let place = match at {
                    Some(at) => Some(self.place(hwnd, picture.unwrap_or(0), at)?),
                    None => None,
                };
                let target = window::allowed(HWND(hwnd as _))?;
                Ok(json!(self.reader.read(place, &target)))
            }
            Op::Act { epoch, hwnd, picture, act } => {
                STARTED.store(false, SeqCst);
                self.act(epoch, hwnd, picture, act).map(|()| Value::Null)
                    .map_err(|(code, message)| if STARTED.load(SeqCst) { ("partial", format!("{code} {message}")) } else { (code, message) })
            }
            Op::Resume => {
                USER_ACTIVE.store(false, SeqCst);
                ARMED.store(true, SeqCst);
                Ok(json!({ "epoch": EPOCH.load(SeqCst) }))
            }
            Op::Listen { open, mute } => {
                hooks::listen(open, mute);
                Ok(Value::Null)
            }
            // Answered by the reader below, before they get here.
            _ => Ok(Value::Null),
        }
    }

    fn place(&self, hwnd: isize, picture: u64, at: Point) -> Outcome<(i32, i32)> {
        let shot = self.shot(picture, hwnd)?;
        Ok(to_screen((at.x, at.y), (shot.picture.width, shot.picture.height), window::bounds(HWND(hwnd as _))?))
    }

    fn act(&mut self, epoch: u64, hwnd: isize, picture: u64, act: Act) -> Outcome<()> {
        may_go_on(epoch)?;
        let handle = HWND(hwnd as _);
        let target = window::allowed(handle)?;
        let points: Vec<Point> = match &act {
            Act::Click { x, y, .. } | Act::Scroll { x, y, .. } => vec![Point { x: *x, y: *y }],
            Act::Drag { x, y, to_x, to_y } => vec![Point { x: *x, y: *y }, Point { x: *to_x, y: *to_y }],
            Act::Type { .. } | Act::Key { .. } => vec![],
        };
        let mut places = Vec::new();
        if !points.is_empty() {
            let longest = self.shot(picture, hwnd)?.longest;
            let now = self.capturer.app(handle)?.shrink(longest);
            for at in &points {
                if self.shot(picture, hwnd)?.picture.changed_near(&now, at.x as usize, at.y as usize) {
                    return fail("changed");
                }
                places.push(self.place(hwnd, picture, *at)?);
            }
        }
        // Asked again right before each press: a window can come up at any moment.
        let ready = |place: Option<(i32, i32)>| -> Outcome<()> {
            may_go_on(epoch)?;
            let hit = match place {
                Some(place) => window::at(place),
                None => window::typing_into(),
            };
            guard::may_act(&hit, &target, own_pids(), main_window()).map_err(|code| (code, String::new()))
        };
        match act {
            Act::Click { right, double, .. } => input::click(places[0], right, double, &ready),
            Act::Scroll { dx, dy, .. } => input::scroll(places[0], dx, dy, &ready),
            Act::Drag { .. } => input::drag(places[0], places[1], &ready),
            Act::Type { text } => input::type_text(&text, &ready),
            Act::Key { keys } => match key_codes(&keys) {
                Some(codes) => input::press(&codes, &ready),
                None => fail("bad_request"),
            },
        }
    }
}

/// `ghost-computer-helper --own-pid 123 --main-window 456`: windows of those processes can never be clicked or typed into, except that one.
pub fn run() -> i32 {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let mut own = vec![std::process::id()];
    for pair in args.chunks(2) {
        match (pair[0].as_str(), pair.get(1).and_then(|v| v.parse::<i64>().ok())) {
            ("--own-pid", Some(pid)) => own.push(pid as u32),
            ("--main-window", Some(hwnd)) => MAIN_WINDOW.store(hwnd as isize, SeqCst),
            _ => return 2,
        }
    }
    let _ = OWN_PIDS.set(own);
    now_us();
    // Coordinates are real pixels on every screen, whatever its scale.
    if unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) }.is_err() {
        return 4;
    }

    let (out, lines) = mpsc::channel::<Value>();
    let _ = OUT.set(out);
    std::thread::spawn(move || {
        let mut stdout = std::io::stdout().lock();
        for line in lines {
            if writeln!(stdout, "{line}").and_then(|()| stdout.flush()).is_err() {
                // Nobody reads any more: an act that is running must end.
                stop();
                return;
            }
        }
    });

    // Without a working Esc there is nothing to stop the bot with, so it does not start.
    if !hooks::start() {
        return 3;
    }

    let (work, jobs) = mpsc::channel::<Request>();
    let worker = std::thread::spawn(move || {
        let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        let parts = capture::Capturer::new().and_then(|c| inspect::Reader::new().map(|r| (c, r)));
        let (capturer, reader) = match parts {
            Ok(parts) => parts,
            Err((_, message)) => {
                send(json!({ "event": "unavailable", "message": message }));
                return;
            }
        };
        send(json!({ "event": "ready", "version": 1 }));
        let mut worker = Worker { capturer, reader, shots: VecDeque::new(), next: 0 };
        for Request { id, op } in jobs {
            send(match worker.handle(op) {
                Ok(result) => json!({ "id": id, "ok": true, "result": result }),
                Err((code, message)) => json!({ "id": id, "ok": false, "error": code, "message": message }),
            });
        }
    });

    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        match serde_json::from_str::<Request>(&line) {
            Ok(Request { id, op: op @ (Op::Halt | Op::Hold) }) => {
                if matches!(op, Op::Halt) {
                    stop();
                } else {
                    EPOCH.fetch_add(1, SeqCst);
                }
                send(json!({ "id": id, "ok": true, "result": null }));
            }
            #[cfg(feature = "test-input")]
            Ok(Request { id, op: Op::Person { after_ms, esc, moves, clicks } }) => {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(after_ms));
                    input::as_person(esc, moves, clicks);
                });
                send(json!({ "id": id, "ok": true, "result": null }));
            }
            Ok(request) => {
                if work.send(request).is_err() {
                    break;
                }
            }
            // The id may be readable even when the rest is not; without it the daemon's own timeout answers.
            Err(error) => {
                let id = serde_json::from_str::<Value>(&line).ok().and_then(|v| v["id"].as_u64());
                send(json!({ "id": id, "ok": false, "error": "bad_request", "message": error.to_string() }));
            }
        }
    }
    // The daemon is gone. The running act sees the new epoch before its next key and lets go of what it holds.
    stop();
    drop(work);
    let done = std::time::Instant::now();
    while !worker.is_finished() && done.elapsed().as_millis() < 900 {
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    input::release_all();
    0
}
