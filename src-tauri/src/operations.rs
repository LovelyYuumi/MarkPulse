use crate::{
    files::{canonical, check_format, Result},
    monitor,
    workspace::{lock, Workspace},
};
use std::path::{Path, PathBuf};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_opener::OpenerExt;

pub fn destination(from: &Path, name: &str) -> Result<PathBuf> {
    if name.trim().is_empty()
        || name.ends_with(['.', ' '])
        || name
            .chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
    {
        return Err("请输入有效的文件名，不能包含路径或以空格、句点结尾。".into());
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
        return Err("这是 Windows 保留名称，请更换文件名。".into());
    }
    let path = from.with_file_name(name);
    check_format(&path)?;
    Ok(path)
}

#[cfg(target_os = "macos")]
fn exclusive_move(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let source = CString::new(from.as_os_str().as_bytes())?;
    let target = CString::new(to.as_os_str().as_bytes())?;
    // RENAME_EXCL rejects a destination created between validation and the syscall.
    if unsafe { libc::renamex_np(source.as_ptr(), target.as_ptr(), libc::RENAME_EXCL) } == 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}
#[cfg(windows)]
fn exclusive_move(from: &Path, to: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use windows::{core::PCWSTR, Win32::Storage::FileSystem::MoveFileW};
    let wide = |path: &Path| {
        path.as_os_str()
            .encode_wide()
            .chain([0])
            .collect::<Vec<u16>>()
    };
    let source = wide(from);
    let target = wide(to);
    // MoveFileW does not set MOVEFILE_REPLACE_EXISTING.
    unsafe { MoveFileW(PCWSTR(source.as_ptr()), PCWSTR(target.as_ptr())) }
        .map_err(std::io::Error::other)
}
pub fn rename_entry(from: &Path, to: &Path) -> Result<()> {
    if from == to {
        return Ok(());
    }
    let resolved = dunce::canonicalize(from).map_err(|e| e.to_string())?;
    if resolved != from {
        return Err("原路径已变化，请刷新后重试。".into());
    }
    exclusive_move(from, to).map_err(|e| {
        if to.exists() {
            "已有同名文件或文件夹，未覆盖。".to_string()
        } else {
            e.to_string()
        }
    })
}

pub fn rename_disk(from: &Path, to: &Path) -> Result<()> {
    if from == to {
        return Ok(());
    }
    if canonical(from)? != from {
        return Err("原文件路径已变化，请重新打开。".into());
    }
    exclusive_move(from, to).map_err(|e| {
        if to.exists() {
            "已有同名文件，未覆盖。".to_string()
        } else {
            e.to_string()
        }
    })
}

#[tauri::command]
pub async fn rename_file(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    name: String,
) -> Result<PathBuf> {
    let (from, to) = lock(&state.books).rename(window.label(), key, &name)?;
    for stack in lock(&state.closed).values_mut() {
        for path in stack.iter_mut().filter(|p| p.path == from) {
            path.path = to.clone();
        }
    }
    crate::library::renamed(window.app_handle(), &from, &to);
    crate::documents_changed(window.app_handle());
    monitor::refresh(window.app_handle());
    Ok(to)
}

#[tauri::command]
pub async fn reveal_file(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
) -> Result<()> {
    let path = lock(&state.books)
        .path(window.label(), key)?
        .ok_or("请先保存文档。")?;
    if !path.is_file() {
        return Err("文件已移动或删除。".into());
    }
    window
        .opener()
        .reveal_item_in_dir(path)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_paths_and_nonportable_names() {
        let original = Path::new("notes/abc.md");
        for name in [
            "",
            "  ",
            "..",
            "../n.md",
            "x/y",
            "x\\y",
            "C:abc",
            "con.txt",
            "AUX",
            "lpt1.log",
            "foo.",
            "slides.pdf",
            "evil\0",
        ] {
            assert!(destination(original, name).is_err(), "{name}");
        }
        assert_eq!(
            destination(original, ".env").unwrap(),
            Path::new("notes/.env")
        );
    }
    #[test]
    fn never_clobbers_existing_sibling() {
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("a.md");
        let b = dir.path().join("b.md");
        std::fs::write(&a, "first").unwrap();
        std::fs::write(&b, "second").unwrap();
        assert!(exclusive_move(&a, &b).is_err());
        assert_eq!(std::fs::read_to_string(a).unwrap(), "first");
        assert_eq!(std::fs::read_to_string(b).unwrap(), "second");
    }
}
