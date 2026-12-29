//! `ghost-speech-helper --models <folder> [--language vi] --korva <voice> | --kokoro <number> [--british]`: one JSON object per line, in both directions.
//! In: {"op":"audio","pcm":base64 of 16-bit mono at 16 kHz}, {"op":"clear"}, {"op":"speak","id":1,"text":"...","speed":1.2}, {"op":"hush"}.
//! Out: ready, speech, partial, final and failed events, and {"id":1,"rate":44100,"pcm":base64} for each sentence.
//! `--hearing light` uses only the small quick model, `--hearing none` only speaks. `--steps` and `--threads` are for measuring. `--unpack <archive> --to <folder>` takes the model files out of a download and leaves.
//! Sound stays in memory. When the input closes, it leaves.
mod engines;
mod english;
mod korva;
mod unpack;

use base64::{engine::general_purpose::STANDARD, Engine};
use engines::{Ear, Listener, Speaker, Voice};
use serde::Deserialize;
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::{mpsc, Arc};
use std::time::Instant;

pub const RATE: usize = 16_000;
/// Words so far are shown this often while someone talks.
const PARTIAL_EVERY: usize = RATE * 2 / 5;
/// `speech` is said again this often while the sound goes on.
const STILL_EVERY: usize = RATE / 2;
/// Kept from before the sound was noticed, which takes 0.25 s. Without it the first word is lost.
const BEFORE: usize = RATE * 6 / 10;

/// How often KorvaTTS goes over a sentence: more is slower and a little cleaner.
const STEPS: i32 = 12;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "lowercase")]
enum Op {
    Audio { pcm: String },
    /// The microphone closed: what was half heard is forgotten.
    Clear,
    Speak {
        id: u64,
        text: String,
        #[serde(default = "ordinary")]
        speed: f32,
    },
    /// Sentences that wait to be made are dropped.
    Hush,
}

fn ordinary() -> f32 {
    1.0
}

enum Heard {
    Partial(u64, Vec<f32>),
    Final(Vec<f32>),
}

fn samples(pcm: &str) -> Option<Vec<f32>> {
    let bytes = STANDARD.decode(pcm).ok()?;
    Some(bytes.as_chunks::<2>().0.iter().map(|b| f32::from(i16::from_le_bytes(*b)) / 32768.0).collect())
}

fn pcm(samples: &[f32]) -> String {
    let bytes: Vec<u8> = samples.iter().flat_map(|s| ((s.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()).collect();
    STANDARD.encode(bytes)
}

/// Whisper writes these over noise, from the videos it learned with.
fn invented(text: &str) -> bool {
    let plain: String = text.to_lowercase().chars().filter(|c| c.is_alphanumeric() || *c == ' ').collect();
    let plain = plain.trim();
    ["hãy subscribe", "đăng ký kênh", "cảm ơn các bạn đã theo dõi", "thanks for watching", "ghiền mì gõ"].iter().any(|w| plain.contains(w))
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let option = |name: &str| args.iter().position(|a| a == name).and_then(|i| args.get(i + 1)).cloned();
    if let (Some(archive), Some(folder)) = (option("--unpack"), option("--to")) {
        if let Err(error) = unpack::unpack(archive.as_ref(), folder.as_ref()) {
            eprintln!("{error}");
            std::process::exit(1);
        }
        return;
    }
    let Some(models) = option("--models").map(PathBuf::from) else { std::process::exit(2) };
    let language = option("--language").unwrap_or_else(|| "vi".into());
    let hearing = option("--hearing").unwrap_or_default();
    let (light, deaf) = (hearing == "light", hearing == "none");
    let number = |name: &str| option(name).and_then(|v| v.parse::<i32>().ok());
    let Some(speaker) = option("--korva").map(Speaker::Korva).or_else(|| Some(Speaker::Kokoro(number("--kokoro")?, args.iter().any(|a| a == "--british")))) else {
        std::process::exit(2)
    };
    let steps = number("--steps").unwrap_or(STEPS);
    let at_once = number("--threads");

    let (out, lines) = mpsc::channel::<Value>();
    std::thread::spawn(move || {
        let mut stdout = std::io::stdout().lock();
        for line in lines {
            if writeln!(stdout, "{line}").and_then(|()| stdout.flush()).is_err() {
                std::process::exit(0);
            }
        }
    });
    let fail = |message: &str| {
        let _ = out.send(json!({ "event": "failed", "message": message }));
        std::thread::sleep(std::time::Duration::from_millis(100));
        std::process::exit(1);
    };

    // The three load at once: the ear alone takes some seconds.
    let (ready, loaded) = mpsc::channel::<bool>();
    let (hear, heard) = mpsc::channel::<Heard>();
    let utterance = Arc::new(AtomicU64::new(0));
    if !deaf {
        let (out, ready, models, language, utterance) = (out.clone(), ready.clone(), models.clone(), language.clone(), utterance.clone());
        std::thread::spawn(move || {
            let ear = Ear::open(&models, &language, light);
            let _ = ready.send(ear.is_some());
            let Some(ear) = ear else { return };
            for job in heard {
                match job {
                    // A newer one or the end of the sentence is already here.
                    Heard::Partial(number, _) if number != utterance.load(SeqCst) => {}
                    Heard::Partial(number, sound) => {
                        let text = ear.quick(&sound);
                        if !text.is_empty() && number == utterance.load(SeqCst) {
                            let _ = out.send(json!({ "event": "partial", "text": text }));
                        }
                    }
                    Heard::Final(sound) => {
                        let start = Instant::now();
                        let text = ear.words(&sound);
                        let text = if invented(&text) { String::new() } else { text };
                        let _ = out.send(json!({ "event": "final", "text": text, "ms": start.elapsed().as_millis() as u64 }));
                    }
                }
            }
        });
    }
    let (say, said) = mpsc::channel::<(u64, u64, String, f32)>();
    let hushed = Arc::new(AtomicU64::new(0));
    {
        let (out, ready, models, hushed) = (out.clone(), ready, models.clone(), hushed.clone());
        std::thread::spawn(move || {
            let voice = Voice::open(&models, &speaker, steps, at_once);
            let _ = ready.send(voice.is_some());
            let Some(voice) = voice else { return };
            for (turn, id, text, speed) in said {
                if turn != hushed.load(SeqCst) {
                    let _ = out.send(json!({ "id": id, "pcm": null }));
                    continue;
                }
                let start = Instant::now();
                let _ = out.send(match voice.say(&text, speed, turn, &hushed) {
                    Some((rate, sound)) => json!({ "id": id, "rate": rate, "pcm": pcm(&sound), "ms": start.elapsed().as_millis() as u64 }),
                    None => json!({ "id": id, "pcm": null }),
                });
            }
        });
    }
    let listener = if deaf { None } else { Listener::open(&models) };
    if listener.is_none() && !deaf {
        return fail("The part that hears when someone talks is missing.");
    }
    if (0..if deaf { 1 } else { 2 }).any(|_| loaded.recv() != Ok(true)) {
        return fail("A speech model is missing or damaged.");
    }
    let _ = out.send(json!({ "event": "ready", "version": 1 }));

    let mut recent: Vec<f32> = Vec::new();
    let mut talking = false;
    let (mut since_partial, mut since_still) = (0, 0);
    for line in std::io::stdin().lock().lines() {
        let Ok(line) = line else { break };
        match serde_json::from_str::<Op>(&line) {
            Ok(Op::Audio { pcm }) => {
                let (Some(listener), Some(sound)) = (&listener, samples(&pcm)) else { continue };
                let now = listener.hear(&sound);
                recent.extend_from_slice(&sound);
                if now && !talking {
                    let _ = out.send(json!({ "event": "speech" }));
                    (since_partial, since_still) = (0, 0);
                } else if now {
                    since_partial += sound.len();
                    since_still += sound.len();
                    if since_still >= STILL_EVERY {
                        since_still = 0;
                        let _ = out.send(json!({ "event": "speech" }));
                    }
                    if since_partial >= PARTIAL_EVERY {
                        since_partial = 0;
                        let number = utterance.fetch_add(1, SeqCst) + 1;
                        let _ = hear.send(Heard::Partial(number, recent.clone()));
                    }
                }
                talking = now;
                if listener.finished() {
                    utterance.fetch_add(1, SeqCst);
                    // Not only what the listener marked: it cuts so close that short words at both ends are lost.
                    let _ = hear.send(Heard::Final(std::mem::take(&mut recent)));
                }
                if !talking && recent.len() > BEFORE {
                    recent.drain(..recent.len() - BEFORE);
                }
            }
            Ok(Op::Clear) => {
                if let Some(listener) = &listener {
                    listener.forget();
                }
                recent.clear();
                talking = false;
                utterance.fetch_add(1, SeqCst);
            }
            Ok(Op::Speak { id, text, speed }) => {
                let _ = say.send((hushed.load(SeqCst), id, text, speed));
            }
            Ok(Op::Hush) => {
                hushed.fetch_add(1, SeqCst);
            }
            Err(error) => {
                let _ = out.send(json!({ "event": "bad_request", "message": error.to_string() }));
            }
        }
    }
    // Nobody is on the call any more; a sentence half made is not worth waiting for.
    std::process::exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sound_goes_there_and_back() {
        let there = samples(&pcm(&[0.0, 0.5, -1.0, 3.0])).unwrap();
        for (a, b) in there.iter().zip([0.0, 0.5, -1.0, 1.0]) {
            assert!((a - b).abs() < 0.001);
        }
        assert!(samples("not base64!").is_none());
    }

    #[test]
    fn words_whisper_makes_up_are_not_heard() {
        assert!(invented("Hãy subscribe cho kênh Ghiền Mì Gõ!"));
        assert!(!invented("Mở kênh chat giúp mình"));
    }
}
