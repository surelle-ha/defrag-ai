//! Session-scoped folder access, versioned reads, and reviewed text-file changes.
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{Manager, State};
const MAX_FILE: usize = 128 * 1024;
fn hash(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
#[derive(Clone)]
enum Encoding {
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
}
fn decode(bytes: &[u8]) -> Result<(String, Encoding), String> {
    let (text, encoding) = if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        if bytes.len() % 2 != 0 {
            return Err("Invalid UTF-16 text.".into());
        }
        let le = bytes[0] == 0xff;
        let words = bytes[2..]
            .chunks_exact(2)
            .map(|c| {
                if le {
                    u16::from_le_bytes([c[0], c[1]])
                } else {
                    u16::from_be_bytes([c[0], c[1]])
                }
            })
            .collect::<Vec<_>>();
        (
            String::from_utf16(&words).map_err(|_| "Invalid UTF-16 text.")?,
            if le {
                Encoding::Utf16Le
            } else {
                Encoding::Utf16Be
            },
        )
    } else {
        let bom = bytes.starts_with(&[0xef, 0xbb, 0xbf]);
        (
            String::from_utf8(if bom {
                bytes[3..].to_vec()
            } else {
                bytes.to_vec()
            })
            .map_err(|_| {
                "This is not supported UTF-8/UTF-16 text. Use Library for PDF/Word extraction."
            })?,
            if bom {
                Encoding::Utf8Bom
            } else {
                Encoding::Utf8
            },
        )
    };
    if text
        .chars()
        .any(|c| c == '\0' || (c.is_control() && !['\n', '\r', '\t'].contains(&c)))
    {
        return Err("Binary files cannot be read or edited by the text-file tools.".into());
    }
    Ok((text, encoding))
}
fn encode(text: &str, encoding: &Encoding) -> Vec<u8> {
    match encoding {
        Encoding::Utf8 => text.as_bytes().to_vec(),
        Encoding::Utf8Bom => [vec![0xef, 0xbb, 0xbf], text.as_bytes().to_vec()].concat(),
        Encoding::Utf16Le | Encoding::Utf16Be => {
            let le = matches!(encoding, Encoding::Utf16Le);
            let mut result = if le {
                vec![0xff, 0xfe]
            } else {
                vec![0xfe, 0xff]
            };
            for c in text.encode_utf16() {
                result.extend_from_slice(&if le { c.to_le_bytes() } else { c.to_be_bytes() });
            }
            result
        }
    }
}
fn filename_ok(name: &str) -> Result<(), String> {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    if name.is_empty()
        || name == "."
        || name == ".."
        || name.chars().count() > 200
        || name.ends_with([' ', '.'])
        || name
            .chars()
            .any(|c| c.is_control() || "<>:\"/\\|?*".contains(c))
        || ["CON", "PRN", "AUX", "NUL"].contains(&stem.as_str())
        || (1..=9).any(|n| stem == format!("COM{n}") || stem == format!("LPT{n}"))
    {
        return Err("Use a valid filename without reserved names or path characters.".into());
    }
    let ext = Path::new(name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if [
        "exe", "dll", "sys", "com", "msi", "lnk", "zip", "7z", "rar", "pdf", "doc", "docx", "xls",
        "xlsx", "ppt", "pptx", "png", "jpg", "jpeg", "gif", "webp", "mp3", "mp4", "sqlite", "db",
    ]
    .contains(&ext.as_str())
    {
        return Err("These tools support text/code files, not binary formats. Use Library for PDF/Word extraction.".into());
    }
    Ok(())
}
#[derive(Clone)]
struct Snapshot {
    path: PathBuf,
    text: String,
    bytes: Vec<u8>,
    encoding: Encoding,
    hash: String,
    created: Instant,
}
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangePreview {
    id: String,
    path: PathBuf,
    kind: String,
    before: String,
    after: String,
    #[serde(skip)]
    original_hash: Option<String>,
    #[serde(skip)]
    encoding: Option<Encoding>,
    #[serde(skip)]
    created: Option<Instant>,
}
#[derive(Clone, Serialize)]
struct AccessPreview {
    id: String,
    path: PathBuf,
    #[serde(skip)]
    created: Option<Instant>,
}
#[derive(Default)]
struct Data {
    roots: Vec<PathBuf>,
    access: HashMap<String, AccessPreview>,
    reads: HashMap<String, Snapshot>,
    changes: HashMap<String, ChangePreview>,
}
pub struct FileWorkspace {
    data: Mutex<Data>,
    backup_dir: PathBuf,
    gate: Mutex<()>,
}
impl FileWorkspace {
    pub fn new(app: &tauri::AppHandle) -> Result<Self, String> {
        let base = std::env::var_os("WEBVIEW2_USER_DATA_FOLDER")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .unwrap_or(app.path().app_local_data_dir().map_err(|e| e.to_string())?);
        Ok(Self {
            data: Mutex::new(Data::default()),
            backup_dir: base.join("file-backups"),
            gate: Mutex::new(()),
        })
    }
    fn prune(data: &mut Data) {
        data.access
            .retain(|_, p| p.created.unwrap().elapsed() < Duration::from_secs(300));
        data.changes
            .retain(|_, p| p.created.unwrap().elapsed() < Duration::from_secs(300));
        data.reads
            .retain(|_, p| p.created.elapsed() < Duration::from_secs(900));
    }
    fn allowed(&self, path: &Path) -> bool {
        self.data
            .lock()
            .unwrap()
            .roots
            .iter()
            .any(|root| path.starts_with(root))
    }
    fn require(&self, path: &Path) -> Result<(), String> {
        if self.allowed(path) {
            Ok(())
        } else {
            Err("Folder access has not been granted or was revoked. Approve the folder, then read the file again.".into())
        }
    }
    fn access(&self, path: &Path) -> Result<AccessPreview, String> {
        let root = path.canonicalize().map_err(|e| e.to_string())?;
        let root = if root.is_dir() {
            root
        } else {
            root.parent().ok_or("No parent folder.")?.to_path_buf()
        };
        let preview = AccessPreview {
            id: uuid::Uuid::new_v4().to_string(),
            path: root,
            created: Some(Instant::now()),
        };
        let mut data = self.data.lock().unwrap();
        Self::prune(&mut data);
        if data.access.len() >= 8 {
            return Err("Cancel an existing access request first.".into());
        }
        data.access.insert(preview.id.clone(), preview.clone());
        Ok(preview)
    }
    fn grant(&self, id: &str) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        let p = data
            .access
            .remove(id)
            .ok_or("Folder access request was cancelled or expired.")?;
        if p.created.unwrap().elapsed() > Duration::from_secs(300) {
            return Err("Folder access request expired.".into());
        }
        let root = p.path.canonicalize().map_err(|e| e.to_string())?;
        if root != p.path {
            return Err("The folder changed. Request access again.".into());
        }
        if !data.roots.contains(&root) {
            data.roots.push(root);
        }
        Ok(())
    }
    fn checked(&self, path: &Path) -> Result<PathBuf, String> {
        let path = if path.exists() {
            path.canonicalize().map_err(|e| e.to_string())?
        } else {
            let name = path
                .file_name()
                .and_then(|n| n.to_str())
                .ok_or("Name a file.")?;
            filename_ok(name)?;
            path.parent()
                .ok_or("Name an existing parent folder.")?
                .canonicalize()
                .map_err(|e| format!("Parent folder must exist: {e}"))?
                .join(name)
        };
        self.require(&path)?;
        Ok(path)
    }
    fn read_bytes(&self, path: &Path) -> Result<Vec<u8>, String> {
        self.require(path)?;
        filename_ok(
            path.file_name()
                .and_then(|s| s.to_str())
                .ok_or("Name a text file.")?,
        )?;
        let file = File::open(path).map_err(|e| e.to_string())?;
        let actual = handle_path(&file, path)?;
        self.require(&actual)?;
        if actual != path {
            return Err("The file location changed. Read it again.".into());
        }
        if !file.metadata().map_err(|e| e.to_string())?.is_file() {
            return Err("This path is not a regular file.".into());
        }
        let mut bytes = Vec::new();
        file.take(MAX_FILE as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        if bytes.len() > MAX_FILE {
            return Err(
                "Text files are limited to 128 KB. Choose a smaller file or use Library.".into(),
            );
        }
        Ok(bytes)
    }
    fn read(&self, path: &Path, start: usize) -> Result<Value, String> {
        let path = self.checked(path)?;
        let bytes = self.read_bytes(&path)?;
        let (text, encoding) = decode(&bytes)?;
        let digest = hash(&bytes);
        let id = uuid::Uuid::new_v4().to_string();
        let lines = text.split_inclusive('\n').collect::<Vec<_>>();
        let total = lines.len().max(1);
        let start = start.max(1);
        if start > total {
            return Err(format!("File has only {total} lines."));
        }
        let excerpt = lines
            .iter()
            .skip(start - 1)
            .take(160)
            .copied()
            .collect::<String>();
        let content = excerpt.chars().take(4500).collect::<String>();
        let line_breaks = content.chars().filter(|&c| c == '\n').count();
        let end =
            (start + line_breaks.saturating_sub(usize::from(content.ends_with('\n')))).min(total);
        let result = json!({"readId":id,"path":path,"bytes":bytes.len(),"sha256":digest,"startLine":start,"endLine":end,"totalLines":total,"truncated":start>1||content.len()<text.len(),"content":content});
        let mut data = self.data.lock().unwrap();
        Self::prune(&mut data);
        if data.reads.len() >= 16 {
            let oldest = data
                .reads
                .iter()
                .min_by_key(|(_, s)| s.created)
                .map(|(k, _)| k.clone());
            if let Some(id) = oldest {
                data.reads.remove(&id);
            }
        }
        data.reads.insert(
            id,
            Snapshot {
                path,
                text,
                bytes,
                encoding,
                hash: digest,
                created: Instant::now(),
            },
        );
        Ok(result)
    }
    fn list(&self, path: &Path) -> Result<Value, String> {
        let path = self.checked(path)?;
        let mut entries = Vec::new();
        let mut truncated = false;
        for (index, item) in std::fs::read_dir(&path)
            .map_err(|e| e.to_string())?
            .enumerate()
        {
            if index >= 500 {
                truncated = true;
                break;
            }
            let item = item.map_err(|e| e.to_string())?;
            let ty = item.file_type().map_err(|e| e.to_string())?;
            entries.push(json!({"name":item.file_name().to_string_lossy(),"kind":if ty.is_dir(){"folder"}else if ty.is_symlink(){"link"}else{"file"}}));
        }
        entries.sort_by_key(|v| v["name"].as_str().unwrap_or("").to_lowercase());
        if entries.len() > 100 {
            truncated = true;
            entries.truncate(100);
        }
        Ok(json!({"path":path,"truncated":truncated,"entries":entries}))
    }
    fn prepare_create(&self, path: &Path, content: String) -> Result<ChangePreview, String> {
        let path = self.checked(path)?;
        filename_ok(
            path.file_name()
                .and_then(|s| s.to_str())
                .ok_or("Name a file.")?,
        )?;
        if path.try_exists().map_err(|e| e.to_string())? {
            return Err("File already exists. Read it and use file_edit instead; file_write never overwrites.".into());
        }
        if content.len() > 16000 || content.contains('\0') {
            return Err("Use up to 16,000 bytes of text per change.".into());
        }
        self.store(ChangePreview {
            id: uuid::Uuid::new_v4().to_string(),
            path,
            kind: "create".into(),
            before: String::new(),
            after: content,
            original_hash: None,
            encoding: Some(Encoding::Utf8),
            created: Some(Instant::now()),
        })
    }
    fn prepare_edit(
        &self,
        read_id: &str,
        old: &str,
        new: &str,
        mode: &str,
    ) -> Result<ChangePreview, String> {
        let snap = {
            let mut data = self.data.lock().unwrap();
            Self::prune(&mut data);
            data.reads
                .get(read_id)
                .cloned()
                .ok_or("Read the file first; that read ID is missing or expired.")?
        };
        self.require(&snap.path)?;
        if hash(&self.read_bytes(&snap.path)?) != snap.hash {
            return Err(
                "The file changed since it was read. Read it again before proposing an edit."
                    .into(),
            );
        }
        if new.len() > 16000 || new.contains('\0') {
            return Err("Use up to 16,000 bytes of replacement text per edit.".into());
        }
        let after = match mode {
            "append" => format!("{}{new}", snap.text),
            "replace" => {
                if old.is_empty() || snap.text.matches(old).count() != 1 {
                    return Err("The old text must match exactly once. Include enough surrounding text to identify the change.".into());
                }
                snap.text.replacen(old, new, 1)
            }
            _ => return Err("Use replace or append mode.".into()),
        };
        if encode(&after, &snap.encoding).len() > MAX_FILE {
            return Err("The edited file would exceed 128 KB.".into());
        }
        if after == snap.text {
            return Err("This edit would not change the file.".into());
        }
        self.store(ChangePreview {
            id: uuid::Uuid::new_v4().to_string(),
            path: snap.path,
            kind: "edit".into(),
            before: snap.text,
            after,
            original_hash: Some(hash(&snap.bytes)),
            encoding: Some(snap.encoding),
            created: Some(Instant::now()),
        })
    }
    fn store(&self, preview: ChangePreview) -> Result<ChangePreview, String> {
        let mut data = self.data.lock().unwrap();
        Self::prune(&mut data);
        if data.changes.len() >= 8 {
            return Err("Cancel an existing change preview first.".into());
        }
        data.changes.insert(preview.id.clone(), preview.clone());
        Ok(preview)
    }
    fn apply(&self, id: &str) -> Result<Value, String> {
        let _gate = self.gate.lock().unwrap();
        let preview = self
            .data
            .lock()
            .unwrap()
            .changes
            .remove(id)
            .ok_or("Change preview was cancelled, used, or expired.")?;
        if preview.created.unwrap().elapsed() > Duration::from_secs(300) {
            return Err("Change preview expired. Read and review again.".into());
        }
        let path = self.checked(&preview.path)?;
        if path != preview.path {
            return Err("The file location changed. Read and review again.".into());
        }
        let bytes = encode(&preview.after, preview.encoding.as_ref().unwrap());
        let mut backup = None;
        if preview.kind == "create" {
            let mut file = OpenOptions::new()
                .read(true)
                .write(true)
                .create_new(true)
                .open(&path)
                .map_err(|e| {
                    format!("File was not created; existing files are never overwritten: {e}")
                })?;
            self.require(&handle_path(&file, &path)?)?;
            file.write_all(&bytes)
                .and_then(|_| file.sync_all())
                .map_err(|e| format!("File was created but could not be fully written: {e}"))?;
        } else {
            let original = self.read_bytes(&path)?;
            if Some(hash(&original)) != preview.original_hash {
                return Err("The file changed after the preview. Nothing was edited. Read and review the latest version.".into());
            }
            std::fs::create_dir_all(&self.backup_dir).map_err(|e| e.to_string())?;
            let backup_path = self.backup_dir.join(format!("{}.bak", preview.id));
            let mut file = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&backup_path)
                .map_err(|e| e.to_string())?;
            file.write_all(&original)
                .and_then(|_| file.sync_all())
                .map_err(|e| e.to_string())?;
            let manifest = json!({"originalPath":path,"sha256":hash(&original),"savedAt":chrono::Utc::now().to_rfc3339()});
            std::fs::write(backup_path.with_extension("json"), manifest.to_string())
                .map_err(|e| e.to_string())?;
            let temp = path
                .parent()
                .unwrap()
                .join(format!(".defrag-{}.tmp", preview.id));
            let change = (|| -> Result<(), String> {
                let mut file = OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(&temp)
                    .map_err(|e| e.to_string())?;
                self.require(&handle_path(&file, &temp)?)?;
                file.write_all(&bytes)
                    .and_then(|_| file.sync_all())
                    .map_err(|e| e.to_string())?;
                drop(file);
                if Some(hash(&self.read_bytes(&path)?)) != preview.original_hash {
                    return Err("File changed during save preparation. Nothing was edited; read and review again.".into());
                }
                replace(&path, &temp).map_err(|e| {
                    format!(
                        "Could not save the edit: {e}. Original backup: {}",
                        backup_path.display()
                    )
                })
            })();
            let _ = std::fs::remove_file(&temp);
            change?;
            backup = Some(backup_path);
        }
        let actual = self
            .read_bytes(&path)
            .map_err(|e| format!("File was saved but read-back failed: {e}"))?;
        if actual != bytes {
            return Err(
                "File was saved but read-back did not match; inspect the file and its backup."
                    .into(),
            );
        }
        Ok(
            json!({"operation":preview.kind,"path":path,"bytes":bytes.len(),"verified":true,"sha256":hash(&actual),"backupPath":backup}),
        )
    }
}
fn handle_path(file: &File, _fallback: &Path) -> Result<PathBuf, String> {
    #[cfg(windows)]
    {
        use std::os::windows::{ffi::OsStringExt, io::AsRawHandle};
        use windows_sys::Win32::Storage::FileSystem::GetFinalPathNameByHandleW;
        let mut buf = vec![0u16; 32768];
        let len = unsafe {
            GetFinalPathNameByHandleW(
                file.as_raw_handle() as _,
                buf.as_mut_ptr(),
                buf.len() as u32,
                0,
            )
        };
        if len == 0 || len as usize >= buf.len() {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(PathBuf::from(std::ffi::OsString::from_wide(
            &buf[..len as usize],
        )))
    }
    #[cfg(not(windows))]
    {
        let _ = file;
        Ok(_fallback.to_path_buf())
    }
}
fn replace(path: &Path, temp: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::ReplaceFileW;
        let old = path
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>();
        let new = temp
            .as_os_str()
            .encode_wide()
            .chain(Some(0))
            .collect::<Vec<_>>();
        if unsafe {
            ReplaceFileW(
                old.as_ptr(),
                new.as_ptr(),
                std::ptr::null(),
                0,
                std::ptr::null(),
                std::ptr::null(),
            )
        } == 0
        {
            Err(std::io::Error::last_os_error().to_string())
        } else {
            Ok(())
        }
    }
    #[cfg(not(windows))]
    {
        std::fs::rename(temp, path).map_err(|e| e.to_string())
    }
}
fn resolve(app: &tauri::AppHandle, raw: &str) -> Result<PathBuf, String> {
    if raw.len() > 32700 || raw.contains('\0') {
        return Err("Invalid file path.".into());
    }
    let normalized = raw.replace('/', "\\");
    let upper = normalized.to_ascii_uppercase();
    if upper.starts_with(r"\\.\")
        || upper.starts_with(r"\\?\GLOBALROOT")
        || upper.starts_with(r"\\?\UNC\")
        || (upper.starts_with(r"\\") && !upper.starts_with(r"\\?\"))
    {
        return Err("Use a local disk folder. Network shares and device paths are not supported by the file tools.".into());
    }
    let parts = normalized.splitn(2, '\\').collect::<Vec<_>>();
    let base = match parts[0].to_lowercase().as_str() {
        "desktop" | "$desktop" => Some(app.path().desktop_dir()),
        "documents" | "$documents" => Some(app.path().document_dir()),
        "downloads" | "$downloads" => Some(app.path().download_dir()),
        _ => None,
    };
    let path = if let Some(base) = base {
        let root = base.map_err(|e| e.to_string())?;
        if parts.len() > 1 {
            root.join(parts[1])
        } else {
            root
        }
    } else {
        PathBuf::from(raw)
    };
    if !path.is_absolute() {
        return Err(
            "Use an absolute path or Desktop/Documents/Downloads followed by a relative path."
                .into(),
        );
    }
    #[cfg(windows)]
    {
        let text = path.to_string_lossy();
        let s = text.strip_prefix(r"\\?\").unwrap_or(&text);
        let rest = if s.as_bytes().get(1) == Some(&b':') {
            &s[2..]
        } else {
            s
        };
        if rest.contains(':') {
            return Err("Alternate data streams and device paths are not supported.".into());
        }
    }
    Ok(path)
}
#[tauri::command]
pub fn file_workspace_status(app: tauri::AppHandle, state: State<FileWorkspace>) -> Value {
    json!({"roots":state.data.lock().unwrap().roots,"locations":{"Desktop":app.path().desktop_dir().ok(),"Documents":app.path().document_dir().ok(),"Downloads":app.path().download_dir().ok()},"backupDirectory":state.backup_dir})
}
#[tauri::command]
pub fn prepare_folder_access(
    app: tauri::AppHandle,
    state: State<FileWorkspace>,
    path: String,
) -> Result<Value, String> {
    let path = resolve(&app, &path)?;
    let root = if path.exists() {
        path
    } else {
        path.parent()
            .ok_or("Name an existing folder.")?
            .to_path_buf()
    };
    if state.allowed(&root.canonicalize().map_err(|e| e.to_string())?) {
        return Ok(json!({"allowed":true}));
    }
    serde_json::to_value(state.access(&root)?).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn grant_folder_access(state: State<FileWorkspace>, id: String) -> Result<(), String> {
    state.grant(&id)
}
#[tauri::command]
pub fn revoke_folder_access(state: State<FileWorkspace>, path: String) {
    state
        .data
        .lock()
        .unwrap()
        .roots
        .retain(|p| p != Path::new(&path));
}
#[tauri::command]
pub fn cancel_file_action(state: State<FileWorkspace>, id: String) {
    let mut data = state.data.lock().unwrap();
    data.access.remove(&id);
    data.changes.remove(&id);
}
#[tauri::command]
pub fn agent_file_read(
    app: tauri::AppHandle,
    state: State<FileWorkspace>,
    path: String,
    start_line: Option<usize>,
) -> Result<Value, String> {
    state.read(&resolve(&app, &path)?, start_line.unwrap_or(1))
}
#[tauri::command]
pub fn agent_file_list(
    app: tauri::AppHandle,
    state: State<FileWorkspace>,
    path: String,
) -> Result<Value, String> {
    state.list(&resolve(&app, &path)?)
}
#[tauri::command]
pub fn prepare_file_write(
    app: tauri::AppHandle,
    state: State<FileWorkspace>,
    path: String,
    content: String,
) -> Result<ChangePreview, String> {
    state.prepare_create(&resolve(&app, &path)?, content)
}
#[tauri::command]
pub fn prepare_file_edit(
    state: State<FileWorkspace>,
    read_id: String,
    old_text: Option<String>,
    new_text: String,
    mode: Option<String>,
) -> Result<ChangePreview, String> {
    state.prepare_edit(
        &read_id,
        &old_text.unwrap_or_default(),
        &new_text,
        &mode.unwrap_or_else(|| "replace".into()),
    )
}
#[tauri::command]
pub fn apply_file_change(state: State<FileWorkspace>, id: String) -> Result<Value, String> {
    state.apply(&id)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paginated_line_ranges_do_not_skip_a_line() {
        let (root, files, w) = fixture();
        allow(&w, &files);
        let path = files.join("lines.txt");
        let text = (1..=300).map(|i| format!("line {i}\n")).collect::<String>();
        std::fs::write(&path, &text).unwrap();
        let first = w.read(&path, 1).unwrap();
        assert_eq!(first["endLine"], 160);
        let second = w.read(&path, 161).unwrap();
        assert!(second["content"]
            .as_str()
            .unwrap()
            .starts_with("line 161\n"));
        assert_eq!(
            format!(
                "{}{}",
                first["content"].as_str().unwrap(),
                second["content"].as_str().unwrap()
            ),
            text
        );
        cleanup(&root);
    }
    fn fixture() -> (PathBuf, PathBuf, FileWorkspace) {
        let root = std::env::temp_dir().join(format!("defrag-workspace-{}", uuid::Uuid::new_v4()));
        let files = root.join("files");
        std::fs::create_dir_all(&files).unwrap();
        let workspace = FileWorkspace {
            data: Mutex::new(Data::default()),
            backup_dir: root.join("backups"),
            gate: Mutex::new(()),
        };
        (root, files, workspace)
    }
    fn allow(w: &FileWorkspace, root: &Path) {
        let p = w.access(root).unwrap();
        w.grant(&p.id).unwrap();
    }
    fn cleanup(root: &Path) {
        let resolved = root.canonicalize().unwrap();
        let temp = std::env::temp_dir().canonicalize().unwrap();
        assert!(resolved.starts_with(&temp));
        assert!(root
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("defrag-workspace-"));
        std::fs::remove_dir_all(resolved).unwrap();
    }
    #[test]
    fn reads_and_listing_require_granted_folder_and_cannot_escape() {
        let (root, files, w) = fixture();
        std::fs::write(files.join("note.md"), "Local note").unwrap();
        std::fs::write(root.join("outside.txt"), "private").unwrap();
        assert!(w.read(&files.join("note.md"), 1).is_err());
        let p = w.access(&files).unwrap();
        assert!(w.read(&files.join("note.md"), 1).is_err());
        w.grant(&p.id).unwrap();
        assert!(w.grant(&p.id).is_err());
        assert_eq!(
            w.read(&files.join("note.md"), 1).unwrap()["content"],
            "Local note"
        );
        assert_eq!(w.list(&files).unwrap()["entries"][0]["name"], "note.md");
        assert!(w.read(&files.join("../outside.txt"), 1).is_err());
        assert!(w
            .prepare_create(&files.join("../new.txt"), "no".into())
            .is_err());
        w.data.lock().unwrap().roots.clear();
        assert!(w.read(&files.join("note.md"), 1).is_err());
        cleanup(&root);
    }
    #[test]
    fn editing_backs_up_original_and_verifies_exact_patch() {
        let (root, files, w) = fixture();
        let path = files.join("config.json");
        let original = "{\r\n  \"color\": \"red\",\r\n  \"keep\": true\r\n}\r\n";
        std::fs::write(&path, original).unwrap();
        allow(&w, &files);
        let read = w.read(&path, 1).unwrap();
        let preview = w
            .prepare_edit(read["readId"].as_str().unwrap(), "red", "blue", "replace")
            .unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), original);
        let receipt = w.apply(&preview.id).unwrap();
        assert_eq!(receipt["verified"], true);
        assert_eq!(
            std::fs::read_to_string(&path).unwrap(),
            original.replace("red", "blue")
        );
        assert_eq!(
            std::fs::read_to_string(receipt["backupPath"].as_str().unwrap()).unwrap(),
            original
        );
        assert!(w.apply(&preview.id).is_err());
        cleanup(&root);
    }
    #[test]
    fn concurrent_changes_and_revocation_block_saving() {
        let (root, files, w) = fixture();
        let path = files.join("note.txt");
        std::fs::write(&path, "old").unwrap();
        allow(&w, &files);
        let read = w.read(&path, 1).unwrap();
        let preview = w
            .prepare_edit(
                read["readId"].as_str().unwrap(),
                "old",
                "proposed",
                "replace",
            )
            .unwrap();
        std::fs::write(&path, "external change").unwrap();
        assert!(w.apply(&preview.id).unwrap_err().contains("changed"));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "external change");
        let read = w.read(&path, 1).unwrap();
        let preview = w
            .prepare_edit(read["readId"].as_str().unwrap(), "", " appended", "append")
            .unwrap();
        w.data.lock().unwrap().roots.clear();
        assert!(w.apply(&preview.id).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "external change");
        cleanup(&root);
    }
    #[test]
    fn create_only_races_binary_and_ambiguous_edits_are_rejected() {
        let (root, files, w) = fixture();
        allow(&w, &files);
        let path = files.join("new.py");
        let p = w.prepare_create(&path, "print(1)\n".into()).unwrap();
        std::fs::write(&path, "original").unwrap();
        assert!(w.apply(&p.id).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "original");
        std::fs::write(files.join("binary.txt"), [0, 1, 2, 3]).unwrap();
        assert!(w.read(&files.join("binary.txt"), 1).is_err());
        std::fs::write(files.join("big.txt"), vec![b'a'; MAX_FILE + 1]).unwrap();
        assert!(w.read(&files.join("big.txt"), 1).is_err());
        std::fs::write(files.join("repeat.txt"), "word word").unwrap();
        let r = w.read(&files.join("repeat.txt"), 1).unwrap();
        assert!(w
            .prepare_edit(r["readId"].as_str().unwrap(), "word", "changed", "replace")
            .is_err());
        assert!(w.prepare_edit("unknown", "old", "new", "replace").is_err());
        cleanup(&root);
    }
    #[test]
    fn utf16_encoding_and_bom_survive_edits() {
        let (root, files, w) = fixture();
        allow(&w, &files);
        let path = files.join("unicode.txt");
        let bytes = encode("Hello José\r\n", &Encoding::Utf16Le);
        std::fs::write(&path, &bytes).unwrap();
        let r = w.read(&path, 1).unwrap();
        assert_eq!(r["content"], "Hello José\r\n");
        let p = w
            .prepare_edit(r["readId"].as_str().unwrap(), "José", "世界", "replace")
            .unwrap();
        w.apply(&p.id).unwrap();
        assert_eq!(
            std::fs::read(&path).unwrap(),
            encode("Hello 世界\r\n", &Encoding::Utf16Le)
        );
        cleanup(&root);
    }
    #[test]
    fn expired_reads_and_previews_cannot_be_reused() {
        let (root, files, w) = fixture();
        allow(&w, &files);
        let path = files.join("note.txt");
        std::fs::write(&path, "original").unwrap();
        let r = w.read(&path, 1).unwrap();
        let id = r["readId"].as_str().unwrap();
        w.data.lock().unwrap().reads.get_mut(id).unwrap().created =
            Instant::now() - Duration::from_secs(901);
        assert!(w.prepare_edit(id, "original", "new", "replace").is_err());
        let p = w
            .prepare_create(&files.join("created.md"), "new".into())
            .unwrap();
        w.data
            .lock()
            .unwrap()
            .changes
            .get_mut(&p.id)
            .unwrap()
            .created = Some(Instant::now() - Duration::from_secs(301));
        assert!(w.apply(&p.id).is_err());
        assert!(!files.join("created.md").exists());
        cleanup(&root);
    }
}
