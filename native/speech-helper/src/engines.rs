//! The four models, each in its own folder under the one given with --models.
use crate::{english::WordList, korva, RATE};
use sherpa_onnx::{
    GenerationConfig, OfflineRecognizer, OfflineRecognizerConfig, OfflineTts, OfflineTtsConfig, SileroVadModelConfig, VadModelConfig, VoiceActivityDetector,
};
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
use std::sync::Arc;

/// Half the computer at most, and never more than helps.
fn threads() -> i32 {
    std::thread::available_parallelism().map_or(2, |n| (n.get() / 2).clamp(1, 6)) as i32
}

fn file(folder: &Path, name: &str) -> Option<String> {
    let path = folder.join(name);
    path.is_file().then(|| path.to_string_lossy().into_owned())
}

/// Knows when someone talks.
pub struct Listener(VoiceActivityDetector);
impl Listener {
    pub fn open(models: &Path) -> Option<Self> {
        let config = VadModelConfig {
            silero_vad: SileroVadModelConfig {
                model: Some(file(models, "vad.onnx")?),
                threshold: 0.5,
                // A pause this long ends the sentence.
                min_silence_duration: 0.6,
                min_speech_duration: 0.25,
                window_size: 512,
                max_speech_duration: 25.0,
            },
            sample_rate: RATE as i32,
            num_threads: 1,
            ..Default::default()
        };
        VoiceActivityDetector::create(&config, 60.0).map(Self)
    }
    pub fn hear(&self, sound: &[f32]) -> bool {
        self.0.accept_waveform(sound);
        self.0.detected()
    }
    /// Whether a sentence ended since the last time.
    pub fn finished(&self) -> bool {
        let ended = !self.0.is_empty();
        self.0.clear();
        ended
    }
    pub fn forget(&self) {
        self.0.reset();
        self.0.clear();
    }
}

/// Whisper for what is sent; a small quick one, when it is there, for the words shown while someone still talks.
/// Without Whisper the small one does both.
pub struct Ear {
    best: Option<OfflineRecognizer>,
    quick: Option<OfflineRecognizer>,
}
impl Ear {
    pub fn open(models: &Path, language: &str, light: bool) -> Option<Self> {
        let small = Self::small(&models.join("zipformer-vi"));
        if light {
            return small.map(|small| Self { best: None, quick: Some(small) });
        }
        let folder = models.join("whisper-turbo");
        let mut config = OfflineRecognizerConfig::default();
        config.model_config.whisper.encoder = Some(file(&folder, "turbo-encoder.int8.onnx")?);
        config.model_config.whisper.decoder = Some(file(&folder, "turbo-decoder.int8.onnx")?);
        config.model_config.whisper.language = Some(language.into());
        config.model_config.whisper.task = Some("transcribe".into());
        config.model_config.tokens = Some(file(&folder, "turbo-tokens.txt")?);
        config.model_config.num_threads = threads();
        Some(Self { best: Some(OfflineRecognizer::create(&config)?), quick: small.filter(|_| language == "vi") })
    }
    fn small(folder: &Path) -> Option<OfflineRecognizer> {
        let mut config = OfflineRecognizerConfig::default();
        config.model_config.transducer.encoder = Some(file(folder, "encoder.onnx")?);
        config.model_config.transducer.decoder = Some(file(folder, "decoder.onnx")?);
        config.model_config.transducer.joiner = Some(file(folder, "joiner.onnx")?);
        config.model_config.tokens = Some(file(folder, "tokens.txt")?);
        config.model_config.num_threads = 2;
        OfflineRecognizer::create(&config)
    }
    fn read(with: &OfflineRecognizer, sound: &[f32]) -> String {
        let stream = with.create_stream();
        stream.accept_waveform(RATE as i32, sound);
        with.decode(&stream);
        stream.get_result().map(|r| r.text.trim().to_string()).unwrap_or_default()
    }
    pub fn words(&self, sound: &[f32]) -> String {
        self.best.as_ref().map_or_else(|| self.quick(sound), |best| Self::read(best, sound))
    }
    pub fn quick(&self, sound: &[f32]) -> String {
        self.quick.as_ref().map(|q| Self::read(q, sound).to_lowercase()).unwrap_or_default()
    }
}

/// Which voice speaks: KorvaTTS for Vietnamese with English words in it, Kokoro for English.
#[derive(Clone)]
pub enum Speaker {
    /// One of the files in `voice_styles`, without its ending.
    Korva(String),
    /// The number of the voice in `voices.bin`, and whether it is a British one.
    Kokoro(i32, bool),
}

pub struct Voice {
    tts: OfflineTts,
    number: i32,
    steps: i32,
    /// Only Kokoro needs it.
    words: Option<WordList>,
}
impl Voice {
    pub fn open(models: &Path, speaker: &Speaker, steps: i32, at_once: Option<i32>) -> Option<Self> {
        let mut config = OfflineTtsConfig::default();
        config.model.num_threads = at_once.unwrap_or_else(threads);
        let mut words = None;
        let number = match speaker {
            Speaker::Korva(name) => {
                let folder = models.join("korva");
                let parts = &mut config.model.supertonic;
                parts.duration_predictor = Some(file(&folder, "duration_predictor.onnx")?);
                parts.text_encoder = Some(file(&folder, "text_encoder.onnx")?);
                parts.vector_estimator = Some(file(&folder, "vector_estimator.onnx")?);
                parts.vocoder = Some(file(&folder, "vocoder.onnx")?);
                parts.tts_json = Some(file(&folder, "tts.json")?);
                let (style, letters) = korva::prepare(&folder, name)?;
                parts.voice_style = Some(style.to_string_lossy().into_owned());
                parts.unicode_indexer = Some(letters.to_string_lossy().into_owned());
                0
            }
            Speaker::Kokoro(number, british) => {
                let folder = models.join("kokoro");
                let parts = &mut config.model.kokoro;
                parts.model = Some(file(&folder, "model.int8.onnx")?);
                parts.voices = Some(file(&folder, "voices.bin")?);
                parts.tokens = Some(file(&folder, "tokens.txt")?);
                let list = file(&folder, if *british { "lexicon-gb-en.txt" } else { "lexicon-us-en.txt" })?;
                words = Some(WordList::open(list.as_ref(), *british)?);
                parts.lexicon = Some(list);
                *number
            }
        };
        let tts = OfflineTts::create(&config)?;
        let number = number.clamp(0, (tts.num_speakers() - 1).max(0));
        Some(Self { tts, number, steps, words })
    }
    /// Both engines plan a shorter sentence for a higher speed, so the pitch stays.
    pub fn say(&self, text: &str, speed: f32, turn: u64, hushed: &Arc<AtomicU64>) -> Option<(i32, Vec<f32>)> {
        // A zero byte would end the program inside the library.
        let text = text.replace('\0', " ");
        let mut config = GenerationConfig { sid: self.number, speed: speed.clamp(0.5, 2.0), ..Default::default() };
        if let Some(words) = &self.words {
            config.phoneme_codepoints = Some(vec![words.sounds(&text).chars().map(|c| c as i32).collect()]);
        } else {
            config.num_steps = self.steps;
            config.extra = Some(HashMap::from([("lang".into(), "vi".into())]));
        }
        let wanted = hushed.clone();
        let sound = self.tts.generate_with_config(&text, &config, Some(move |_: &[f32], _: f32| wanted.load(SeqCst) == turn))?;
        if hushed.load(SeqCst) != turn {
            return None;
        }
        let rate = sound.sample_rate();
        let mut samples = sound.samples().to_vec();
        if self.words.is_none() {
            korva::clean_tail(&mut samples, rate as usize);
        }
        Some((rate, samples))
    }
}
