use crate::{
    files::{check_format, Result},
    monitor, operations,
    workspace::{lock, Workspace},
};
use serde::Serialize;
use std::{
    fs,
    path::{Path, PathBuf},
};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

const MAX_DIR_ENTRIES: usize = 2000;
const MAX_WORKSPACE_FILES: usize = 4000;
const MAX_DEPTH: usize = 8;
const MAX_SEARCH_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_FILE_MATCHES: usize = 20;
const MAX_TOTAL_MATCHES: usize = 500;
const MAX_THREADS: usize = 8;

#[derive(Clone, Debug, Serialize)]
pub struct TreeEntry {
    pub path: PathBuf,
    pub name: String,
    pub is_dir: bool,
    pub supported: bool,
    pub ext: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct WorkspaceFile {
    pub path: PathBuf,
    pub relative: String,
    pub name: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct FolderSnapshot {
    pub root: PathBuf,
    pub name: String,
    pub entries: Vec<TreeEntry>,
    pub files: Vec<WorkspaceFile>,
}

#[derive(Clone, Debug, Serialize)]
pub struct SearchMatch {
    pub line: usize,
    pub column: usize,
    pub preview: String,
    pub match_start: usize,
    pub match_end: usize,
}

#[derive(Clone, Debug, Serialize)]
pub struct SearchFileHit {
    pub path: PathBuf,
    pub relative: String,
    pub name: String,
    pub matches: Vec<SearchMatch>,
}

pub fn ignored_name(name: &str) -> bool {
    matches!(
        name,
        ".git"
            | ".svn"
            | ".hg"
            | "node_modules"
            | "target"
            | ".DS_Store"
            | "Thumbs.db"
            | ".next"
            | ".nuxt"
            | "dist"
            | "build"
            | "__pycache__"
            | ".venv"
    )
}

fn is_supported_file(path: &Path) -> bool {
    crate::pdf_input::is_pdf(path) || check_format(path).is_ok()
}

fn validate_entry_name(name: &str, is_dir: bool) -> Result<()> {
    if name.trim().is_empty()
        || name.ends_with(['.', ' '])
        || name
            .chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
    {
        return Err("请输入有效的名称，不能包含路径或以空格、句点结尾。".into());
    }
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ["COM", "LPT"].iter().any(|prefix| {
            stem.strip_prefix(prefix)
                .is_some_and(|s| matches!(s.parse::<u8>(), Ok(1..=9)))
        })
    {
        return Err("这是 Windows 保留名称，请更换名称。".into());
    }
    if !is_dir {
        check_format(Path::new(name))?;
    }
    Ok(())
}

pub fn ensure_inside_root(root: &Path, target: &Path) -> Result<PathBuf> {
    let resolved = dunce::canonicalize(target).map_err(|e| e.to_string())?;
    if !resolved.starts_with(root) {
        return Err("目标路径超出当前工作区目录。".into());
    }
    Ok(resolved)
}

fn ensure_new_child_inside_root(
    root: &Path,
    dir: &Path,
    name: &str,
    is_dir: bool,
) -> Result<PathBuf> {
    validate_entry_name(name, is_dir)?;
    let parent = ensure_inside_root(root, dir)?;
    if !parent.is_dir() {
        return Err("目标父路径不是文件夹。".into());
    }
    Ok(parent.join(name))
}

pub fn list_entries(root: &Path, dir: &Path) -> Result<Vec<TreeEntry>> {
    let resolved_dir = ensure_inside_root(root, dir)?;
    let read_dir = fs::read_dir(&resolved_dir).map_err(|e| e.to_string())?;
    let mut entries = Vec::new();
    for item in read_dir.flatten() {
        let name = item.file_name().to_string_lossy().to_string();
        if ignored_name(&name) {
            continue;
        }
        let Ok(file_type) = item.file_type() else {
            continue;
        };
        if file_type.is_symlink() {
            continue;
        }
        let path = item.path();
        let is_dir = file_type.is_dir();
        let ext = if is_dir {
            String::new()
        } else {
            path.extension()
                .and_then(|v| v.to_str())
                .unwrap_or_default()
                .to_ascii_lowercase()
        };
        let supported = !is_dir && is_supported_file(&path);
        entries.push(TreeEntry {
            path,
            name,
            is_dir,
            supported,
            ext,
        });
        if entries.len() >= MAX_DIR_ENTRIES {
            break;
        }
    }
    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

pub fn collect_files(root: &Path) -> Vec<WorkspaceFile> {
    let mut out = Vec::new();
    let mut stack = vec![(root.to_path_buf(), 0usize)];
    while let Some((dir, depth)) = stack.pop() {
        if out.len() >= MAX_WORKSPACE_FILES || depth > MAX_DEPTH {
            continue;
        }
        let Ok(read_dir) = fs::read_dir(&dir) else {
            continue;
        };
        let mut subdirs = Vec::new();
        for item in read_dir.flatten() {
            if out.len() >= MAX_WORKSPACE_FILES {
                break;
            }
            let name = item.file_name().to_string_lossy().to_string();
            if ignored_name(&name) {
                continue;
            }
            let Ok(ft) = item.file_type() else {
                continue;
            };
            // Never follow symlinked directories to avoid traversal cycles or escaping root.
            if ft.is_symlink() {
                continue;
            }
            let path = item.path();
            if ft.is_dir() {
                if depth < MAX_DEPTH {
                    subdirs.push(path);
                }
            } else if ft.is_file() && is_supported_file(&path) {
                let relative = path
                    .strip_prefix(root)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .replace('\\', "/");
                out.push(WorkspaceFile {
                    path,
                    relative,
                    name,
                });
            }
        }
        subdirs.sort_by(|a, b| b.cmp(a));
        for sub in subdirs {
            stack.push((sub, depth + 1));
        }
    }
    out.sort_by_key(|a| a.relative.to_lowercase());
    out
}

fn snapshot(root: PathBuf) -> Result<FolderSnapshot> {
    let name = root
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| root.to_string_lossy().to_string());
    let entries = list_entries(&root, &root)?;
    let files = collect_files(&root);
    Ok(FolderSnapshot {
        root,
        name,
        entries,
        files,
    })
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn find_line_matches(
    line: &str,
    needle: &str,
    sensitive: bool,
    whole_word: bool,
) -> Vec<(usize, usize)> {
    let mut hits = Vec::new();
    let haystack = if sensitive {
        line.to_owned()
    } else {
        line.to_lowercase()
    };
    let mut from = 0;
    while from <= haystack.len() {
        let Some(rel) = haystack[from..].find(needle) else {
            break;
        };
        let byte_start = from + rel;
        let byte_end = byte_start + needle.len();
        if byte_end > haystack.len() {
            break;
        }
        let ok_word = if whole_word {
            let prev = haystack[..byte_start].chars().next_back();
            let next = haystack[byte_end..].chars().next();
            !prev.is_some_and(is_word_char) && !next.is_some_and(is_word_char)
        } else {
            true
        };
        if ok_word {
            // Convert UTF-8 byte offsets within haystack to UTF-16 offsets when lengths match line.
            if haystack.len() == line.len() {
                hits.push((byte_start, byte_end));
            } else {
                let start_chars = haystack[..byte_start].chars().count();
                let end_chars = start_chars + haystack[byte_start..byte_end].chars().count();
                let orig_start = line
                    .char_indices()
                    .nth(start_chars)
                    .map(|(i, _)| i)
                    .unwrap_or(0);
                let orig_end = line
                    .char_indices()
                    .nth(end_chars)
                    .map(|(i, _)| i)
                    .unwrap_or(line.len());
                hits.push((orig_start, orig_end));
            }
        }
        from = byte_end.max(byte_start + 1);
        if !haystack.is_char_boundary(from) {
            while from < haystack.len() && !haystack.is_char_boundary(from) {
                from += 1;
            }
        }
    }
    hits
}

fn build_preview(line: &str, match_start: usize, match_end: usize) -> (String, usize, usize) {
    let total_chars = line.chars().count();
    let start_char = line[..match_start].chars().count();
    let end_char = line[..match_end].chars().count();
    let max_chars = 160usize;
    if total_chars <= max_chars {
        let u16_start = line[..match_start].encode_utf16().count();
        let u16_end = line[..match_end].encode_utf16().count();
        return (line.to_owned(), u16_start, u16_end);
    }
    let lead = 48usize;
    let slice_start_char = start_char.saturating_sub(lead);
    let slice_end_char = (slice_start_char + max_chars).min(total_chars);
    let prefix = if slice_start_char > 0 { "…" } else { "" };
    let suffix = if slice_end_char < total_chars {
        "…"
    } else {
        ""
    };
    let snippet: String = line
        .chars()
        .skip(slice_start_char)
        .take(slice_end_char - slice_start_char)
        .collect();
    let preview = format!("{prefix}{snippet}{suffix}");
    let u16_prefix = prefix.encode_utf16().count();
    let snippet_start_u16: usize = snippet
        .chars()
        .take(start_char.saturating_sub(slice_start_char))
        .map(|c| c.len_utf16())
        .sum();
    let match_u16: usize = snippet
        .chars()
        .skip(start_char.saturating_sub(slice_start_char))
        .take(end_char.saturating_sub(start_char))
        .map(|c| c.len_utf16())
        .sum();
    (
        preview,
        u16_prefix + snippet_start_u16,
        u16_prefix + snippet_start_u16 + match_u16,
    )
}

pub fn search_files(
    root: &Path,
    query: &str,
    sensitive: bool,
    whole_word: bool,
) -> Result<Vec<SearchFileHit>> {
    let trimmed = query;
    if trimmed.is_empty() {
        return Ok(Vec::new());
    }
    let needle = if sensitive {
        trimmed.to_owned()
    } else {
        trimmed.to_lowercase()
    };
    let files: Vec<WorkspaceFile> = collect_files(root)
        .into_iter()
        .filter(|f| !crate::pdf_input::is_pdf(&f.path))
        .collect();
    if files.is_empty() {
        return Ok(Vec::new());
    }
    let thread_count = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(2)
        .clamp(1, MAX_THREADS)
        .min(files.len());
    let chunk_size = files.len().div_ceil(thread_count);
    let mut all_hits = Vec::new();
    std::thread::scope(|scope| {
        let handles: Vec<_> = files
            .chunks(chunk_size)
            .map(|chunk| {
                let needle = needle.as_str();
                scope.spawn(move || {
                    let mut local = Vec::new();
                    for file in chunk {
                        let Ok(meta) = fs::metadata(&file.path) else {
                            continue;
                        };
                        if !meta.is_file() || meta.len() > MAX_SEARCH_FILE_BYTES {
                            continue;
                        }
                        let Ok(bytes) = fs::read(&file.path) else {
                            continue;
                        };
                        if bytes.contains(&0) {
                            continue;
                        }
                        let Ok(text) = std::str::from_utf8(&bytes) else {
                            continue;
                        };
                        let mut matches = Vec::new();
                        for (idx, line) in text.lines().enumerate() {
                            for (ms, me) in find_line_matches(line, needle, sensitive, whole_word) {
                                let (preview, match_start, match_end) = build_preview(line, ms, me);
                                let column = line[..ms].chars().count() + 1;
                                matches.push(SearchMatch {
                                    line: idx + 1,
                                    column,
                                    preview,
                                    match_start,
                                    match_end,
                                });
                                if matches.len() >= MAX_FILE_MATCHES {
                                    break;
                                }
                            }
                            if matches.len() >= MAX_FILE_MATCHES {
                                break;
                            }
                        }
                        if !matches.is_empty() {
                            local.push(SearchFileHit {
                                path: file.path.clone(),
                                relative: file.relative.clone(),
                                name: file.name.clone(),
                                matches,
                            });
                        }
                    }
                    local
                })
            })
            .collect();
        for handle in handles {
            if let Ok(part) = handle.join() {
                all_hits.extend(part);
            }
        }
    });
    all_hits.sort_by_key(|a| a.relative.to_lowercase());
    let mut total = 0usize;
    let mut bounded = Vec::new();
    for mut file_hit in all_hits {
        if total >= MAX_TOTAL_MATCHES {
            break;
        }
        let remain = MAX_TOTAL_MATCHES - total;
        if file_hit.matches.len() > remain {
            file_hit.matches.truncate(remain);
        }
        total += file_hit.matches.len();
        bounded.push(file_hit);
    }
    Ok(bounded)
}

#[cfg(target_os = "macos")]
fn move_to_trash(path: &Path) -> Result<()> {
    use objc2::runtime::{AnyObject, Bool};
    use objc2::{class, msg_send};
    use objc2_foundation::{NSString, NSURL};
    use std::ptr;

    let path_str = path.to_str().ok_or("路径包含无效字符。")?;
    let ns_path = NSString::from_str(path_str);
    let url = NSURL::fileURLWithPath(&ns_path);
    let fm: *mut AnyObject = unsafe { msg_send![class!(NSFileManager), defaultManager] };
    if fm.is_null() {
        return Err("无法访问系统文件管理器。".into());
    }
    let mut err: *mut AnyObject = ptr::null_mut();
    let ok: Bool = unsafe {
        msg_send![
            fm,
            trashItemAtURL: &*url,
            resultingItemURL: ptr::null_mut::<*mut AnyObject>(),
            error: &mut err
        ]
    };
    if ok.as_bool() {
        Ok(())
    } else {
        Err("移至废纸篓失败，请检查文件权限或是否被占用。".into())
    }
}

#[cfg(windows)]
fn move_to_trash(path: &Path) -> Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{
        core::PCWSTR,
        Win32::UI::Shell::{
            SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_SILENT, FO_DELETE,
            SHFILEOPSTRUCTW,
        },
    };
    let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
    wide.push(0);
    wide.push(0);
    let mut op = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(wide.as_ptr()),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT).0 as u16,
        ..Default::default()
    };
    let rc = unsafe { SHFileOperationW(&mut op) };
    if rc == 0 {
        Ok(())
    } else {
        Err(format!("移至回收站失败（错误码 {rc}）。"))
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn move_to_trash(_path: &Path) -> Result<()> {
    Err("当前平台暂不支持移至废纸篓。".into())
}

fn require_root(window: &WebviewWindow, state: &State<'_, Workspace>) -> Result<PathBuf> {
    lock(&state.folders)
        .get(window.label())
        .cloned()
        .ok_or_else(|| "尚未打开工作区文件夹。".to_string())
}

#[tauri::command]
pub async fn pick_folder(
    window: WebviewWindow,
    state: State<'_, Workspace>,
) -> Result<Option<FolderSnapshot>> {
    let picked = window
        .dialog()
        .file()
        .set_parent(&window)
        .blocking_pick_folder();
    let Some(folder) = picked else {
        return Ok(None);
    };
    let path = folder.into_path().map_err(|e| e.to_string())?;
    let root = dunce::canonicalize(&path).map_err(|e| e.to_string())?;
    if !root.is_dir() {
        return Err("所选路径不是有效文件夹。".into());
    }
    let snap = tauri::async_runtime::spawn_blocking({
        let root = root.clone();
        move || snapshot(root)
    })
    .await
    .map_err(|e| e.to_string())??;
    lock(&state.folders).insert(window.label().to_owned(), root);
    monitor::refresh(window.app_handle());
    Ok(Some(snap))
}

#[tauri::command]
pub async fn open_folder_for_tab(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
) -> Result<FolderSnapshot> {
    let file_path = lock(&state.books)
        .path(window.label(), key)?
        .ok_or("当前文档尚未保存到磁盘。")?;
    let parent = file_path.parent().ok_or("无法确定文档所在目录。")?;
    let root = dunce::canonicalize(parent).map_err(|e| e.to_string())?;
    let snap = tauri::async_runtime::spawn_blocking({
        let root = root.clone();
        move || snapshot(root)
    })
    .await
    .map_err(|e| e.to_string())??;
    lock(&state.folders).insert(window.label().to_owned(), root);
    monitor::refresh(window.app_handle());
    Ok(snap)
}

#[tauri::command]
pub fn close_folder(window: WebviewWindow, state: State<'_, Workspace>) {
    lock(&state.folders).remove(window.label());
    monitor::refresh(window.app_handle());
}

#[tauri::command]
pub async fn folder_children(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    dir: PathBuf,
) -> Result<Vec<TreeEntry>> {
    let root = require_root(&window, &state)?;
    tauri::async_runtime::spawn_blocking(move || list_entries(&root, &dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn folder_refresh(
    window: WebviewWindow,
    state: State<'_, Workspace>,
) -> Result<FolderSnapshot> {
    let root = require_root(&window, &state)?;
    tauri::async_runtime::spawn_blocking(move || snapshot(root))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_workspace_file(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    path: PathBuf,
) -> Result<()> {
    let root = require_root(&window, &state)?;
    let resolved = ensure_inside_root(&root, &path)?;
    if !resolved.is_file() {
        return Err("只能打开普通文件。".into());
    }
    crate::route(
        window.app_handle(),
        Some(window.label().to_owned()),
        vec![resolved],
    );
    Ok(())
}

#[tauri::command]
pub async fn folder_create(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    dir: PathBuf,
    name: String,
    is_dir: bool,
) -> Result<PathBuf> {
    let root = require_root(&window, &state)?;
    let dest = ensure_new_child_inside_root(&root, &dir, &name, is_dir)?;
    if is_dir {
        fs::create_dir(&dest).map_err(|e| {
            if dest.exists() {
                "已存在同名文件夹。".to_string()
            } else {
                e.to_string()
            }
        })?;
    } else {
        fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&dest)
            .map_err(|e| {
                if dest.exists() {
                    "已存在同名文件。".to_string()
                } else {
                    e.to_string()
                }
            })?;
    }
    monitor::refresh(window.app_handle());
    Ok(dest)
}

#[tauri::command]
pub async fn folder_rename(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    path: PathBuf,
    name: String,
) -> Result<PathBuf> {
    let root = require_root(&window, &state)?;
    let resolved = ensure_inside_root(&root, &path)?;
    if resolved == root {
        return Err("不能直接重命名当前工作区根目录。".into());
    }
    let is_dir = resolved.is_dir();
    validate_entry_name(&name, is_dir)?;
    if !is_dir {
        if let Some((owner, key)) = lock(&state.books).find(&resolved) {
            if owner != window.label() {
                return Err("该文件已在其他窗口打开，请先在对应窗口重命名。".into());
            }
            let (from, to) = lock(&state.books).rename(window.label(), key, &name)?;
            for stack in lock(&state.closed).values_mut() {
                for item in stack.iter_mut().filter(|p| p.path == from) {
                    item.path = to.clone();
                }
            }
            crate::library::renamed(window.app_handle(), &from, &to);
            crate::documents_changed(window.app_handle());
            monitor::refresh(window.app_handle());
            return Ok(to);
        }
    } else if lock(&state.books)
        .watch_targets()
        .iter()
        .any(|(_, _, p)| p.starts_with(&resolved))
    {
        return Err("该文件夹中有已打开的文档，请先关闭后再重命名。".into());
    }
    let target = resolved.with_file_name(&name);
    operations::rename_entry(&resolved, &target)?;
    monitor::refresh(window.app_handle());
    Ok(target)
}

#[tauri::command]
pub async fn folder_trash(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    path: PathBuf,
) -> Result<()> {
    let root = require_root(&window, &state)?;
    let resolved = ensure_inside_root(&root, &path)?;
    if resolved == root {
        return Err("不能移除当前工作区根目录。".into());
    }
    let is_open = lock(&state.books)
        .watch_targets()
        .iter()
        .any(|(_, _, p)| p == &resolved || (resolved.is_dir() && p.starts_with(&resolved)));
    if is_open {
        return Err("该文件正在标签中打开，请先关闭后再移至废纸篓。".into());
    }
    move_to_trash(&resolved)?;
    monitor::refresh(window.app_handle());
    Ok(())
}

#[tauri::command]
pub async fn reveal_path(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    path: PathBuf,
) -> Result<()> {
    let root = require_root(&window, &state)?;
    let resolved = ensure_inside_root(&root, &path)?;
    window
        .opener()
        .reveal_item_in_dir(resolved)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn search_workspace(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    query: String,
    sensitive: bool,
    whole_word: bool,
) -> Result<Vec<SearchFileHit>> {
    let root = require_root(&window, &state)?;
    tauri::async_runtime::spawn_blocking(move || search_files(&root, &query, sensitive, whole_word))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_entries_sorted_ignoring_noise_and_blocks_escape() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir(root.join(".git")).unwrap();
        fs::create_dir(root.join("node_modules")).unwrap();
        fs::create_dir(root.join("target")).unwrap();
        fs::create_dir(root.join("zeta")).unwrap();
        fs::create_dir(root.join("alpha")).unwrap();
        fs::write(root.join("b.md"), "b").unwrap();
        fs::write(root.join("a.txt"), "a").unwrap();
        fs::write(root.join("img.png"), "x").unwrap();

        let entries = list_entries(&root, &root).unwrap();
        let names: Vec<_> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["alpha", "zeta", "a.txt", "b.md", "img.png"]);
        assert!(entries[0].is_dir);
        assert!(entries[2].supported);
        assert!(!entries[4].supported);

        let outside = root.parent().unwrap();
        assert!(ensure_inside_root(&root, outside).is_err());
        assert!(ensure_new_child_inside_root(&root, &root, "../escape.md", false).is_err());
        assert!(ensure_new_child_inside_root(&root, &root, "ok.md", false).is_ok());
    }

    #[test]
    fn searches_multiple_files_with_case_and_word_boundaries() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        fs::create_dir(root.join("docs")).unwrap();
        fs::write(root.join("README.md"), "MarkPulse note\nCatalog and cat").unwrap();
        fs::write(
            root.join("docs/guide.md"),
            "Welcome to markpulse\nCAT power",
        )
        .unwrap();
        fs::write(root.join("docs/bin.dat"), b"cat\0secret").unwrap();
        fs::write(root.join("docs/report.pdf"), b"%PDF-1.4 cat").unwrap();

        let hits = search_files(&root, "MarkPulse", false, false).unwrap();
        assert_eq!(hits.len(), 2);
        assert_eq!(hits[0].matches[0].line, 1);

        let exact = search_files(&root, "MarkPulse", true, false).unwrap();
        assert_eq!(exact.len(), 1);
        assert_eq!(exact[0].name, "README.md");

        let words = search_files(&root, "cat", false, true).unwrap();
        assert_eq!(words.len(), 2);
        assert_eq!(words[0].matches.len(), 1);
        assert_eq!(words[0].matches[0].line, 2);
        assert_eq!(words[1].matches[0].line, 2);
    }

    #[test]
    fn creates_exclusive_files_without_overwriting() {
        let dir = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(dir.path()).unwrap();
        let dest = ensure_new_child_inside_root(&root, &root, "note.md", false).unwrap();
        fs::write(&dest, "keep").unwrap();
        let err = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&dest);
        assert!(err.is_err());
        assert_eq!(fs::read_to_string(&dest).unwrap(), "keep");
    }
}
