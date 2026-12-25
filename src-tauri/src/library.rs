//! Persist paths and view coordinates, never document contents or search terms.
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
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Position {
    top: f64,
    line: f64,
    page: u32,
    pages: u32,
    percent: Option<u8>,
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
    #[serde(default)]
    pub accessed: u64,
    #[serde(default)]
    pub pinned: bool,
}
impl Visit {
    pub fn new(path: PathBuf, position: Option<Position>) -> Self {
        Self {
            path,
            position,
            accessed: now(),
            pinned: false,
        }
    }
}
#[derive(Serialize, Deserialize, Clone)]
#[serde(default)]
pub struct Recent {
    enabled: bool,
    items: Vec<Visit>,
    days: u64,
    system: bool,
}
impl Default for Recent {
    fn default() -> Self {
        Self {
            enabled: true,
            items: vec![],
            days: 0,
            system: false,
        }
    }
}
impl Recent {
    fn prune(&mut self, time: u64) -> bool {
        let before = self.items.len();
        let mut count = 0;
        self.items.retain(|item| {
            if item.pinned {
                return true;
            }
            if self.days > 0
                && time.saturating_sub(item.accessed) >= self.days.saturating_mul(86400)
            {
                return false;
            }
            count += 1;
            count <= 100
        });
        self.items.len() != before
    }
    fn touch(&mut self, path: PathBuf, create: bool) -> Option<Position> {
        let index = self.items.iter().position(|i| i.path == path);
        if !self.enabled {
            return index.and_then(|i| self.items[i].position.clone());
        }
        let mut item = match index {
            Some(i) => self.items.remove(i),
            None if create => Visit::new(path, None),
            None => return None,
        };
        item.accessed = now();
        let pos = item.position.clone();
        self.items.insert(0, item);
        self.prune(now());
        pos
    }
    fn relocate(&mut self, from: &Path, to: PathBuf) -> Result<()> {
        if from == to {
            return Ok(());
        }
        let i = self
            .items
            .iter()
            .position(|v| v.path == from)
            .ok_or("该记录已清除")?;
        let mut item = self.items.remove(i);
        if let Some(existing) = self.items.iter().position(|v| v.path == to) {
            item.pinned |= self.items.remove(existing).pinned;
        }
        item.path = to;
        if self.enabled {
            item.accessed = now();
            self.items.insert(0, item)
        } else {
            self.items.insert(i.min(self.items.len()), item)
        }
        Ok(())
    }
    fn change(&mut self, change: Change) -> Result<()> {
        match change {
            Change::Enabled { value } => self.enabled = value,
            Change::System { value } => self.system = value,
            Change::Retention { days } if matches!(days, 0 | 7 | 30 | 90) => self.days = days,
            Change::Retention { .. } => return Err("不支持此清理周期".into()),
            Change::Pin { path, value } => {
                self.items
                    .iter_mut()
                    .find(|v| v.path == path)
                    .ok_or("该记录已清除")?
                    .pinned = value;
            }
            Change::Remove { path } => self.items.retain(|v| v.path != path),
            Change::Clear { include_pinned } => self.items.retain(|v| v.pinned && !include_pinned),
        }
        self.prune(now());
        Ok(())
    }
    fn system_paths(&self) -> Vec<PathBuf> {
        if !self.system || !self.enabled {
            return vec![];
        }
        self.items
            .iter()
            .filter(|v| v.pinned)
            .chain(self.items.iter().filter(|v| !v.pinned))
            .take(6)
            .map(|v| v.path.clone())
            .collect()
    }
}
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "camelCase")]
pub enum Change {
    Enabled { value: bool },
    System { value: bool },
    Retention { days: u64 },
    Pin { path: PathBuf, value: bool },
    Remove { path: PathBuf },
    Clear { include_pinned: bool },
}
type History = Mutex<Recent>;
pub fn history_enabled(app: &AppHandle) -> bool {
    lock(&app.state::<History>()).enabled
}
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
    if recent.prune(now()) {
        let _ = persist(app, &recent);
    }
    if recent.system {
        crate::system_recent::publish(app, recent.system_paths())
    }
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
fn notify(app: &AppHandle, recent: &Recent, sync: bool) {
    if persist(app, recent).is_err() {
        let _ = app.emit("history-error", ());
    }
    if sync && recent.system {
        crate::system_recent::publish(app, recent.system_paths())
    }
    let _ = app.emit("recent-changed", recent);
}
pub fn opened(app: &AppHandle, path: PathBuf) -> Option<Position> {
    let state = app.state::<History>();
    let mut history = lock(&state);
    let pos = history.touch(path, true);
    if history.enabled {
        notify(app, &history, true);
    }
    pos
}
pub fn renamed(app: &AppHandle, from: &Path, to: &Path) {
    let state = app.state::<History>();
    let mut history = lock(&state);
    if history.relocate(from, to.to_owned()).is_err() {
        if !history.enabled {
            return;
        }
        history.touch(to.to_owned(), true);
    }
    notify(app, &history, true);
}
pub fn remember(app: &AppHandle, path: &Path, position: Option<Position>) {
    let state = app.state::<History>();
    let mut history = lock(&state);
    if !history.enabled {
        return;
    }
    if let Some(item) = history.items.iter_mut().find(|i| i.path == path) {
        item.position = position;
        notify(app, &history, false)
    }
}
#[tauri::command]
pub fn recents(app: AppHandle, state: State<History>) -> Recent {
    let mut data = lock(&state);
    if data.prune(now()) {
        notify(&app, &data, true)
    }
    data.clone()
}
#[tauri::command]
pub fn change_recents(app: AppHandle, state: State<History>, change: Change) -> Result<()> {
    let mut data = lock(&state);
    let mut next = data.clone();
    next.change(change)?;
    persist(&app, &next)?;
    if data.system || next.system {
        crate::system_recent::publish(&app, next.system_paths())
    }
    *data = next;
    let _ = app.emit("recent-changed", &*data);
    Ok(())
}
fn available(path: &Path) -> bool {
    path.is_file() && dunce::canonicalize(path).ok().as_deref() == Some(path)
}
#[tauri::command]
pub async fn missing_recents(
    state: State<'_, History>,
    paths: Vec<PathBuf>,
) -> Result<Vec<PathBuf>> {
    let listed = {
        let data = lock(&state);
        paths
            .into_iter()
            .filter(|p| data.items.iter().any(|v| v.path == *p))
            .collect::<Vec<_>>()
    };
    tauri::async_runtime::spawn_blocking(move || {
        listed.into_iter().filter(|p| !available(p)).collect()
    })
    .await
    .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn open_recent(
    window: WebviewWindow,
    state: State<'_, History>,
    path: PathBuf,
    locate: bool,
) -> Result<bool> {
    if !lock(&state).items.iter().any(|v| v.path == path) {
        return Err("该记录已清除".into());
    }
    let dest = if locate {
        let Some(dest) = window
            .dialog()
            .file()
            .set_parent(&window)
            .blocking_pick_file()
        else {
            return Ok(false);
        };
        let dest = dest.into_path().map_err(|e| e.to_string())?;
        if crate::pdf_input::is_pdf(&path) != crate::pdf_input::is_pdf(&dest) {
            return Err("请重新选择相同类型的文档。".into());
        }
        if crate::pdf_input::is_pdf(&dest) {
            crate::pdf_input::validate(&dest)?
        } else {
            if dest.metadata().is_ok_and(|m| m.len() > 16 * 1024 * 1024)
                && !window
                    .dialog()
                    .message("该文件超过 16 MiB，继续检查并打开？")
                    .buttons(tauri_plugin_dialog::MessageDialogButtons::OkCancel)
                    .blocking_show()
            {
                return Ok(false);
            }
            crate::files::FileInfo::read(dest)?.path
        }
    } else {
        if !available(&path) {
            return Err("文件已移动、删除或重定向，请重新定位。".into());
        }
        path.clone()
    };
    if dest != path {
        let mut data = lock(&state);
        let mut next = data.clone();
        next.relocate(&path, dest.clone())?;
        persist(window.app_handle(), &next)?;
        *data = next;
        if data.system {
            crate::system_recent::publish(window.app_handle(), data.system_paths())
        }
        let _ = window.app_handle().emit("recent-changed", &*data);
    }
    crate::route(window.app_handle(), Some(window.label().into()), vec![dest]);
    Ok(true)
}
#[tauri::command]
pub fn visit_tab(window: WebviewWindow, state: State<Workspace>, key: u64) -> Result<()> {
    let path = lock(&state.books).path(window.label(), key)?;
    if let Some(path) = path {
        let recent = window.state::<History>();
        let mut data = lock(&recent);
        if data.enabled && data.items.iter().any(|v| v.path == path) {
            data.touch(path, false);
            notify(window.app_handle(), &data, true)
        }
    }
    Ok(())
}
#[tauri::command]
pub fn remember_view(
    window: WebviewWindow,
    state: State<Workspace>,
    key: u64,
    position: Position,
) -> Result<()> {
    let path = lock(&state.books).path(window.label(), key)?;
    if let Some(path) = path {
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
        "md" | "markdown"
            | "mdown"
            | "mkd"
            | "pdf"
            | "txt"
            | "log"
            | "json"
            | "jsonc"
            | "yaml"
            | "yml"
            | "toml"
            | "csv"
            | "tsv"
            | "xml"
            | "ini"
            | "cfg"
            | "conf"
            | "js"
            | "jsx"
            | "mjs"
            | "cjs"
            | "ts"
            | "tsx"
            | "py"
            | "rs"
            | "go"
            | "sql"
            | "css"
            | "html"
            | "htm"
            | "diff"
            | "patch"
    )
}
fn resolve(document: &Path, relative: &str) -> Result<(PathBuf, bool)> {
    let parent = document.parent().ok_or("文档路径无效")?;
    let rel = Path::new(relative);
    if relative.contains([':', '\\', '\0']) || rel.is_absolute() || !supported(rel) {
        return Err("仅可打开相对路径的文档或受支持的纯文本链接。".into());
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
    let in_workspace = lock(&state.folders)
        .get(window.label())
        .is_some_and(|root| target.starts_with(root));
    if outside
        && !in_workspace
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
        data.touch("pinned.md".into(), true);
        data.items[0].pinned = true;
        for i in 0..110 {
            data.touch(format!("{i}.md").into(), true);
        }
        assert_eq!(data.items.len(), 101);
        assert!(data.items.last().unwrap().pinned);
        data.items[2].position = Some(Position {
            page: 4,
            ..Default::default()
        });
        assert_eq!(data.touch("107.md".into(), true).unwrap().page, 4);
        data.enabled = false;
        data.touch("secret.pdf".into(), true);
        assert_eq!(data.items[0].path, Path::new("107.md"));
        assert_eq!(data.items.len(), 101);
    }
    #[test]
    fn migration_retention_and_explicit_removal() {
        let mut data:Recent=serde_json::from_str(r#"{"enabled":true,"items":[{"path":"a.md","position":{"line":45}},{"path":"b.pdf","position":null}]}"#).unwrap();
        assert_eq!(data.items[0].position.as_ref().unwrap().line, 45.);
        assert!(data.system_paths().is_empty());
        data.change(Change::Pin {
            path: "a.md".into(),
            value: true,
        })
        .unwrap();
        data.change(Change::Retention { days: 7 }).unwrap();
        assert_eq!(data.items.len(), 1);
        data.relocate(Path::new("a.md"), "new.md".into()).unwrap();
        data.change(Change::Clear {
            include_pinned: false,
        })
        .unwrap();
        assert_eq!(data.items[0].path, Path::new("new.md"));
        data.change(Change::Clear {
            include_pinned: true,
        })
        .unwrap();
        assert!(data.items.is_empty());
    }
    #[test]
    fn scoped_system_list_and_pause() {
        let mut data = Recent::default();
        for i in 0..8 {
            data.touch(format!("{i}.pdf").into(), true);
        }
        data.system = true;
        data.items[7].pinned = true;
        assert_eq!(data.system_paths().len(), 6);
        assert_eq!(data.system_paths()[0], Path::new("0.pdf"));
        data.enabled = false;
        assert!(data.system_paths().is_empty());
    }
    #[test]
    fn relative_links_require_documents_and_check_real_destination() {
        let dir = tempfile::tempdir().unwrap();
        let base = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir(base.join("sub")).unwrap();
        let doc = base.join("sub/a.md");
        fs::write(&doc, "").unwrap();
        fs::write(base.join("路线 1.pdf"), "").unwrap();
        fs::write(base.join("sub/config.json"), "{}").unwrap();
        fs::write(base.join("sub/data.csv"), "a,b").unwrap();
        fs::write(base.join("sub/lib.rs"), "fn main() {}").unwrap();
        assert!(!resolve(&doc, "a.md").unwrap().1);
        assert!(!resolve(&doc, "config.json").unwrap().1);
        assert!(!resolve(&doc, "data.csv").unwrap().1);
        assert!(!resolve(&doc, "lib.rs").unwrap().1);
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
