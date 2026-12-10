use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{sync::Mutex, time::Duration};
use tauri::{Manager, State};

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebSettings {
    #[serde(default)]
    provider: String,
    #[serde(default)]
    api_key: String,
}
pub struct WebSearch {
    settings: Mutex<WebSettings>,
    path: std::path::PathBuf,
}
impl WebSearch {
    pub fn new(app: &tauri::AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let path = app.path().app_local_data_dir()?.join("web-settings.json");
        let settings = std::fs::read_to_string(&path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        Ok(Self {
            settings: Mutex::new(settings),
            path,
        })
    }
}
fn clean(html: &str) -> String {
    scraper::Html::parse_fragment(html)
        .root_element()
        .text()
        .collect::<Vec<_>>()
        .join(" ")
}
pub fn public_url(value: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(value) else {
        return false;
    };
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let host = url.host_str().unwrap_or("");
    !host.is_empty()
        && host != "localhost"
        && host.contains('.')
        && !host.ends_with(".local")
        && host.parse::<std::net::IpAddr>().is_err()
}
#[tauri::command]
pub fn web_settings(state: State<WebSearch>) -> Value {
    let settings = state.settings.lock().unwrap();
    json!({"provider":if settings.provider=="brave"{"brave"}else{"wikipedia"},"hasKey":!settings.api_key.is_empty()})
}
#[tauri::command]
pub fn save_web_settings(
    state: State<WebSearch>,
    provider: String,
    api_key: Option<String>,
) -> Result<(), String> {
    if !["brave", "wikipedia"].contains(&provider.as_str()) {
        return Err("Unknown search provider.".into());
    }
    let mut settings = state.settings.lock().unwrap().clone();
    settings.provider = provider;
    if let Some(key) = api_key {
        if key.len() > 512 || key.contains(['\r', '\n']) {
            return Err("Invalid search API key.".into());
        }
        settings.api_key = key.trim().into();
    }
    if settings.provider == "brave" && settings.api_key.is_empty() {
        return Err("Add your Brave Search API key to use broad web search.".into());
    }
    std::fs::write(
        &state.path,
        serde_json::to_vec(&settings).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    *state.settings.lock().unwrap() = settings;
    Ok(())
}
#[tauri::command]
pub async fn web_search(state: State<'_, WebSearch>, query: String) -> Result<Value, String> {
    if query.trim().is_empty() || query.len() > 3000 {
        return Err("Use a web search query up to 3,000 characters.".into());
    }
    let settings = state.settings.lock().unwrap().clone();
    let client = reqwest::Client::builder()
        .user_agent("DefragAI/0.3 (local desktop assistant)")
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.to_string())?;
    let request = if settings.provider == "brave" {
        client
            .get("https://api.search.brave.com/res/v1/web/search")
            .header("X-Subscription-Token", settings.api_key)
            .query(&[
                ("q", query.as_str()),
                ("count", "4"),
                ("safesearch", "moderate"),
            ])
    } else {
        client.get("https://en.wikipedia.org/w/api.php").query(&[
            ("action", "query"),
            ("list", "search"),
            ("srsearch", query.as_str()),
            ("srlimit", "4"),
            ("format", "json"),
        ])
    };
    let response = request
        .send()
        .await
        .map_err(|e| format!("Web search unavailable: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Search provider rejected the request: {e}"))?;
    let mut stream = response.bytes_stream();
    let mut bytes = vec![];
    while let Some(chunk) = stream.next().await {
        bytes.extend_from_slice(&chunk.map_err(|e| e.to_string())?);
        if bytes.len() > 2_000_000 {
            return Err("Search response too large.".into());
        }
    }
    let result: Value = serde_json::from_slice(&bytes).map_err(|_| "Invalid search response.")?;
    let entries = if settings.provider == "brave" {
        result["web"]["results"].as_array()
    } else {
        result["query"]["search"].as_array()
    }
    .ok_or("No search results returned.")?;
    let mut sources = vec![];
    for entry in entries.iter().take(4) {
        let title = entry["title"].as_str().unwrap_or("");
        let url = if settings.provider == "brave" {
            entry["url"].as_str().unwrap_or("").to_string()
        } else {
            format!(
                "https://en.wikipedia.org/?curid={}",
                entry["pageid"].as_u64().unwrap_or(0)
            )
        };
        if !public_url(&url) {
            continue;
        }
        let excerpt = clean(
            entry[if settings.provider == "brave" {
                "description"
            } else {
                "snippet"
            }]
            .as_str()
            .unwrap_or(""),
        );
        sources.push(json!({"id":format!("W{}",sources.len()+1),"kind":"web","title":title,"url":url,"excerpt":excerpt.chars().take(700).collect::<String>(),"provider":if settings.provider=="brave"{"Brave Search"}else{"Wikipedia"}}));
    }
    Ok(json!(sources))
}
#[tauri::command]
pub fn open_reference(url: String) -> Result<(), String> {
    if !public_url(&url) {
        return Err("Only public HTTPS reference links can be opened.".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &url])
            .creation_flags(0x08000000)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    return Err("External links are currently supported on Windows.".into());
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn links_reject_local_and_executable_schemes() {
        for bad in [
            "http://example.com",
            "javascript:alert(1)",
            "https://127.0.0.1/a",
            "https://localhost/a",
            "https://x.local",
            "https://user:password@example.com",
        ] {
            assert!(!public_url(bad));
        }
        assert!(public_url("https://en.wikipedia.org/?curid=14627"));
    }
}
