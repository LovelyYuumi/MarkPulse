use crate::{
    files::Result,
    library::now,
    update_package::{self, Package, RELEASES},
    update_session,
    workspace::lock,
};
use reqwest::{redirect::Policy, Client};
use semver::Version;
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, sync::Mutex, time::Duration};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

const CURRENT: &str = env!("CARGO_PKG_VERSION");
const DAY: u64 = 86400;

#[derive(Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    automatic: bool,
    background: bool,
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
            background: true,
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
    app.manage(Shared::default());
    app.manage(update_session::Barrier::default());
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
    background: Option<bool>,
    skip: Option<String>,
) -> Result<Settings> {
    let mut settings = lock(&state);
    if automatic.is_some() || skip.is_some() || background.is_some() {
        let transfer = app.state::<Shared>();
        let mut t = lock(&transfer);
        if t.protected() {
            return Err("正在准备安装".into());
        }
        let mut next = settings.clone();
        if let Some(enabled) = automatic {
            next.automatic = enabled
        }
        if let Some(on) = background {
            next.background = on;
        }
        if let Some(version) = skip {
            if !version.is_empty() && !newer(CURRENT, &version) {
                return Err("版本号无效".into());
            }
            next.skipped = version;
        }
        save(&app, &next)?;
        if !next.skipped.is_empty() && next.skipped == t.progress.version {
            t.clear();
            t.publish(&app);
        } else if (automatic == Some(false) || background == Some(false))
            && t.progress.phase == Phase::Downloading
        {
            t.cancel();
            t.publish(&app);
        }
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
    let show = settings.announce(&version, manual);
    let shared = app.state::<Shared>();
    let mut t = lock(&shared);
    if !t.protected() && t.progress.version != version {
        t.clear();
        if show {
            t.progress.version = version.clone();
            t.progress.phase = Phase::Available;
            if settings.background && (manual || settings.automatic) {
                start(app, &mut t)?;
            }
        }
        t.publish(app);
    }
    Ok(show.then_some(version))
}

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    revision: u64,
    phase: Phase,
    version: String,
    bytes: usize,
    total: Option<u64>,
    error: Option<String>,
    on_exit: bool,
}
#[derive(Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Phase {
    #[default]
    Idle,
    Available,
    Downloading,
    Ready,
    Preparing,
    Installing,
    Failed,
}
#[derive(Default)]
pub struct Transfer {
    progress: Progress,
    package: Option<Package>,
    generation: u64,
    revision: u64,
}
impl Transfer {
    fn publish(&mut self, app: &AppHandle) {
        // IPC replies and broadcast events can be delivered out of order.
        self.revision += 1;
        self.progress.revision = self.revision;
        let _ = app.emit("update-progress", &self.progress);
    }
    fn protected(&self) -> bool {
        matches!(self.progress.phase, Phase::Preparing | Phase::Installing)
    }
    fn clear(&mut self) {
        self.generation = self.generation.wrapping_add(1);
        self.progress = Progress::default();
        self.package = None;
    }
    fn cancel(&mut self) {
        let version = self.progress.version.clone();
        self.clear();
        self.progress = Progress {
            version,
            phase: Phase::Available,
            ..Default::default()
        };
    }
    fn begin(&mut self) -> Result<(u64, String)> {
        if !matches!(self.progress.phase, Phase::Available | Phase::Failed)
            || !newer(CURRENT, &self.progress.version)
        {
            return Err("没有可下载的更新".into());
        }
        self.cancel();
        self.progress.phase = Phase::Downloading;
        Ok((self.generation, self.progress.version.clone()))
    }
    fn current(&self, generation: u64) -> bool {
        self.generation == generation && self.progress.phase == Phase::Downloading
    }
}
type Shared = Mutex<Transfer>;
pub fn installing(app: &AppHandle) -> bool {
    lock(&app.state::<Shared>()).progress.phase == Phase::Installing
}

fn start(app: &AppHandle, t: &mut Transfer) -> Result<()> {
    let (generation, version) = t.begin()?;
    t.publish(app);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let shared = app.state::<Shared>();
        let result = update_package::fetch(&app, &version, |bytes, total| {
            let mut transfer = lock(&shared);
            if !transfer.current(generation) {
                return false;
            }
            transfer.progress.bytes = bytes;
            transfer.progress.total = total;
            transfer.publish(&app);
            true
        })
        .await;
        let mut t = lock(&shared);
        if !t.current(generation) {
            return;
        }
        match result {
            Ok(package) => {
                t.progress.phase = Phase::Ready;
                t.progress.bytes = package.bytes.len();
                t.progress.total = Some(package.bytes.len() as u64);
                t.package = Some(package);
            }
            Err(e) => {
                t.progress.phase = Phase::Failed;
                t.progress.error = Some(e);
            }
        }
        t.publish(&app);
    });
    Ok(())
}

#[tauri::command]
pub fn update_action(
    window: WebviewWindow,
    state: State<Shared>,
    action: String,
) -> Result<Progress> {
    if !window.label().starts_with("main-") {
        return Err("请在文档窗口操作".into());
    }
    let app = window.app_handle();
    let mut t = lock(&state);
    if action == "status" {
        return Ok(t.progress.clone());
    }
    if t.protected() {
        return Err("正在准备安装".into());
    }
    match action.as_str() {
        "download" => start(app, &mut t)?,
        "cancel" if t.progress.phase == Phase::Downloading => t.cancel(),
        "schedule" | "unschedule" if t.progress.phase == Phase::Ready => {
            t.progress.on_exit = action == "schedule";
            t.progress.error = None;
        }
        _ => return Err("更新状态已改变".into()),
    }
    t.publish(app);
    Ok(t.progress.clone())
}

#[tauri::command]
pub async fn install_update(window: WebviewWindow, mode: String) -> Result<bool> {
    let app = window.app_handle().clone();
    if !window.label().starts_with("main-")
        || !matches!(mode.as_str(), "now" | "quit" | "closeWindow")
    {
        return Err("无效更新请求".into());
    }
    let now = mode == "now";
    {
        let shared = app.state::<Shared>();
        let mut t = lock(&shared);
        if t.protected() {
            return Ok(true);
        }
        if !now
            && (!t.progress.on_exit
                || (mode == "closeWindow"
                    && app
                        .webview_windows()
                        .keys()
                        .filter(|k| k.starts_with("main-"))
                        .count()
                        != 1))
        {
            return Ok(false);
        }
        if t.progress.phase != Phase::Ready || t.package.is_none() {
            return Err("更新包尚未就绪".into());
        }
        t.progress.phase = Phase::Preparing;
        t.progress.error = None;
        t.publish(&app);
    }
    tauri::async_runtime::spawn_blocking(move || install(app, now))
        .await
        .map_err(|_| "安装过程意外中止")?
}

fn install(app: AppHandle, restart: bool) -> Result<bool> {
    let shared = app.state::<Shared>();
    let version = lock(&shared).progress.version.clone();
    let result = update_session::prepare(&app, &version).and_then(|_| {
        let pkg = {
            let mut t = lock(&shared);
            let pkg = t.package.take().ok_or("更新包不可用")?;
            t.progress.phase = Phase::Installing;
            t.publish(&app);
            pkg
        };
        let result = pkg
            .update
            .clone()
            .restart_after_install(restart)
            .install(&pkg.bytes);
        if let Err(e) = result {
            lock(&shared).package = Some(pkg);
            return Err(format!("安装未完成，请检查应用目录权限或手动下载。{e}"));
        }
        if restart {
            app.request_restart()
        } else {
            app.exit(0)
        }
        Ok(true)
    });
    if let Err(ref e) = result {
        update_session::clear(&app);
        let mut t = lock(&shared);
        t.progress.phase = if t.package.is_some() {
            Phase::Ready
        } else {
            Phase::Failed
        };
        t.progress.error = Some(e.clone());
        t.progress.on_exit = false;
        t.publish(&app);
        update_session::unlock(&app);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn invalidates_cancelled_transfers_before_retry() {
        let mut t = Transfer::default();
        assert!(t.begin().is_err());
        t.progress.phase = Phase::Available;
        t.progress.version = "99.0.1".into();
        let (first, _) = t.begin().unwrap();
        assert!(t.current(first));
        assert!(t.begin().is_err());
        t.cancel();
        assert!(!t.current(first));
        let (next, _) = t.begin().unwrap();
        assert!(!t.current(first));
        assert!(t.current(next));
        t.progress.phase = Phase::Installing;
        assert!(t.protected());
        assert!(t.begin().is_err());
    }
    #[test]
    fn migrates_existing_update_settings() {
        let s: Settings =
            serde_json::from_str(r#"{"automatic":false,"checked":10,"skipped":"1.0.0"}"#).unwrap();
        assert!(!s.automatic && s.background);
        assert_eq!(s.skipped, "1.0.0");
        assert!(!s.due(100000));
    }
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
