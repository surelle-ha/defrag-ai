use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::path::Path;
use tauri::Emitter;
pub async fn verified(
    app: &tauri::AppHandle,
    url: &str,
    path: &Path,
    expected: &str,
    max: u64,
    event: &str,
) -> Result<(), String> {
    let response = reqwest::Client::builder()
        .user_agent("Defrag-AI")
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?
        .get(url)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?;
    let total = response.content_length().unwrap_or(max);
    if total > max {
        return Err("Download exceeds its permitted size.".into());
    }
    let part = path.with_extension("part");
    let mut file = tokio::fs::File::create(&part)
        .await
        .map_err(|e| e.to_string())?;
    let mut stream = response.bytes_stream();
    let mut hash = Sha256::new();
    let mut received = 0u64;
    let mut last = std::time::Instant::now();
    let result = async {
        use tokio::io::AsyncWriteExt;
        while let Some(chunk) = stream.next().await {
            let bytes = chunk.map_err(|e| e.to_string())?;
            received += bytes.len() as u64;
            if received > max {
                return Err("Download exceeded its permitted size.".to_string());
            }
            hash.update(&bytes);
            file.write_all(&bytes).await.map_err(|e| e.to_string())?;
            if last.elapsed().as_millis() > 150 {
                let _ = app.emit(
                    event,
                    serde_json::json!({"received":received,"total":total}),
                );
                last = std::time::Instant::now();
            }
        }
        file.flush().await.map_err(|e| e.to_string())?;
        if format!("{:x}", hash.finalize()) != expected {
            return Err("Download checksum mismatch. Try again.".into());
        }
        Ok(())
    }
    .await;
    drop(file);
    if result.is_err() {
        let _ = tokio::fs::remove_file(&part).await;
        return result;
    }
    tokio::fs::rename(&part, path)
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.emit(
        event,
        serde_json::json!({"received":received,"total":received}),
    );
    Ok(())
}
