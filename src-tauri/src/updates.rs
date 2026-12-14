use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{path::PathBuf, sync::Mutex, time::Duration};
use tauri::{Manager, State};
const REPO: &str = "https://github.com/surelle-ha/defrag-ai";
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    available: bool,
    release_url: String,
    #[serde(skip)]
    hash: String,
    #[serde(skip)]
    url: String,
}
pub struct Updates {
    root: PathBuf,
    latest: Mutex<Option<UpdateInfo>>,
    downloaded: Mutex<Option<(PathBuf, String)>>,
    gate: tokio::sync::Mutex<()>,
}
impl Updates {
    pub fn new(app: &tauri::AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let root = app.path().app_local_data_dir()?.join("updates");
        std::fs::create_dir_all(&root)?;
        Ok(Self {
            root,
            latest: Mutex::new(None),
            downloaded: Mutex::new(None),
            gate: tokio::sync::Mutex::new(()),
        })
    }
}
fn version(value: &str) -> Option<[u64; 3]> {
    let mut parts = value.split('.');
    let mut out = [0; 3];
    for slot in &mut out {
        let part = parts.next()?;
        if part.is_empty()
            || !part.bytes().all(|b| b.is_ascii_digit())
            || (part.len() > 1 && part.starts_with('0'))
        {
            return None;
        }
        *slot = part.parse().ok()?;
    }
    if parts.next().is_some() {
        None
    } else {
        Some(out)
    }
}
fn checksum(text: &str, name: &str) -> Result<String, String> {
    for line in text.lines() {
        let mut parts = line.split_whitespace();
        let hash = parts.next().unwrap_or("");
        if parts.next().map(|v| v.trim_start_matches('*')) == Some(name)
            && hash.len() == 64
            && hash.chars().all(|c| c.is_ascii_hexdigit())
        {
            return Ok(hash.to_lowercase());
        }
    }
    Err("The release does not include a valid installer checksum.".into())
}
#[tauri::command]
pub async fn updates_check(
    app: tauri::AppHandle,
    state: State<'_, Updates>,
) -> Result<UpdateInfo, String> {
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "An update operation is already running.")?;
    // Follow the public release URL rather than depending on the shared GitHub API quota.
    let client = reqwest::Client::builder()
        .user_agent("Defrag-AI-update-check")
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| e.to_string())?;
    let response = client
        .head(format!("{REPO}/releases/latest"))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    let release_url = response.url().to_string();
    let prefix = format!("{REPO}/releases/tag/v");
    let latest = release_url
        .strip_prefix(&prefix)
        .ok_or("The release redirect was not from the configured repository.")?
        .to_string();
    let parsed = version(&latest).ok_or("The latest release has an unsupported version tag.")?;
    let current = version(&app.package_info().version.to_string())
        .ok_or("Installed version is not stable.")?;
    let available = parsed > current && cfg!(all(windows, target_arch = "x86_64"));
    let name = format!("Defrag-AI_{latest}_x64-setup.exe");
    let url = format!("{REPO}/releases/download/v{latest}/{name}");
    let hash = if available {
        let response = client
            .get(format!("{REPO}/releases/download/v{latest}/SHA256SUMS.txt"))
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        if response.content_length().unwrap_or(0) > 8192 {
            return Err("Release checksum file is too large.".into());
        }
        let mut stream = response.bytes_stream();
        let mut bytes = Vec::new();
        while let Some(chunk) = stream.next().await {
            let chunk = chunk.map_err(|e| e.to_string())?;
            if bytes.len() + chunk.len() > 8192 {
                return Err("Release checksum file is too large.".into());
            }
            bytes.extend_from_slice(&chunk);
        }
        checksum(
            std::str::from_utf8(&bytes).map_err(|_| "Invalid checksum file.")?,
            &name,
        )?
    } else {
        String::new()
    };
    let info = UpdateInfo {
        version: latest,
        available,
        release_url,
        hash,
        url,
    };
    if state
        .latest
        .lock()
        .unwrap()
        .as_ref()
        .is_some_and(|old| old.version != info.version)
    {
        state.downloaded.lock().unwrap().take();
    }
    *state.latest.lock().unwrap() = Some(info.clone());
    Ok(info)
}
#[tauri::command]
pub async fn updates_download(
    app: tauri::AppHandle,
    state: State<'_, Updates>,
) -> Result<(), String> {
    let _guard = state
        .gate
        .try_lock()
        .map_err(|_| "An update operation is already running.")?;
    let info = state
        .latest
        .lock()
        .unwrap()
        .clone()
        .filter(|v| v.available)
        .ok_or("Check for a newer release first.")?;
    let path = state
        .root
        .join(format!("Defrag-AI_{}_x64-setup.exe", info.version));
    crate::downloads::verified(
        &app,
        &info.url,
        &path,
        &info.hash,
        512 * 1024 * 1024,
        "update-progress",
    )
    .await?;
    *state.downloaded.lock().unwrap() = Some((path, info.hash));
    Ok(())
}
#[tauri::command]
pub fn updates_install(app: tauri::AppHandle, state: State<Updates>) -> Result<(), String> {
    if app.config().identifier != "com.defragai.desktop" || cfg!(debug_assertions) {
        return Err("Installation is available only in the installed desktop app.".into());
    }
    let (path, expected) = state
        .downloaded
        .lock()
        .unwrap()
        .take()
        .ok_or("Download and verify an update first.")?;
    if path.parent() != Some(state.root.as_path())
        || format!(
            "{:x}",
            Sha256::digest(std::fs::read(&path).map_err(|e| e.to_string())?)
        ) != expected
    {
        return Err("Downloaded installer changed. Download it again.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new(&path)
            .args(["/P", "/R", "/UPDATE", "/NS"])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| e.to_string())?;
        app.state::<crate::voice::Voice>().shutdown();
        app.state::<crate::mcp::Mcp>().shutdown();
        app.state::<crate::host_runtime::HostRuntimes>().shutdown();
        app.state::<crate::ai::Inference>().shutdown();
        app.state::<crate::rag::Rag>().shutdown();
        app.exit(0);
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("In-app installation currently supports Windows x64.".into())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compares_versions_numerically_and_rejects_tags() {
        assert!(version("0.10.0") > version("0.9.5"));
        for value in ["1.2", "v1.2.3", "1.2.3-beta", "1.2.3/evil", "01.2.3"] {
            assert!(version(value).is_none())
        }
    }
    #[test]
    fn binds_checksum_to_the_exact_installer() {
        let hash = "a".repeat(64);
        assert_eq!(
            checksum(
                &format!("{hash}  Defrag-AI_0.10.0_x64-setup.exe"),
                "Defrag-AI_0.10.0_x64-setup.exe"
            )
            .unwrap(),
            hash
        );
        assert!(checksum(
            &format!("{hash}  other.exe"),
            "Defrag-AI_0.10.0_x64-setup.exe"
        )
        .is_err());
    }
}
