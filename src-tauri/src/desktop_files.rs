//! A narrowly scoped, reviewed create-only Desktop text-file action.
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::OpenOptions,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{Manager, State};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopPreview {
    id: String,
    path: PathBuf,
    filename: String,
    content: String,
    #[serde(skip)]
    created: Option<Instant>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopReceipt {
    path: PathBuf,
    filename: String,
    bytes: usize,
    verified: bool,
    sha256: String,
}
#[derive(Default)]
pub struct DesktopFiles {
    pending: Mutex<HashMap<String, DesktopPreview>>,
}

fn validate(filename: &str, content: &str) -> Result<(), String> {
    let stem = filename
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str())
        || (1..=9).any(|n| stem == format!("COM{n}") || stem == format!("LPT{n}"));
    if filename.is_empty()
        || filename.chars().count() > 120
        || filename
            .chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
        || filename.ends_with([' ', '.'])
        || !filename.to_ascii_lowercase().ends_with(".txt")
        || reserved
    {
        return Err(
            "Use a single valid .txt filename, without directories or Windows reserved names."
                .into(),
        );
    }
    if content.len() > 16000 {
        return Err("Text files are limited to 16,000 UTF-8 bytes per action.".into());
    }
    Ok(())
}
fn prepare(root: &Path, filename: String, content: String) -> Result<DesktopPreview, String> {
    validate(&filename, &content)?;
    let root = root
        .canonicalize()
        .map_err(|e| format!("Cannot locate the Windows Desktop: {e}"))?;
    if !root.is_dir() {
        return Err("The Windows Desktop location is not a directory.".into());
    }
    let path = root.join(&filename);
    if path.try_exists().map_err(|e| e.to_string())? {
        return Err(format!("{filename} already exists on your Desktop. Choose a different filename; existing files are never overwritten."));
    }
    Ok(DesktopPreview {
        id: uuid::Uuid::new_v4().to_string(),
        path,
        filename,
        content,
        created: Some(Instant::now()),
    })
}
fn create(preview: DesktopPreview) -> Result<DesktopReceipt, String> {
    if preview.created.unwrap().elapsed() > Duration::from_secs(300) {
        return Err("File preview expired. Review a fresh preview before creating it.".into());
    }
    // create_new rejects existing files, including symlinks and races after preview.
    let mut file = OpenOptions::new()
        .read(true)
        .write(true)
        .create_new(true)
        .open(&preview.path)
        .map_err(|e| {
            format!("The file was not created: {e}. Existing files are never overwritten.")
        })?;
    let write_result = (|| -> std::io::Result<Vec<u8>> {
        file.write_all(preview.content.as_bytes())?;
        file.sync_all()?;
        file.seek(SeekFrom::Start(0))?;
        let mut actual = Vec::new();
        file.read_to_end(&mut actual)?;
        Ok(actual)
    })();
    let actual = write_result.map_err(|e| {
        format!(
            "File was created at {}, but writing/read-back failed: {e}. No success was verified.",
            preview.path.display()
        )
    })?;
    if actual != preview.content.as_bytes() {
        return Err(format!(
            "File was created at {}, but read-back did not match. No success was verified.",
            preview.path.display()
        ));
    }
    Ok(DesktopReceipt {
        path: preview.path,
        filename: preview.filename,
        bytes: actual.len(),
        verified: true,
        sha256: format!("{:x}", Sha256::digest(&actual)),
    })
}
fn prepare_available(
    root: &Path,
    filename: String,
    content: String,
    unique: bool,
) -> Result<DesktopPreview, String> {
    validate(&filename, &content)?;
    if unique
        && root
            .join(&filename)
            .try_exists()
            .map_err(|e| e.to_string())?
    {
        let stem = filename[..filename.len() - 4]
            .chars()
            .take(105)
            .collect::<String>();
        for n in 2..=100 {
            let candidate = format!("{stem} ({n}).txt");
            if !root
                .join(&candidate)
                .try_exists()
                .map_err(|e| e.to_string())?
            {
                return prepare(root, candidate, content);
            }
        }
        return Err("No free filename was found. Choose a different .txt filename.".into());
    }
    prepare(root, filename, content)
}
#[tauri::command]
pub fn desktop_directory(app: tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .desktop_dir()
        .map_err(|e| e.to_string())?
        .canonicalize()
        .map_err(|e| format!("Cannot locate your Windows Desktop: {e}"))
}
#[tauri::command]
pub fn prepare_desktop_file(
    app: tauri::AppHandle,
    state: State<DesktopFiles>,
    filename: String,
    content: String,
    unique: Option<bool>,
) -> Result<DesktopPreview, String> {
    let preview = prepare_available(
        &desktop_directory(app)?,
        filename,
        content,
        unique.unwrap_or(false),
    )?;
    let mut pending = state.pending.lock().unwrap();
    pending.retain(|_, p| p.created.unwrap().elapsed() < Duration::from_secs(300));
    if pending.len() >= 8 {
        return Err("Too many pending file previews. Cancel an existing one first.".into());
    }
    pending.insert(preview.id.clone(), preview.clone());
    Ok(preview)
}
#[tauri::command]
pub fn cancel_desktop_file(state: State<DesktopFiles>, id: String) {
    state.pending.lock().unwrap().remove(&id);
}
#[tauri::command]
pub fn create_desktop_file(
    state: State<DesktopFiles>,
    id: String,
) -> Result<DesktopReceipt, String> {
    let preview = state
        .pending
        .lock()
        .unwrap()
        .remove(&id)
        .ok_or("File preview was cancelled, already used, or expired.")?;
    create(preview)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn filenames_cannot_escape_or_name_devices() {
        for name in [
            "../x.txt",
            "C:\\x.txt",
            "x/y.txt",
            "CON.txt",
            "com1.txt",
            "a.exe",
            "a.txt.",
            "a.txt ",
            "NUL.any.txt",
        ] {
            assert!(validate(name, "hello").is_err(), "{name}");
        }
        assert!(validate("José's note.txt", "Hello 🌎").is_ok());
    }
    #[test]
    fn create_is_verified_and_never_overwrites_even_after_preview() {
        let root =
            std::env::temp_dir().join(format!("defrag-desktop-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let preview = prepare(&root, "note.txt".into(), "Hello 🌎\n".into()).unwrap();
        assert!(!preview.path.exists());
        let receipt = create(preview).unwrap();
        assert!(receipt.verified);
        assert_eq!(receipt.bytes, 11);
        assert_eq!(
            std::fs::read_to_string(&receipt.path).unwrap(),
            "Hello 🌎\n"
        );
        assert!(prepare(&root, "note.txt".into(), "replace".into()).is_err());
        let unique = prepare_available(&root, "note.txt".into(), "new note".into(), true).unwrap();
        assert_eq!(unique.filename, "note (2).txt");
        assert!(!unique.path.exists());
        let preview = prepare(&root, "race.txt".into(), "replace".into()).unwrap();
        std::fs::write(&preview.path, "original").unwrap();
        assert!(create(preview).is_err());
        assert_eq!(
            std::fs::read_to_string(root.join("race.txt")).unwrap(),
            "original"
        );
        let mut expired = prepare(&root, "expired.txt".into(), "text".into()).unwrap();
        expired.created = Some(Instant::now() - Duration::from_secs(301));
        assert!(create(expired).is_err());
        assert!(!root.join("expired.txt").exists());
        for file in ["note.txt", "race.txt"] {
            std::fs::remove_file(root.join(file)).unwrap();
        }
        std::fs::remove_dir(root).unwrap();
    }
}
