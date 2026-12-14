use base64::Engine as _;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tauri::{Manager, State};
const MODEL_HASH: &str = "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21";
const RUNTIME_HASH: &str = "ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b";
struct RecordingCleanup(PathBuf);
impl Drop for RecordingCleanup {
    fn drop(&mut self) {
        for file in ["audio.wav", "transcript.txt"] {
            let _ = std::fs::remove_file(self.0.join(file));
        }
        let _ = std::fs::remove_dir(&self.0);
    }
}
pub struct Voice {
    root: PathBuf,
    gate: tokio::sync::Mutex<()>,
    cancel: Arc<AtomicBool>,
    active: AtomicBool,
}
impl Voice {
    pub fn new(app: &tauri::AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let root = app.path().app_local_data_dir()?.join("speech");
        std::fs::create_dir_all(&root)?;
        for entry in std::fs::read_dir(&root)?.flatten() {
            if entry
                .file_type()
                .is_ok_and(|t| t.is_dir() && !t.is_symlink())
                && entry
                    .file_name()
                    .to_str()
                    .and_then(|s| s.strip_prefix("recording-"))
                    .is_some_and(|id| uuid::Uuid::parse_str(id).is_ok())
            {
                drop(RecordingCleanup(entry.path()));
            }
        }
        Ok(Self {
            root,
            gate: tokio::sync::Mutex::new(()),
            cancel: Arc::new(AtomicBool::new(false)),
            active: AtomicBool::new(false),
        })
    }
    fn ready(&self) -> bool {
        self.root.join("runtime/whisper-cli.exe").is_file()
            && self
                .root
                .join("ggml-tiny.bin")
                .metadata()
                .is_ok_and(|m| m.len() == 77691713)
            && std::fs::read_to_string(self.root.join("verified"))
                .is_ok_and(|v| v == format!("{RUNTIME_HASH}\n{MODEL_HASH}"))
    }
    pub fn shutdown(&self) {
        self.cancel.store(true, Ordering::SeqCst);
    }
}
#[tauri::command]
pub fn voice_status(state: State<Voice>) -> Value {
    json!({"ready":state.ready(),"model":"Whisper tiny · multilingual","modelBytes":77691713,"storage":state.root,"busy":state.active.load(Ordering::SeqCst),"supported":cfg!(all(windows,target_arch="x86_64"))})
}
#[tauri::command]
pub async fn voice_setup(app: tauri::AppHandle, state: State<'_, Voice>) -> Result<(), String> {
    if !cfg!(all(windows, target_arch = "x86_64")) {
        return Err("Local speech currently supports Windows x64.".into());
    }
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "Speech engine is busy.")?;
    if state.ready() {
        return Ok(());
    }
    let runtime = state.root.join("runtime.zip");
    crate::downloads::verified(
        &app,
        "https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
        &runtime,
        RUNTIME_HASH,
        20_000_000,
        "voice-progress",
    )
    .await?;
    let dest = state.root.join("runtime");
    std::fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
    let mut archive =
        zip::ZipArchive::new(std::fs::File::open(&runtime).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    let mut size = 0;
    for i in 0..archive.len() {
        let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
        let path = std::path::Path::new(file.name());
        if path.parent() != Some(std::path::Path::new("Release")) {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .ok_or("Invalid runtime entry.")?
            .to_string();
        if name != "whisper-cli.exe" && !name.ends_with(".dll") {
            continue;
        }
        size += file.size();
        if file.is_symlink() || size > 64_000_000 || file.size() > 20_000_000 {
            return Err("Invalid speech runtime archive.".into());
        }
        let mut out = std::fs::File::create(dest.join(name)).map_err(|e| e.to_string())?;
        std::io::copy(&mut file, &mut out).map_err(|e| e.to_string())?;
    }
    let model = state.root.join("ggml-tiny.bin");
    if !model.metadata().is_ok_and(|m| {
        m.len() == 77691713
            && std::fs::read(&model)
                .is_ok_and(|b| format!("{:x}", Sha256::digest(&b)) == MODEL_HASH)
    }) {
        crate::downloads::verified(&app,"https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.bin",&model,MODEL_HASH,77691713,"voice-progress").await?;
    }
    if !dest.join("whisper-cli.exe").is_file() {
        return Err("Speech runtime did not contain the executable.".into());
    }
    std::fs::write(
        state.root.join("verified"),
        format!("{RUNTIME_HASH}\n{MODEL_HASH}"),
    )
    .map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(runtime);
    Ok(())
}
fn valid_wav(bytes: &[u8]) -> bool {
    bytes.len() >= 44
        && bytes.len() <= 1_920_044
        && &bytes[..4] == b"RIFF"
        && &bytes[8..16] == b"WAVEfmt "
        && u32::from_le_bytes(bytes[16..20].try_into().unwrap()) == 16
        && u16::from_le_bytes(bytes[20..22].try_into().unwrap()) == 1
        && u16::from_le_bytes(bytes[22..24].try_into().unwrap()) == 1
        && u32::from_le_bytes(bytes[24..28].try_into().unwrap()) == 16000
        && u16::from_le_bytes(bytes[34..36].try_into().unwrap()) == 16
        && &bytes[36..40] == b"data"
        && u32::from_le_bytes(bytes[40..44].try_into().unwrap()) as usize == bytes.len() - 44
}
#[tauri::command]
pub fn voice_cancel(state: State<Voice>) {
    state.shutdown();
}
#[tauri::command]
pub async fn voice_transcribe(
    state: State<'_, Voice>,
    data: String,
    language: String,
) -> Result<String, String> {
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "Speech engine is busy.")?;
    if !state.ready() {
        return Err("Set up local speech in Settings → Voice input.".into());
    }
    if data.len() > 2_560_060
        || language.len() > 8
        || !language
            .chars()
            .all(|c| c.is_ascii_alphabetic() || c == '-')
    {
        return Err("Invalid audio or language.")?;
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data)
        .map_err(|_| "Invalid audio encoding.")?;
    if !valid_wav(&bytes) {
        return Err("Use mono 16 kHz PCM16 WAV, at most 60 seconds.".into());
    }
    let root = state
        .root
        .join(format!("recording-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir(&root).map_err(|e| e.to_string())?;
    let _cleanup = RecordingCleanup(root.clone());
    let wav = root.join("audio.wav");
    std::fs::write(&wav, bytes).map_err(|e| e.to_string())?;
    let out = root.join("transcript");
    let exe = state.root.join("runtime/whisper-cli.exe");
    let model = state.root.join("ggml-tiny.bin");
    state.cancel.store(false, Ordering::SeqCst);
    state.active.store(true, Ordering::SeqCst);
    let cancel = state.cancel.clone();
    let args = vec![
        "-m".into(),
        model.to_string_lossy().into_owned(),
        "-f".into(),
        wav.to_string_lossy().into_owned(),
        "-l".into(),
        language,
        "-otxt".into(),
        "-of".into(),
        out.to_string_lossy().into_owned(),
        "-nt".into(),
        "-np".into(),
        "-t".into(),
        "4".into(),
    ];
    let cwd = root.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        crate::host_runtime::process(&exe, &args, Some(&cwd), 120, &cancel)
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|v| v);
    state.active.store(false, Ordering::SeqCst);
    let text = match result {
        Ok(run) if run.ok => std::fs::read_to_string(out.with_extension("txt"))
            .map_err(|e| e.to_string())
            .and_then(|s| {
                if s.len() > 12000 {
                    Err("Transcript exceeded 12,000 characters.".into())
                } else {
                    Ok(s.trim().to_string())
                }
            }),
        Ok(run) => Err(if run.cancelled {
            "Transcription cancelled.".into()
        } else {
            format!(
                "Speech transcription failed: {}",
                run.stderr.chars().take(600).collect::<String>()
            )
        }),
        Err(e) => Err(e),
    };
    for name in ["audio.wav", "transcript.txt"] {
        let _ = std::fs::remove_file(root.join(name));
    }
    let _ = std::fs::remove_dir(root);
    text
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuses_malformed_or_oversize_audio() {
        assert!(!valid_wav(b"not audio"));
        let mut bytes = vec![0; 44];
        bytes[..4].copy_from_slice(b"RIFF");
        bytes[8..16].copy_from_slice(b"WAVEfmt ");
        bytes[16..20].copy_from_slice(&16u32.to_le_bytes());
        bytes[20..22].copy_from_slice(&1u16.to_le_bytes());
        bytes[22..24].copy_from_slice(&1u16.to_le_bytes());
        bytes[24..28].copy_from_slice(&16000u32.to_le_bytes());
        bytes[34..36].copy_from_slice(&16u16.to_le_bytes());
        bytes[36..40].copy_from_slice(b"data");
        assert!(valid_wav(&bytes));
        bytes[24] = 1;
        assert!(!valid_wav(&bytes));
    }
}
