//! The four models, each in its own folder under the one given with --models.
use crate::RATE;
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
    pub fn finished(&self) -> Vec<Vec<f32>> {
        let mut all = Vec::new();
        while let Some(part) = self.0.front() {
            all.push(part.samples().to_vec());
            self.0.pop();
        }
        all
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

pub struct Voice {
    tts: OfflineTts,
    number: i32,
}
impl Voice {
    pub fn open(models: &Path, number: i32) -> Option<Self> {
        let folder = models.join("supertonic-3");
        let mut config = OfflineTtsConfig::default();
        let parts = &mut config.model.supertonic;
        parts.duration_predictor = Some(file(&folder, "duration_predictor.int8.onnx")?);
        parts.text_encoder = Some(file(&folder, "text_encoder.int8.onnx")?);
        parts.vector_estimator = Some(file(&folder, "vector_estimator.int8.onnx")?);
        parts.vocoder = Some(file(&folder, "vocoder.int8.onnx")?);
        parts.tts_json = Some(file(&folder, "tts.json")?);
        parts.unicode_indexer = Some(file(&folder, "unicode_indexer.bin")?);
        parts.voice_style = Some(file(&folder, "voice.bin")?);
        config.model.num_threads = threads();
        let tts = OfflineTts::create(&config)?;
        let number = number.clamp(0, (tts.num_speakers() - 1).max(0));
        Some(Self { tts, number })
    }
    pub fn say(&self, text: &str, language: &str, turn: u64, hushed: &Arc<AtomicU64>) -> Option<(i32, Vec<f32>)> {
        // A zero byte would end the program inside the library.
        let text = text.replace('\0', " ");
        let config = GenerationConfig { sid: self.number, num_steps: 8, extra: Some(HashMap::from([("lang".into(), language.into())])), ..Default::default() };
        let wanted = hushed.clone();
        let sound = self.tts.generate_with_config(&text, &config, Some(move |_: &[f32], _: f32| wanted.load(SeqCst) == turn))?;
        (hushed.load(SeqCst) == turn).then(|| (sound.sample_rate(), sound.samples().to_vec()))
    }
}
