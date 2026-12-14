//! Before handing off to an installer, freeze and collect every document window.
//! Only store paths already owned by that window. Never serialize the editor buffers.
use crate::{
    files::Result,
    library::{self, Position},
    workspace::{focus, id, lock, send, Workspace},
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Write,
    path::PathBuf,
    sync::{mpsc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

#[derive(Serialize, Deserialize, Default)]
pub struct View {
    id: u64,
    position: Position,
    active: bool,
    pinned: bool,
    editing: bool,
    split: bool,
}
#[derive(Serialize, Deserialize)]
struct SavedTab {
    path: PathBuf,
    view: View,
}
#[derive(Serialize, Deserialize)]
struct Session {
    version: String,
    windows: Vec<Vec<SavedTab>>,
}

type Response = (String, Option<Vec<View>>);
#[derive(Default)]
pub struct Barrier(Mutex<Option<(u64, mpsc::Sender<Response>)>>);

#[tauri::command]
pub fn update_response(
    window: WebviewWindow,
    barrier: State<Barrier>,
    token: u64,
    views: Option<Vec<View>>,
) -> Result<()> {
    let guard = lock(&barrier.0);
    let (_, tx) = guard
        .as_ref()
        .filter(|(id, _)| *id == token)
        .ok_or("更新已取消")?;
    tx.send((window.label().to_owned(), views))
        .map_err(|_| "更新请求已结束".into())
}

fn path(app: &AppHandle) -> Result<PathBuf> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("update-session.json"))
}
fn windows(app: &AppHandle) -> HashSet<String> {
    app.webview_windows()
        .into_keys()
        .filter(|s| s.starts_with("main-"))
        .collect()
}
pub fn unlock(app: &AppHandle) {
    if let Some((token, _)) = lock(&app.state::<Barrier>().0).take() {
        let _ = app.emit("update-unlock", token);
    }
}
pub fn clear(app: &AppHandle) {
    if let Ok(p) = path(app) {
        let _ = fs::remove_file(p);
    }
}

pub fn prepare(app: &AppHandle, version: &str) -> Result<()> {
    let names = windows(app);
    if names.is_empty() {
        return Err("窗口已关闭".into());
    }
    let token = id();
    let (tx, rx) = mpsc::channel();
    *lock(&app.state::<Barrier>().0) = Some((token, tx));
    app.emit("update-prepare", token)
        .map_err(|_| "无法确认文档状态")?;
    let mut responses = HashMap::new();
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while responses.len() < names.len() {
        let (name, views) = rx
            .recv_timeout(deadline.saturating_duration_since(std::time::Instant::now()))
            .map_err(|_| "部分窗口未响应，已暂停更新。请打开所有窗口后重试。")?;
        if !names.contains(&name) || responses.contains_key(&name) {
            return Err("窗口状态已变化，请重试。".into());
        }
        let Some(views) = views else {
            focus(app, &name);
            return Err("更新已暂停，请处理未保存的文档或等待文件操作完成。".into());
        };
        responses.insert(name, views);
    }
    if names != windows(app) {
        return Err("窗口状态已变化，请重试。".into());
    }
    let state = app.state::<Workspace>();
    let mut order = lock(&state.recent).clone();
    order.retain(|n| names.contains(n));
    if order.len() != names.len() {
        return Err("窗口尚未就绪".into());
    }
    let mut session = Session {
        version: version.to_owned(),
        windows: vec![],
    };
    {
        let books = lock(&state.books);
        for owner in order {
            let views = responses.remove(&owner).ok_or("缺少窗口响应")?;
            if !books.matches_window(&owner, views.iter().map(|v| v.id)) {
                return Err("标签页已变化，请重试。".into());
            }
            let mut tabs = vec![];
            for view in views {
                if let Some(path) = books.path(&owner, view.id)? {
                    tabs.push(SavedTab { path, view })
                }
            }
            if !tabs.is_empty() {
                session.windows.push(tabs)
            }
        }
    }
    if !library::history_enabled(app) {
        session.windows.clear()
    }
    let dest = path(app)?;
    let parent = dest.parent().ok_or("配置目录无效")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let mut f = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
    f.write_all(&serde_json::to_vec(&session).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    f.as_file().sync_all().map_err(|e| e.to_string())?;
    f.persist(dest).map_err(|e| e.to_string())?;
    Ok(())
}
pub fn restore(app: &AppHandle, first: &str, args: &mut Vec<PathBuf>) {
    let Ok(p) = path(app) else { return };
    if !p.is_file() {
        return;
    }
    let data = fs::read(&p)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Session>(&bytes).ok());
    clear(app);
    let Some(session) = data else { return };
    if session.version != env!("CARGO_PKG_VERSION") {
        send(
            app,
            first,
            json!({"type":"error","message":"上次更新未完成。可在「版本更新」重试。"}),
        );
    }
    if !library::history_enabled(app) || session.windows.is_empty() {
        return;
    }
    let mut work = vec![];
    for (i, tabs) in session.windows.into_iter().enumerate() {
        let name = if i == 0 {
            first.to_owned()
        } else {
            crate::label()
        };
        let owner = if i == 0 || crate::create(app, &name).is_ok() {
            name
        } else {
            first.to_owned()
        };
        args.retain(|a| !tabs.iter().any(|t| t.path == *a));
        work.push((owner, tabs));
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Workspace>();
        for (name, tabs) in work {
            let mut active = None;
            for tab in tabs {
                if app.get_webview_window(&name).is_none() {
                    break;
                }
                let file = &tab.path;
                if !file.is_absolute()
                    || !file.is_file()
                    || (!crate::pdf_input::is_pdf(file)
                        && file.metadata().is_ok_and(|m| m.len() > 16 * 1024 * 1024))
                {
                    send(
                        &app,
                        &name,
                        json!({"type":"error","message":format!("请手动重新打开 {}",file.display())}),
                    );
                    continue;
                }
                let result = lock(&state.books).open(&name, file);
                match result {
                    Ok((owner, mut msg)) => {
                        if msg["type"] == "open" {
                            msg["position"] = json!(tab.view.position);
                            msg["file"]["editing"] = json!(tab.view.editing);
                            msg["file"]["split"] = json!(tab.view.split);
                            msg["file"]["pinned"] = json!(tab.view.pinned);
                        }
                        if tab.view.active {
                            active = Some(msg["id"].clone());
                        }
                        send(&app, &owner, msg);
                    }
                    Err(reason) => send(&app, &name, json!({"type":"error","message":reason})),
                }
            }
            if let Some(key) = active {
                send(&app, &name, json!({"type":"focus","id":key}));
            }
        }
        crate::monitor::refresh(&app);
        crate::documents_changed(&app);
    });
}
