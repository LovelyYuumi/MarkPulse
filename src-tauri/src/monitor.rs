use crate::{
    files::{FileInfo, Result},
    workspace::{lock, Workspace},
};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{mpsc, Mutex},
    time::{Duration, SystemTime},
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

#[derive(Default)]
pub struct Monitor {
    watcher: Mutex<Option<RecommendedWatcher>>,
    dirs: Mutex<HashSet<PathBuf>>,
}

fn observe(tx: mpsc::Sender<Vec<PathBuf>>) -> notify::Result<RecommendedWatcher> {
    notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
        if let Ok(event) = event {
            if !event.kind.is_access() {
                let _ = tx.send(event.paths);
            }
        }
    })
}

type Stamp = Option<(u64, SystemTime)>;
type Targets = Vec<(String, u64, PathBuf)>;

fn stamp(path: &std::path::Path) -> Stamp {
    let meta = path.metadata().ok()?;
    Some((meta.len(), meta.modified().ok()?))
}

// Some volumes do not deliver native events. Only re-read the content when
// metadata changed, the parent watcher signals, or the window regains focus.
fn changes(
    targets: Targets,
    previous: &mut HashMap<PathBuf, Stamp>,
    paths: &[PathBuf],
) -> Vec<(String, u64)> {
    let mut changed = vec![];
    let mut next = HashMap::new();
    for (owner, key, path) in targets {
        let current = stamp(&path);
        if previous.get(&path).is_some_and(|old| *old != current)
            || paths.iter().any(|p| {
                p == &path
                    || Some(p.as_path()) == path.parent()
                    || p.file_name() == path.file_name()
            })
        {
            changed.push((owner, key));
        }
        next.insert(path, current);
    }
    *previous = next;
    changed
}

pub fn start(app: &AppHandle) {
    let (tx, rx) = mpsc::channel();
    *lock(&app.state::<Monitor>().watcher) = observe(tx.clone()).ok();
    let app = app.clone();
    std::thread::spawn(move || {
        let mut previous = HashMap::new();
        // Retain a sender if creating a platform watcher failed.
        let _keep_alive = tx;
        loop {
            let mut paths = rx.recv_timeout(Duration::from_secs(3)).unwrap_or_default();
            if !paths.is_empty() {
                std::thread::sleep(Duration::from_millis(120));
                for more in rx.try_iter() {
                    paths.extend(more);
                }
            }
            let targets = lock(&app.state::<Workspace>().books).watch_targets();
            for (owner, key) in changes(targets, &mut previous, &paths) {
                let _ = app.emit_to(&owner, "disk-change", key);
            }
            if !paths.is_empty() {
                let folders: Vec<_> = lock(&app.state::<Workspace>().folders)
                    .iter()
                    .map(|(owner, root)| (owner.clone(), root.clone()))
                    .collect();
                for (owner, root) in folders {
                    if paths.iter().any(|p| p == &root || p.starts_with(&root)) {
                        let _ = app.emit_to(&owner, "folder-changed", ());
                    }
                }
            }
        }
    });
}

pub fn refresh(app: &AppHandle) {
    let state = app.state::<Monitor>();
    let mut dirs = lock(&state.dirs);
    let mut next: HashSet<_> = lock(&app.state::<Workspace>().books)
        .watch_targets()
        .into_iter()
        .filter_map(|(_, _, p)| p.parent().map(|d| d.to_owned()))
        .collect();
    for root in lock(&app.state::<Workspace>().folders).values() {
        next.insert(root.clone());
    }
    if let Some(watcher) = lock(&state.watcher).as_mut() {
        for path in dirs.difference(&next) {
            let _ = watcher.unwatch(path);
        }
        dirs.retain(|p| next.contains(p));
        for path in next {
            if !dirs.contains(&path) && watcher.watch(&path, RecursiveMode::NonRecursive).is_ok() {
                dirs.insert(path);
            }
        }
    };
}

fn inspect_disk_change(
    path: std::path::PathBuf,
    version: String,
    previous_stamp: Stamp,
) -> Result<Value> {
    let meta = match std::fs::metadata(&path) {
        Ok(meta) => meta,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(json!({"missing": true})),
        Err(e) => return Err(e.to_string()),
    };
    let current_stamp = meta.modified().ok().map(|m| (meta.len(), m));
    if previous_stamp.is_some() && current_stamp == previous_stamp {
        return Ok(Value::Null);
    }
    let next = FileInfo::read(path.clone())?;
    if next.path != path {
        return Err("原文件路径已重定向，请另存为。".into());
    }
    if next.version() == version {
        return Ok(Value::Null);
    }
    Ok(json!({"version":next.version(),"text":next.text}))
}

#[tauri::command]
pub async fn disk_change(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
) -> Result<Value> {
    let baseline = lock(&state.books).baseline_with_stamp(window.label(), key)?;
    let Some(path) = baseline.path else {
        return Ok(Value::Null);
    };
    tauri::async_runtime::spawn_blocking(move || {
        inspect_disk_change(path, baseline.version, baseline.stamp)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn reload_file(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    version: String,
) -> Result<()> {
    lock(&state.books).reload(window.label(), key, &version)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn watches_atomic_replacement_in_parent_directory() {
        let dir = tempfile::tempdir().unwrap();
        let parent = dunce::canonicalize(dir.path()).unwrap();
        let path = parent.join("watch.md");
        std::fs::write(&path, "before").unwrap();
        let (tx, rx) = mpsc::channel();
        let mut watcher = observe(tx).unwrap();
        watcher.watch(&parent, RecursiveMode::NonRecursive).unwrap();
        let targets = vec![("main".to_string(), 1, path.clone())];
        let mut previous = HashMap::new();
        assert!(changes(targets.clone(), &mut previous, &[]).is_empty());
        let original = FileInfo::read(path.clone()).unwrap();
        let target = crate::files::Target::prepare(&path, Some(&original)).unwrap();
        target.write(Some(&original), "after").unwrap();
        let mut paths = rx
            .recv_timeout(Duration::from_millis(800))
            .unwrap_or_default();
        for extra in rx.try_iter() {
            paths.extend(extra);
        }
        let expected = vec![("main".to_string(), 1)];
        assert_eq!(changes(targets.clone(), &mut previous, &paths), expected);
        assert!(changes(targets, &mut previous, &[]).is_empty());
        assert_ne!(FileInfo::read(path).unwrap().version(), original.version());
    }

    #[test]
    fn disk_change_uses_metadata_fast_path_and_detects_updates_or_removal() {
        let dir = tempfile::tempdir().unwrap();
        let path = dunce::canonicalize(dir.path()).unwrap().join("fast.md");
        std::fs::write(&path, "initial").unwrap();
        let base = FileInfo::read(path.clone()).unwrap();
        assert!(base.stamp().is_some());
        assert_eq!(
            inspect_disk_change(path.clone(), base.version(), base.stamp()).unwrap(),
            Value::Null
        );
        std::fs::write(&path, "updated content").unwrap();
        let changed = inspect_disk_change(path.clone(), base.version(), base.stamp()).unwrap();
        assert_eq!(changed["text"], "updated content");
        std::fs::remove_file(&path).unwrap();
        let missing = inspect_disk_change(path, base.version(), base.stamp()).unwrap();
        assert_eq!(missing["missing"], true);
    }
}
