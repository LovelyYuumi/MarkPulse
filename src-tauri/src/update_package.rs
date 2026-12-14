//! Only the native layer chooses a release, installer and destination.
use base64::{engine::general_purpose::STANDARD, Engine};
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};

pub const RELEASES: &str = "https://github.com/LovelyYuumi/MarkPulse/releases/";
pub const LIMIT: usize = 20_000_000;
type Result<T> = std::result::Result<T, String>;

pub fn asset(target: &str, version: &str) -> Result<String> {
    let suffix = match target {
        "darwin-aarch64" => "macos-aarch64.app.tar.gz",
        "darwin-x86_64" => "macos-x64.app.tar.gz",
        "windows-x86_64-nsis" => "windows-x64-setup.exe",
        "windows-x86_64-msi" => "windows-x64.msi",
        _ => return Err("此安装类型暂不支持自动升级，请使用手动下载。".into()),
    };
    Ok(format!("MarkPulse-v{version}-{suffix}"))
}
pub fn platform() -> Result<&'static str> {
    #[cfg(windows)]
    {
        use tauri::utils::{config::BundleType, platform::bundle_type};
        match bundle_type() {
            Some(BundleType::Msi) => return Ok("windows-x86_64-msi"),
            Some(BundleType::Nsis) => return Ok("windows-x86_64-nsis"),
            _ => {}
        }
    }
    #[cfg(target_os = "macos")]
    if std::env::current_exe()
        .ok()
        .and_then(|p| {
            p.parent()?.parent()?.parent().map(|app| {
                app.extension().is_some_and(|ext| ext == "app")
                    && p.ends_with("Contents/MacOS/markpulse")
            })
        })
        .unwrap_or(false)
    {
        return Ok(if cfg!(target_arch = "aarch64") {
            "darwin-aarch64"
        } else {
            "darwin-x86_64"
        });
    }
    Err("请在已安装的正式应用中使用自动更新。".into())
}
fn url(version: &str, name: &str) -> String {
    format!("{RELEASES}download/v{version}/{name}")
}

pub fn resolve(
    builder: tauri_plugin_updater::UpdaterBuilder,
    manifest: serde_json::Value,
    version: &str,
    target: &str,
) -> Result<Update> {
    let name = asset(target, version)?;
    let updater = builder
        .target(target)
        .build()
        .map_err(|_| "无法初始化更新器")?;
    let update = updater
        .restore_update(manifest)
        .map_err(|_| "更新清单无效或缺少当前平台")?
        .ok_or("此版本不比当前版本新")?;
    if update.version != version || update.download_url.as_str() != url(version, &name) {
        return Err("更新版本或下载地址不匹配".into());
    }
    Ok(update)
}
pub fn verify(update: &Update, data: &[u8]) -> Result<()> {
    if data.is_empty() || data.len() >= LIMIT {
        return Err("更新包大小异常".into());
    }
    update
        .verify(data)
        .map_err(|_| "签名或版本验证失败，已阻止安装。")?;
    // The version is signed by Tauri. Also bind the platform through the signed filename.
    let file = asset(&update.target, &update.version)?;
    let signature = STANDARD
        .decode(update.signature.trim())
        .map_err(|_| "无效签名")?;
    let comment = std::str::from_utf8(&signature)
        .ok()
        .and_then(|s| s.lines().nth(2))
        .and_then(|s| s.strip_prefix("trusted comment: "))
        .ok_or("缺少签名信息")?;
    if !comment
        .split('\t')
        .any(|s| s.strip_prefix("file:") == Some(&file))
    {
        return Err("更新包签名不属于当前安装类型".into());
    }
    Ok(())
}

async fn get(
    client: &reqwest::Client,
    url: &str,
    limit: usize,
    mut progress: impl FnMut(usize, Option<u64>) -> bool,
) -> Result<Vec<u8>> {
    let mut response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "连接 GitHub 失败，请检查网络后重试。")?
        .error_for_status()
        .map_err(|_| "尚未取得更新文件，请稍后重试。")?;
    let total = response.content_length();
    if total.is_some_and(|n| n >= limit as u64) {
        return Err("更新文件过大".into());
    }
    let mut bytes = Vec::with_capacity(total.unwrap_or_default() as usize);
    let mut last = Instant::now();
    while let Some(chunk) = response.chunk().await.map_err(|_| "下载中断，请重试。")? {
        if bytes.len() + chunk.len() >= limit {
            return Err("更新文件过大".into());
        }
        bytes.extend_from_slice(&chunk);
        if last.elapsed() >= Duration::from_millis(100) || total == Some(bytes.len() as u64) {
            if !progress(bytes.len(), total) {
                return Err("下载已取消".into());
            }
            last = Instant::now();
        }
    }
    if bytes.is_empty() || total.is_some_and(|n| n != bytes.len() as u64) {
        return Err("下载不完整，请重试。".into());
    }
    Ok(bytes)
}

pub struct Package {
    pub update: Update,
    pub bytes: Vec<u8>,
}
pub async fn fetch(
    app: &AppHandle,
    version: &str,
    progress: impl FnMut(usize, Option<u64>) -> bool,
) -> Result<Package> {
    fetch_for(app, version, platform()?, progress).await
}
pub async fn fetch_for(
    app: &AppHandle,
    version: &str,
    target: &str,
    mut progress: impl FnMut(usize, Option<u64>) -> bool,
) -> Result<Package> {
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(12))
        .read_timeout(Duration::from_secs(30))
        .timeout(Duration::from_secs(240))
        .user_agent("MarkPulse")
        .build()
        .map_err(|_| "无法初始化安全连接")?;
    let meta = get(&client, &url(version, "latest.json"), 96 * 1024, |_, _| {
        true
    })
    .await?;
    if !progress(0, None) {
        return Err("下载已取消".into());
    }
    let update = resolve(
        app.updater_builder(),
        serde_json::from_slice(&meta).map_err(|_| "更新清单解析失败")?,
        version,
        target,
    )?;
    let bytes = get(&client, update.download_url.as_str(), LIMIT, progress).await?;
    tauri::async_runtime::spawn_blocking(move || {
        verify(&update, &bytes)?;
        Ok(Package { update, bytes })
    })
    .await
    .map_err(|_| "更新包验证被中断")?
}
