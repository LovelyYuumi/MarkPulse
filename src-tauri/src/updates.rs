//! Check only the canonical redirect for GitHub's latest stable release.
//! Never fetch or execute an installer in the background.
use crate::{files::Result, library::now, workspace::lock};
use reqwest::{redirect::Policy, Client};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, sync::Mutex, time::Duration};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

const CURRENT: &str = env!("CARGO_PKG_VERSION");
const RELEASES: &str = "https://github.com/LovelyYuumi/MarkPulse/releases/";
const DAY: u64 = 86400;

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    automatic: bool,
    checked: u64,
    skipped: String,
    #[serde(skip)]
    busy: bool,
    #[serde(skip)]
    attempted: u64,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            automatic: true,
            checked: 0,
            skipped: String::new(),
            busy: false,
            attempted: 0,
        }
    }
}
impl Settings {
    fn due(&self, time: u64) -> bool {
        let elapsed = |then: u64, period: u64| then == 0 || then > time || time - then >= period;
        self.automatic && !self.busy && elapsed(self.checked, DAY) && elapsed(self.attempted, 3600)
    }
    fn announce(&self, latest: &str, manual: bool) -> bool {
        (manual || self.automatic && self.skipped != latest) && newer(CURRENT, latest)
    }
}
type Updates = Mutex<Settings>;
fn config(app: &AppHandle) -> Result<std::path::PathBuf> {
    app.path()
        .app_config_dir()
        .map(|p| p.join("updates.json"))
        .map_err(|e| e.to_string())
}
pub fn init(app: &AppHandle) {
    let settings: Settings = config(app)
        .ok()
        .and_then(|p| fs::read(p).ok())
        .and_then(|s| serde_json::from_slice(&s).ok())
        .unwrap_or_default();
    app.manage(Mutex::new(settings));
}
fn save(app: &AppHandle, s: &Settings) -> Result<()> {
    let path = config(app)?;
    let parent = path.parent().ok_or("无效配置路径")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    tmp.write_all(&serde_json::to_vec(s).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.to_string())?;
    let _ = app.emit("update-settings", s);
    Ok(())
}
#[tauri::command]
pub fn update_settings(
    app: AppHandle,
    state: State<Updates>,
    automatic: Option<bool>,
    skip: Option<String>,
) -> Result<Settings> {
    let mut settings = lock(&state);
    if automatic.is_some() || skip.is_some() {
        let mut next = settings.clone();
        if let Some(enabled) = automatic {
            next.automatic = enabled
        }
        if let Some(version) = skip {
            if !version.is_empty() && !newer(CURRENT, &version) {
                return Err("版本号无效".into());
            }
            next.skipped = version;
        }
        save(&app, &next)?;
        *settings = next;
    }
    Ok(settings.clone())
}
fn stable(raw: &str) -> Option<Version> {
    let version = Version::parse(raw).ok()?;
    (version.pre.is_empty() && version.build.is_empty()).then_some(version)
}
fn newer(current: &str, latest: &str) -> bool {
    matches!((Version::parse(current),stable(latest)),(Ok(a),Some(b)) if b>a)
}
fn parse_location(url: &str) -> Option<String> {
    let tail = url.strip_prefix(RELEASES)?.strip_prefix("tag/v")?;
    stable(tail).map(|v| v.to_string())
}
async fn latest() -> Result<String> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = Client::builder()
        .https_only(true)
        .timeout(Duration::from_secs(12))
        .redirect(Policy::none())
        .user_agent("MarkPulse")
        .build()
        .map_err(|_| "无法初始化安全连接")?;
    let response = client
        .get(format!("{RELEASES}latest"))
        .send()
        .await
        .map_err(|_| "无法连接 GitHub，请检查网络后重试")?;
    if !response.status().is_redirection() {
        return Err("GitHub 暂时无法提供版本信息，请稍后重试".into());
    }
    response
        .headers()
        .get(reqwest::header::LOCATION)
        .and_then(|h| h.to_str().ok())
        .and_then(parse_location)
        .ok_or_else(|| "无法识别最新正式版本".into())
}
#[tauri::command]
pub async fn check_updates(
    window: WebviewWindow,
    state: State<'_, Updates>,
    manual: bool,
) -> Result<Option<String>> {
    let app = window.app_handle();
    if !manual && crate::last(app).as_deref() != Some(window.label()) {
        return Ok(None);
    }
    {
        let mut settings = lock(&state);
        if !manual && !settings.due(now()) {
            return Ok(None);
        }
        if settings.busy {
            return Err("正在检查更新，请稍后再试".into());
        }
        settings.busy = true;
        settings.attempted = now();
    }
    let result = latest().await;
    let mut settings = lock(&state);
    settings.busy = false;
    let version = result?;
    settings.checked = now();
    save(app, &settings)?;
    Ok(settings.announce(&version, manual).then_some(version))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_only_stable_official_releases() {
        assert_eq!(
            parse_location(&format!("{RELEASES}tag/v0.10.2")).as_deref(),
            Some("0.10.2")
        );
        assert!(newer("0.9.12", "0.10.0"));
        for v in ["0.1.2", "0.1.3", "1.0.0-beta", "1.0.0+test", "0.1.4/other"] {
            assert!(!newer("0.1.3", v));
        }
        assert!(parse_location("https://example.org/tag/v1.0.0").is_none());
    }
    #[test]
    fn throttles_and_allows_manual_override() {
        let mut s = Settings {
            checked: 100,
            skipped: "99.0.0".into(),
            ..Default::default()
        };
        assert!(!s.due(DAY));
        assert!(s.due(DAY + 100));
        assert!(!s.announce("99.0.0", false));
        assert!(s.announce("99.0.0", true));
        assert!(s.announce("99.0.1", false));
        s.automatic = false;
        assert!(!s.due(DAY * 3));
        assert!(!s.announce("99.0.1", false));
        assert!(s.announce("99.0.1", true));
    }
    #[test]
    #[ignore = "live GitHub HTTPS check"]
    fn live_stable_endpoint() {
        let result = tauri::async_runtime::block_on(latest()).unwrap();
        println!("stable {result}");
    }
}
