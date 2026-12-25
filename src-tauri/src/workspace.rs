use crate::files::{canonical, same, FileInfo, Result, Target};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex, MutexGuard,
    },
};
use tauri::{AppHandle, Emitter, Manager};

static IDS: AtomicU64 = AtomicU64::new(1);
pub fn id() -> u64 {
    IDS.fetch_add(1, Ordering::Relaxed)
}

#[derive(Default)]
pub struct Workspace {
    pub books: Mutex<Books>,
    pub folders: Mutex<HashMap<String, PathBuf>>,
    pub images: Mutex<HashMap<(String, u64), PathBuf>>,
    pub closed: Mutex<HashMap<String, Vec<crate::library::Visit>>>,
    pub inbox: Mutex<HashMap<String, Vec<Value>>>,
    pub recent: Mutex<Vec<String>>,
    pub startup: Mutex<Vec<PathBuf>>,
}

#[derive(Default)]
pub struct Books {
    docs: HashMap<u64, Document>,
    transfers: HashMap<String, u64>,
}

struct Document {
    owner: String,
    source: Source,
}

enum Source {
    Text(Option<FileInfo>),
    Pdf(PathBuf),
}

impl Document {
    fn path(&self) -> Option<&PathBuf> {
        match &self.source {
            Source::Text(file) => file.as_ref().map(|f| &f.path),
            Source::Pdf(path) => Some(path),
        }
    }

    fn text(&self) -> Result<Option<&FileInfo>> {
        match &self.source {
            Source::Text(file) => Ok(file.as_ref()),
            Source::Pdf(_) => Err("PDF 为只读文档。".into()),
        }
    }
}

pub fn lock<T>(state: &Mutex<T>) -> MutexGuard<'_, T> {
    state.lock().unwrap_or_else(|e| e.into_inner())
}

pub struct Baseline {
    pub path: Option<PathBuf>,
    pub version: String,
    pub stamp: Option<(u64, std::time::SystemTime)>,
}

impl Books {
    pub fn find(&self, path: &Path) -> Option<(String, u64)> {
        self.docs.iter().find_map(|(&id, doc)| {
            doc.path()
                .filter(|file| same(file, path))
                .map(|_| (doc.owner.clone(), id))
        })
    }
    fn owned(&self, label: &str, id: u64) -> Result<&Document> {
        self.docs
            .get(&id)
            .filter(|d| d.owner == label)
            .ok_or("文档已关闭或移至其他窗口".into())
    }
    pub fn path(&self, label: &str, id: u64) -> Result<Option<PathBuf>> {
        Ok(self.owned(label, id)?.path().cloned())
    }
    pub fn pdf_path(&self, label: &str, id: u64) -> Result<PathBuf> {
        match &self.owned(label, id)?.source {
            Source::Pdf(path) => Ok(path.clone()),
            _ => Err("当前标签不是 PDF。".into()),
        }
    }
    pub fn editable_path(&self, label: &str, id: u64) -> Result<Option<PathBuf>> {
        Ok(self.owned(label, id)?.text()?.map(|file| file.path.clone()))
    }
    pub fn draft(&mut self, label: &str) -> u64 {
        self.new_tab(label, Source::Text(None))
    }
    fn new_tab(&mut self, label: &str, source: Source) -> u64 {
        let key = id();
        self.docs.insert(
            key,
            Document {
                owner: label.to_owned(),
                source,
            },
        );
        key
    }
    pub fn open(&mut self, label: &str, path: &Path) -> Result<(String, Value)> {
        let pdf = crate::pdf_input::is_pdf(path);
        let path = if pdf {
            crate::pdf_input::validate(path)?
        } else {
            canonical(path)?
        };
        if let Some((owner, key)) = self.find(&path) {
            return Ok((owner, json!({"type":"focus","id":key})));
        }
        let (source, payload) = if pdf {
            let payload = json!({"path":path});
            (Source::Pdf(path), payload)
        } else {
            let file = FileInfo::read(path)?;
            let payload = json!(file);
            (Source::Text(Some(file)), payload)
        };
        let key = self.new_tab(label, source);
        Ok((label.into(), json!({"type":"open","id":key,"file":payload})))
    }
    pub fn watch_targets(&self) -> Vec<(String, u64, PathBuf)> {
        self.docs
            .iter()
            .filter_map(|(id, d)| Some((d.owner.clone(), *id, d.path()?.clone())))
            .collect()
    }
    pub fn baseline_with_stamp(&self, label: &str, key: u64) -> Result<Baseline> {
        let file = self.owned(label, key)?.text()?;
        Ok(Baseline {
            path: file.map(|f| f.path.clone()),
            version: file.map(|f| f.version()).unwrap_or_default(),
            stamp: file.and_then(|f| f.stamp()),
        })
    }
    fn checked_version(&self, label: &str, key: u64, version: &str) -> Result<FileInfo> {
        let path = self.editable_path(label, key)?.ok_or("未保存文档")?;
        let file = FileInfo::read(path.clone())?;
        if file.path != path || file.version() != version {
            return Err("磁盘内容再次变化，请重新确认。".into());
        }
        Ok(file)
    }
    pub fn reload(&mut self, label: &str, key: u64, version: &str) -> Result<()> {
        let file = self.checked_version(label, key, version)?;
        self.docs.get_mut(&key).unwrap().source = Source::Text(Some(file));
        Ok(())
    }
    pub fn save(
        &mut self,
        label: &str,
        key: u64,
        path: &Path,
        text: &str,
        overwrite: Option<&str>,
    ) -> Result<PathBuf> {
        let base = self.owned(label, key)?.text()?;
        if self.transfers.values().any(|v| *v == key) {
            return Err("标签正在移至新窗口".into());
        }
        let confirmed = overwrite
            .map(|version| self.checked_version(label, key, version))
            .transpose()?;
        let target = Target::prepare(path, confirmed.as_ref().or(base))?;
        if self
            .find(&target.path)
            .is_some_and(|(_, existing)| existing != key)
        {
            return Err("该文件已在其他标签中打开，请选择另一个文件名。".into());
        }
        let file = target.write(base, text)?;
        let path = file.path.clone();
        self.docs.get_mut(&key).unwrap().source = Source::Text(Some(file));
        Ok(path)
    }
    pub fn rename(&mut self, label: &str, key: u64, name: &str) -> Result<(PathBuf, PathBuf)> {
        let from = self.editable_path(label, key)?.ok_or("请先保存文档。")?;
        let to = crate::operations::destination(&from, name)?;
        if self.transfers.values().any(|v| *v == key) {
            return Err("标签正在转移。".into());
        }
        if self.find(&to).is_some_and(|(_, id)| id != key) {
            return Err("目标文件已在另一个标签打开。".into());
        }
        let file = self
            .docs
            .get_mut(&key)
            .and_then(|doc| match &mut doc.source {
                Source::Text(file) => file.as_mut(),
                _ => None,
            })
            .ok_or("文档已关闭。")?;
        if FileInfo::read(from.clone())?.version() != file.version() {
            return Err("原文件已在外部修改，请先处理冲突。".into());
        }
        crate::operations::rename_disk(&from, &to)?;
        file.path = to.clone();
        file.refresh_stamp();
        Ok((from, to))
    }
    pub fn close(&mut self, label: &str, key: u64) -> Result<()> {
        self.owned(label, key)?;
        if self.transfers.values().any(|v| *v == key) {
            return Err("请等待标签转移完成".into());
        }
        self.docs.remove(&key);
        Ok(())
    }
    pub fn begin(&mut self, from: &str, key: u64, to: &str) -> Result<()> {
        self.owned(from, key)?;
        if self.transfers.values().any(|v| *v == key) {
            return Err("正在移动该标签".into());
        }
        self.transfers.insert(to.into(), key);
        Ok(())
    }
    pub fn finish(&mut self, to: &str, accept: bool) -> Result<(String, u64)> {
        let key = self.transfers.remove(to).ok_or("标签转移已取消")?;
        let doc = self.docs.get_mut(&key).ok_or("原文档已关闭")?;
        let from = doc.owner.clone();
        if accept {
            doc.owner = to.into();
        }
        Ok((from, key))
    }
    pub fn matches_window(&self, owner: &str, ids: impl Iterator<Item = u64>) -> bool {
        let expected: std::collections::HashSet<_> = self
            .docs
            .iter()
            .filter(|(_, d)| d.owner == owner)
            .map(|(id, _)| *id)
            .collect();
        self.transfers.is_empty() && expected == ids.collect()
    }
    pub fn remove_window(&mut self, label: &str) {
        self.docs.retain(|_, doc| doc.owner != label);
        self.transfers.retain(|_, key| self.docs.contains_key(key));
    }
}

pub fn send(app: &AppHandle, label: &str, msg: Value) {
    let state = app.state::<Workspace>();
    lock(&state.inbox)
        .entry(label.into())
        .or_default()
        .push(msg);
    let _ = app.emit_to(label, "mail", ());
}
pub fn focus(app: &AppHandle, label: &str) {
    if let Some(win) = app.get_webview_window(label) {
        #[cfg(target_os = "macos")]
        let _ = app.show();
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn update_guard_rejects_missing_or_moved_tabs() {
        let mut books = Books::default();
        let first = books.draft("a");
        let second = books.draft("b");
        assert!(books.matches_window("a", [first].into_iter()));
        assert!(!books.matches_window("a", std::iter::empty()));
        assert!(!books.matches_window("a", [second].into_iter()));
        books.begin("a", first, "c").unwrap();
        assert!(!books.matches_window("a", [first].into_iter()));
    }
    #[test]
    fn rename_preserves_identity_and_baseline() {
        let dir = tempfile::tempdir().unwrap();
        let old = dir.path().join("old.md");
        std::fs::write(&old, "on disk").unwrap();
        let mut b = Books::default();
        let key = b.open("a", &old).unwrap().1["id"].as_u64().unwrap();
        assert!(b.rename("b", key, "wrong.txt").is_err());
        let (_, new) = b.rename("a", key, "新文档 #2.txt").unwrap();
        assert!(!old.exists());
        assert_eq!(std::fs::read_to_string(&new).unwrap(), "on disk");
        assert_eq!(b.open("b", &new).unwrap().1["id"], key);
        b.save("a", key, &new, "edited", None).unwrap();
        std::fs::write(&new, "external").unwrap();
        assert!(b.rename("a", key, "else.txt").is_err());
        assert_eq!(std::fs::read_to_string(&new).unwrap(), "external");
    }
    #[test]
    fn pdf_is_owned_transferable_and_never_a_text_target() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("湖边.PDF");
        let bytes = b"%PDF-1.7\n\0test";
        std::fs::write(&p, bytes).unwrap();
        let mut books = Books::default();
        let (_, msg) = books.open("a", &p).unwrap();
        let id = msg["id"].as_u64().unwrap();
        assert!(msg["file"].get("text").is_none());
        assert_eq!(books.open("b", &p).unwrap().1["id"], id);
        assert!(books.pdf_path("b", id).is_err());
        assert!(books
            .save("a", id, &dir.path().join("oops.md"), "bad", None)
            .is_err());
        assert!(books.rename("a", id, "oops.md").is_err());
        let draft = books.draft("a");
        assert!(books.pdf_path("a", draft).is_err());
        assert!(books.save("a", draft, &p, "bad", None).is_err());
        books.begin("a", id, "b").unwrap();
        books.finish("b", true).unwrap();
        assert!(books.pdf_path("a", id).is_err());
        assert!(books.pdf_path("b", id).is_ok());
        assert_eq!(std::fs::read(&p).unwrap(), bytes);
    }
    #[test]
    fn deduplicate_and_move() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("doc.md");
        std::fs::write(&p, "hello").unwrap();
        let mut b = Books::default();
        let (_, msg) = b.open("a", &p).unwrap();
        let key = msg["id"].as_u64().unwrap();
        assert_eq!(b.open("b", &p).unwrap().0, "a");
        b.begin("a", key, "b").unwrap();
        assert!(b.close("a", key).is_err());
        b.finish("b", false).unwrap();
        assert_eq!(b.open("b", &p).unwrap().0, "a");
        b.begin("a", key, "c").unwrap();
        b.finish("c", true).unwrap();
        assert!(b.save("a", key, &p, "stale", None).is_err());
        assert_eq!(b.open("a", &p).unwrap().0, "c");
        assert_eq!(b.docs.len(), 1);
    }
    #[test]
    fn conflict_requires_exact_version() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("test.txt");
        std::fs::write(&p, "initial").unwrap();
        let mut b = Books::default();
        let key = b.open("a", &p).unwrap().1["id"].as_u64().unwrap();
        std::fs::write(&p, "first edit").unwrap();
        let first = FileInfo::read(p.clone()).unwrap().version();
        std::fs::write(&p, "second edit").unwrap();
        assert!(b.save("a", key, &p, "local", Some(&first)).is_err());
        assert!(b.reload("a", key, &first).is_err());
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "second edit");
        let second = FileInfo::read(p.clone()).unwrap().version();
        b.save("a", key, &p, "local", Some(&second)).unwrap();
        assert_eq!(std::fs::read_to_string(p).unwrap(), "local");
    }
    #[test]
    fn refuse_save_as_open_document() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("a.mkd");
        std::fs::write(&p, "original").unwrap();
        let mut b = Books::default();
        b.open("a", &p).unwrap();
        let draft = b.draft("b");
        assert!(b.save("b", draft, &p, "danger", None).is_err());
        assert_eq!(std::fs::read_to_string(&p).unwrap(), "original");
        assert_eq!(b.path("b", draft).unwrap(), None);
    }
}
