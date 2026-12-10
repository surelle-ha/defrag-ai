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
        sources.push(json!({"id":format!("W{}",sources.len()+1),"kind":"web","title":title,"url":url,"excerpt":excerpt.chars().take(700).collect::<String>(),"provider":if settings.provider=="brave"{"Brave Search"}else{"Wikipedia"},"retrievedAt":chrono::Utc::now().to_rfc3339()}));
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
fn permitted_city(city: &str, question: &str) -> bool {
    let city = city.trim();
    (2..=80).contains(&city.chars().count())
        && city
            .chars()
            .all(|c| c.is_alphabetic() || " .'-".contains(c))
        && question.len() <= 8000
        && question.to_lowercase().contains(&city.to_lowercase())
}
async fn weather_json(response: reqwest::Response) -> Result<Value, String> {
    let mut stream = response
        .error_for_status()
        .map_err(|e| e.to_string())?
        .bytes_stream();
    let mut bytes = Vec::new();
    while let Some(chunk) = stream.next().await {
        bytes.extend_from_slice(&chunk.map_err(|e| e.to_string())?);
        if bytes.len() > 1_000_000 {
            return Err("Weather response too large.".into());
        }
    }
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn agent_weather(city: String, question: String) -> Result<Value, String> {
    if !permitted_city(&city, &question) {
        return Err("Choose a city explicitly named in the current question. No saved location is sent automatically.".into());
    }
    let client = reqwest::Client::builder()
        .user_agent("DefragAI local assistant (Open-Meteo attribution)")
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let geo = weather_json(
        client
            .get("https://geocoding-api.open-meteo.com/v1/search")
            .query(&[
                ("name", city.as_str()),
                ("count", "1"),
                ("language", "en"),
                ("format", "json"),
            ])
            .send()
            .await
            .map_err(|e| e.to_string())?,
    )
    .await?;
    let place = geo["results"]
        .as_array()
        .and_then(|a| a.first())
        .ok_or("No matching city was found. Include the city and country in your question.")?;
    let lat = place["latitude"]
        .as_f64()
        .ok_or("Missing weather latitude.")?;
    let lon = place["longitude"]
        .as_f64()
        .ok_or("Missing weather longitude.")?;
    if !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) {
        return Err("Invalid weather coordinates.".into());
    }
    let url=client.get("https://api.open-meteo.com/v1/forecast").query(&[("latitude",lat.to_string()),("longitude",lon.to_string()),("timezone","auto".into()),("current","temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m".into()),("daily","temperature_2m_max,temperature_2m_min,precipitation_probability_max".into()),("forecast_days","3".into())]).build().map_err(|e|e.to_string())?.url().clone();
    let data = weather_json(
        client
            .get(url.clone())
            .send()
            .await
            .map_err(|e| e.to_string())?,
    )
    .await?;
    let retrieved = chrono::Utc::now().to_rfc3339();
    let result = json!({"location":{"city":place["name"],"region":place["admin1"],"country":place["country"]},"timezone":data["timezone"],"current":data["current"],"currentUnits":data["current_units"],"daily":data["daily"],"dailyUnits":data["daily_units"],"retrievedAt":retrieved,"description":"Current modelled weather and three-day forecast, not a station measurement. Weather codes use WMO definitions."});
    Ok(
        json!({"data":result,"source":{"kind":"web","title":format!("Weather for {}, {}",place["name"].as_str().unwrap_or(&city),place["country"].as_str().unwrap_or("")),"url":url.as_str(),"provider":"Open-Meteo","retrievedAt":retrieved,"excerpt":serde_json::to_string(&result).map_err(|e|e.to_string())?}}),
    )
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
    #[test]
    fn weather_location_must_come_from_current_question() {
        assert!(permitted_city("Tokyo", "What is the weather in Tokyo?"));
        assert!(!permitted_city("Private location", "What is the weather?"));
        assert!(!permitted_city("https://x.com", "https://x.com"));
    }
}
