//! Ghost Bot's hands on Windows. The daemon starts it and talks to it over stdin and stdout.
//!
//! It is separate so that Esc twice stops the bot even when Ghost Bot hangs, and so that the last check before a click
//! (right app, not Ghost Bot itself, same picture) happens next to the click. When stdin closes it lets go of everything and exits.
#![cfg_attr(not(windows), allow(dead_code))]

mod guard;
mod picture;
mod protocol;
#[cfg(windows)]
mod win;

#[cfg(windows)]
fn main() {
    std::process::exit(win::run());
}

#[cfg(not(windows))]
fn main() {
    eprintln!("Computer use runs on Windows only.");
    std::process::exit(2);
}
