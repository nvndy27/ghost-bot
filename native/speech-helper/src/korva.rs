//! KorvaTTS is published with its voices and its letter table as JSON; the library reads plain numbers. They are written once, beside the model.
//! `clean_tail` follows `audio_post.py` of KorvaTTS (Apache-2.0, Copyright 2026 dogenthq).
use serde_json::Value;
use std::path::{Path, PathBuf};

fn numbers(value: &Value, out: &mut Vec<f32>) -> Option<()> {
    match value {
        Value::Array(all) => all.iter().try_for_each(|one| numbers(one, out)),
        _ => {
            out.push(value.as_f64()? as f32);
            Some(())
        }
    }
}

/// `style_ttl` is 1 x 50 x 256 and `style_dp` 1 x 8 x 16; both shapes stand before the numbers.
fn style(json: &Value) -> Option<Vec<u8>> {
    let (mut shapes, mut values) = (Vec::new(), Vec::new());
    for name in ["style_ttl", "style_dp"] {
        let data = json.get(name)?.get("data")?;
        let shape = [data.as_array()?.len(), data[0].as_array()?.len(), data[0][0].as_array()?.len()];
        let before = values.len();
        numbers(data, &mut values)?;
        if values.len() - before != shape.iter().product::<usize>() || values.len() == before {
            return None;
        }
        shapes.extend(shape);
    }
    Some(shapes.iter().flat_map(|n| (*n as i64).to_le_bytes()).chain(values.iter().flat_map(|n| n.to_le_bytes())).collect())
}

/// A letter that the model does not know is -1 there, which the library would take for the last one. It becomes a space.
fn letters(json: &Value) -> Option<Vec<u8>> {
    let all: Vec<i64> = json.as_array()?.iter().map(Value::as_i64).collect::<Option<_>>()?;
    let space = *all.get(usize::from(b' ')).filter(|id| **id >= 0)?;
    Some(all.iter().flat_map(|id| (if *id < 0 { space } else { *id } as i32).to_le_bytes()).collect())
}

fn turn(from: &Path, to: PathBuf, make: fn(&Value) -> Option<Vec<u8>>) -> Option<PathBuf> {
    if !to.is_file() {
        let json = serde_json::from_slice(&std::fs::read(from).ok()?).ok()?;
        // Whole or not at all: it is only made once. Two programs may do it at the same moment.
        let half = to.with_extension(format!("{}.half", std::process::id()));
        std::fs::write(&half, make(&json)?).ok()?;
        std::fs::rename(&half, &to).ok()?;
    }
    Some(to)
}

pub fn prepare(folder: &Path, voice: &str) -> Option<(PathBuf, PathBuf)> {
    if !voice.chars().all(|c| c.is_ascii_lowercase() || c == '_') {
        return None;
    }
    Some((
        turn(&folder.join(format!("{voice}.json")), folder.join(format!("{voice}.bin")), style)?,
        turn(&folder.join("unicode_indexer.json"), folder.join("unicode_indexer.bin"), letters)?,
    ))
}

/// The sound may end in a loud click after a pause, or in the middle of a wave. The click goes, and the end fades out.
pub fn clean_tail(sound: &mut Vec<f32>, rate: usize) {
    let frame = rate / 50;
    let gap = rate / 20;
    let (mut run, mut began, mut pause) = (0, 0, None);
    let mut at = sound.len().saturating_sub(rate * 6 / 10);
    while at + frame < sound.len() {
        let power = sound[at..at + frame].iter().map(|s| s * s).sum::<f32>() / frame as f32;
        if power.sqrt() < 0.01 {
            if run == 0 {
                began = at;
            }
            run += frame;
        } else {
            if run >= gap {
                pause = Some(began);
            }
            run = 0;
        }
        at += frame;
    }
    if run >= gap {
        pause = Some(began);
    }
    if let Some(pause) = pause {
        let after = &sound[(pause + gap).min(sound.len())..];
        let peak = after.iter().fold(0.0f32, |peak, s| peak.max(s.abs()));
        // Anything longer or quieter than a click is the last word.
        if peak < 0.05 || (after.len() <= rate * 35 / 100 && peak >= 0.4) {
            sound.truncate(pause + gap);
        }
    }
    let fade = (rate * 3 / 100).min(sound.len());
    let from = sound.len() - fade;
    for (i, s) in sound[from..].iter_mut().enumerate() {
        *s *= 1.0 - (i + 1) as f32 / fade as f32;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_voice_and_the_letters_become_numbers() {
        let made = style(&json!({ "style_ttl": { "data": [[[1.0, 2.0], [3.0, 4.0]]] }, "style_dp": { "data": [[[5.0]]] } })).unwrap();
        assert_eq!(made.len(), 6 * 8 + 5 * 4);
        assert_eq!(made[..8], 1i64.to_le_bytes());
        assert_eq!(made[made.len() - 4..], 5.0f32.to_le_bytes());
        assert!(style(&json!({ "style_ttl": { "data": [[[1.0, 2.0], [3.0]]] }, "style_dp": { "data": [[[5.0]]] } })).is_none());
        let mut table = vec![-1; 40];
        table[32] = 7;
        let made = letters(&json!(table)).unwrap();
        assert!(made.chunks(4).all(|id| id == 7i32.to_le_bytes()));
        assert!(prepare(Path::new("."), "../x").is_none());
    }

    #[test]
    fn a_click_after_the_last_word_goes_and_a_quiet_word_stays() {
        let rate = 1000;
        let word = |loud: f32, ms: usize| (0..ms).map(move |i| if i % 2 == 0 { loud } else { -loud });
        let mut click: Vec<f32> = word(0.3, 1000).chain(word(0.0, 200)).chain(word(0.9, 60)).collect();
        clean_tail(&mut click, rate);
        assert!((1000..1100).contains(&click.len()), "{}", click.len());
        let mut last: Vec<f32> = word(0.3, 1000).chain(word(0.0, 200)).chain(word(0.2, 200)).collect();
        clean_tail(&mut last, rate);
        assert_eq!(last.len(), 1400);
        assert_eq!(*last.last().unwrap(), 0.0);
        clean_tail(&mut Vec::new(), rate);
    }
}
