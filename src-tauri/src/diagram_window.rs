use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::{collections::HashMap, sync::Mutex};
use tauri::{Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

static NEXT: AtomicU64 = AtomicU64::new(1);
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize, Deserialize)]
pub struct Snapshot {
    source: String,
    title: String,
    theme: String,
    style: String,
}
pub type Pending = Mutex<HashMap<String, Snapshot>>;
#[tauri::command]
pub async fn open_diagram(
    window: WebviewWindow,
    state: State<'_, Pending>,
    snapshot: Snapshot,
) -> Result<()> {
    if !window.label().starts_with("main-")
        || snapshot.source.len() > 160000
        || snapshot.title.len() > 2048
    {
        return Err("图表不可用".into());
    }
    let label = format!("diagram-{}", NEXT.fetch_add(1, Ordering::Relaxed));
    let builder = WebviewWindowBuilder::new(
        window.app_handle(),
        &label,
        WebviewUrl::App("index.html".into()),
    )
    .title("MarkPulse · 图表快照")
    .inner_size(960., 680.)
    .min_inner_size(460., 340.)
    .on_navigation(|url| {
        matches!(
            (url.scheme(), url.host_str()),
            ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
        ) || (cfg!(debug_assertions)
            && url.origin().ascii_serialization() == "http://localhost:1420")
    });
    state
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(label.clone(), snapshot);
    if let Err(e) = builder.build() {
        state
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&label);
        return Err(e.to_string());
    }
    Ok(())
}
#[tauri::command]
pub fn take_diagram(window: WebviewWindow, state: State<Pending>) -> Result<Snapshot> {
    state
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(window.label())
        .ok_or("图表已关闭".into())
}
