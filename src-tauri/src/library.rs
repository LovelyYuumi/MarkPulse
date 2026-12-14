//! Recent paths and view coordinates only. Never persist editor buffers or searches.
use crate::{
    files::Result,
    workspace::{focus, lock, send, Workspace},
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Position {
    top: f64,
    line: f64,
    page: u32,
    offset: f64,
    zoom: f64,
    sidebar: bool,
    rotation: u16,
    layout: u8,
    bookmarks: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Visit {
    pub path: PathBuf,
    pub position: Option<Position>,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Recent {
    enabled: bool,
    items: Vec<Visit>,
}
impl Default for Recent {
    fn default() -> Self {
        Self {
            enabled: true,
            items: vec![],
        }
    }
}
impl Recent {
    fn touch(&mut self, path: PathBuf) -> Option<Position> {
        if !self.enabled {
            return None;
        }
        let old = self
            .items
            .iter()
            .position(|i| i.path == path)
            .and_then(|idx| self.items.remove(idx).position);
        self.items.insert(
            0,
            Visit {
                path,
                position: old.clone(),
            },
        );
        self.items.truncate(5);
        old
    }
    fn set_enabled(&mut self, enabled: bool) {
        self.enabled = enabled;
        if !enabled {
            self.items.clear()
        }
    }
}
type History = Mutex<Recent>;
fn config(app: &AppHandle) -> Result<PathBuf> {
    app.path()
        .app_config_dir()
        .map(|p| p.join("recent.json"))
        .map_err(|e| e.to_string())
}
pub fn init(app: &AppHandle) {
    let mut recent: Recent = config(app)
        .ok()
        .and_then(|p| fs::read(p).ok())
        .and_then(|s| serde_json::from_slice(&s).ok())
        .unwrap_or_default();
    recent.items.truncate(5);
    recent.set_enabled(recent.enabled);
    app.manage(Mutex::new(recent));
}
fn persist(app: &AppHandle, next: &Recent) -> Result<()> {
    let path = config(app)?;
    let parent = path.parent().ok_or("无效配置路径")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut file = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    file.write_all(&serde_json::to_vec(next).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    file.persist(path).map_err(|e| e.to_string())?;
    Ok(())
}
fn notify(app: &AppHandle, recent: &Recent) {
    if persist(app, recent).is_err() {
        let _ = app.emit("history-error", ());
    }
    let _ = app.emit("recent-changed", recent);
}
pub fn opened(app: &AppHandle, path: PathBuf) -> Option<Position> {
    let state = app.state::<History>();
    let mut history = lock(&state);
    if !history.enabled {
        return None;
    }
    let pos = history.touch(path);
    notify(app, &history);
    pos
}
pub fn renamed(app: &AppHandle, from: &Path, to: &Path) {
    let state = app.state::<History>();
    let mut history = lock(&state);
    if !history.enabled {
        return;
    }
    history.items.retain(|i| i.path != to);
    if let Some(v) = history.items.iter_mut().find(|i| i.path == from) {
        v.path = to.to_owned();
    }
    history.touch(to.to_owned());
    notify(app, &history);
}
pub fn remember(app: &AppHandle, path: &Path, position: Option<Position>) {
    let state = app.state::<History>();
    let mut history = lock(&state);
    if let Some(item) = history.items.iter_mut().find(|i| i.path == path) {
        item.position = position;
        notify(app, &history);
    }
}
#[tauri::command]
pub fn recents(state: State<History>) -> Recent {
    lock(&state).clone()
}
#[tauri::command]
pub fn change_recents(
    app: AppHandle,
    state: State<History>,
    enabled: Option<bool>,
    remove: Option<PathBuf>,
    clear: Option<bool>,
) -> Result<()> {
    let mut data = lock(&state);
    let mut next = data.clone();
    if let Some(enabled) = enabled {
        next.set_enabled(enabled);
    }
    if let Some(path) = remove {
        next.items.retain(|i| i.path != path);
    }
    if clear == Some(true) {
        next.items.clear()
    }
    persist(&app, &next)?;
    *data = next;
    let _ = app.emit("recent-changed", &*data);
    Ok(())
}
#[tauri::command]
pub fn open_recent(window: WebviewWindow, state: State<History>, path: PathBuf) -> Result<()> {
    if !lock(&state).items.iter().any(|v| v.path == path) {
        return Err("该记录已清除".into());
    }
    if dunce::canonicalize(&path).ok().as_ref() != Some(&path) {
        return Err("文件已移动、删除或重定向，请重新选择文件。".into());
    }
    crate::route(window.app_handle(), Some(window.label().into()), vec![path]);
    Ok(())
}
#[tauri::command]
pub fn remember_view(
    window: WebviewWindow,
    state: State<Workspace>,
    key: u64,
    position: Position,
) -> Result<()> {
    if let Some(path) = lock(&state.books).path(window.label(), key)? {
        remember(window.app_handle(), &path, Some(position));
    }
    Ok(())
}
#[tauri::command]
pub fn documents(state: State<Workspace>) -> Vec<Value> {
    lock(&state.books)
        .watch_targets()
        .into_iter()
        .map(|(_, id, path)| json!({"id":id,"path":path}))
        .collect()
}
#[tauri::command]
pub fn focus_document(app: AppHandle, state: State<Workspace>, key: u64) -> Result<()> {
    let label = lock(&state.books)
        .watch_targets()
        .into_iter()
        .find(|(_, id, _)| *id == key)
        .ok_or("文档已关闭")?
        .0;
    send(&app, &label, json!({"type":"focus","id":key}));
    focus(&app, &label);
    Ok(())
}
fn supported(p: &Path) -> bool {
    matches!(
        p.extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("")
            .to_ascii_lowercase()
            .as_str(),
        "md" | "markdown" | "mdown" | "mkd" | "pdf"
    )
}
fn resolve(document: &Path, relative: &str) -> Result<(PathBuf, bool)> {
    let parent = document.parent().ok_or("文档路径无效")?;
    let rel = Path::new(relative);
    if relative.contains([':', '\\', '\0']) || rel.is_absolute() || !supported(rel) {
        return Err("仅可打开相对路径的 Markdown 和 PDF 链接。".into());
    }
    let real = dunce::canonicalize(parent.join(rel))
        .map_err(|_| format!("找不到链接文件 · {relative}"))?;
    if !real.is_file() || !supported(&real) {
        return Err("链接没有指向支持的文档。".into());
    }
    let outside = !real.starts_with(parent);
    Ok((real, outside))
}
#[tauri::command]
pub async fn open_link(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    relative: String,
    anchor: String,
) -> Result<()> {
    let path = lock(&state.books)
        .editable_path(window.label(), key)?
        .ok_or("请先保存文档。")?;
    let (target, outside) = resolve(&path, &relative)?;
    if outside
        && !window
            .dialog()
            .message(format!(
                "链接指向当前文件夹之外，是否打开？\n{}",
                target.display()
            ))
            .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel)
            .blocking_show()
    {
        return Ok(());
    }
    crate::route_with(
        window.app_handle(),
        Some(window.label().into()),
        vec![target],
        None,
        Some((key, anchor)),
    );
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn recent_paths_are_bounded_private_and_unique() {
        let mut data = Recent::default();
        for i in 0..8 {
            data.touch(format!("{i}.md").into());
        }
        data.items[2].position = Some(Position {
            page: 4,
            ..Default::default()
        });
        assert_eq!(data.touch("5.md".into()).unwrap().page, 4);
        assert_eq!(data.items.len(), 5);
        data.set_enabled(false);
        data.touch("secret.pdf".into());
        assert!(data.items.is_empty());
    }
    #[test]
    fn relative_links_require_documents_and_check_real_destination() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir(base.join("sub")).unwrap();
        let doc = base.join("sub/a.md");
        fs::write(&doc, "").unwrap();
        fs::write(base.join("路线 1.pdf"), "").unwrap();
        assert!(!resolve(&doc, "a.md").unwrap().1);
        assert!(resolve(&doc, "../路线 1.pdf").unwrap().1);
        for bad in [
            "file:///a.md",
            "C:/a.md",
            "//host/a.md",
            "x.sh",
            "missing.mkd",
            "x.exe",
        ] {
            assert!(resolve(&doc, bad).is_err());
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(base.join("路线 1.pdf"), base.join("sub/alias.pdf"))
                .unwrap();
            assert!(resolve(&doc, "alias.pdf").unwrap().1);
        }
    }
}
