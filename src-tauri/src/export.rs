use crate::{
    files::Result,
    pdf,
    workspace::{lock, Workspace},
};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tauri::{Manager, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

fn validated_destination(mut dest: PathBuf, ext: &str) -> Result<PathBuf> {
    if dest.extension().is_none() {
        dest.set_extension(ext);
        if dest.exists() {
            return Err("目标已存在，请填写完整文件名以确认覆盖。".into());
        }
    }
    if !dest
        .extension()
        .is_some_and(|v| v.eq_ignore_ascii_case(ext))
    {
        return Err(format!("请使用 .{ext} 扩展名"));
    }
    if dest.symlink_metadata().is_ok_and(|m| !m.is_file()) {
        return Err("不能覆盖目录或符号链接。".into());
    }
    let parent =
        dunce::canonicalize(dest.parent().ok_or("无效导出目录")?).map_err(|e| e.to_string())?;
    Ok(parent.join(dest.file_name().ok_or("文件名为空")?))
}
fn fingerprint(path: &Path) -> Result<Option<[u8; 32]>> {
    use sha2::{Digest, Sha256};
    if !path.try_exists().map_err(|e| e.to_string())? {
        return Ok(None);
    }
    if !path
        .symlink_metadata()
        .map_err(|e| e.to_string())?
        .is_file()
    {
        return Err("导出路径已变化".into());
    }
    let mut digest = Sha256::new();
    let mut input = fs::File::open(path).map_err(|e| e.to_string())?;
    std::io::copy(&mut input, &mut digest).map_err(|e| e.to_string())?;
    Ok(Some(digest.finalize().into()))
}

#[tauri::command]
pub async fn export_document(
    window: WebviewWindow,
    state: State<'_, Workspace>,
    key: u64,
    format: String,
    html: String,
) -> Result<Option<PathBuf>> {
    let ext = match format.as_str() {
        "html" => "html",
        "pdf" => "pdf",
        _ => return Err("不支持的导出格式".into()),
    };
    let original = lock(&state.books).editable_path(window.label(), key)?;
    let mut picker = window
        .dialog()
        .file()
        .set_parent(&window)
        .add_filter(ext.to_ascii_uppercase(), &[ext]);
    if let Some(dir) = original.as_ref().and_then(|p| p.parent()) {
        picker = picker.set_directory(dir)
    }
    let stem = original
        .as_ref()
        .and_then(|p| p.file_stem())
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled");
    let suggested = if original
        .as_ref()
        .is_some_and(|p| p.extension().is_some_and(|s| s.eq_ignore_ascii_case(ext)))
    {
        format!("{stem}-export.{ext}")
    } else {
        format!("{stem}.{ext}")
    };
    let Some(path) = picker.set_file_name(suggested).blocking_save_file() else {
        return Ok(None);
    };
    let dest = validated_destination(path.into_path().map_err(|e| e.to_string())?, ext)?;
    if lock(&state.books).find(&dest).is_some() {
        return Err("不能覆盖已打开的文档，请换一个文件名。".into());
    }
    let before = fingerprint(&dest)?;
    let bytes = if ext == "pdf" {
        let tmp = tempfile::tempdir().map_err(|e| e.to_string())?;
        let path = tmp.path().join("document.pdf");
        pdf::print(window.app_handle(), html, &path)?;
        let bytes = fs::read(path).map_err(|e| e.to_string())?;
        if !bytes.starts_with(b"%PDF-") {
            return Err("打印引擎没有生成有效 PDF。".into());
        }
        bytes
    } else {
        html.into_bytes()
    };
    let mut output =
        tempfile::NamedTempFile::new_in(dest.parent().unwrap()).map_err(|e| e.to_string())?;
    output
        .write_all(&bytes)
        .and_then(|_| output.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    let registry = lock(&state.books);
    if registry.find(&dest).is_some() || fingerprint(&dest)? != before {
        return Err("目标已变化，导出已停止。".into());
    }
    if before.is_some() {
        output.persist(&dest)
    } else {
        output.persist_noclobber(&dest)
    }
    .map_err(|e| e.error.to_string())?;
    Ok(Some(dest))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn output_keeps_extension_and_existing_files() {
        let tmp = tempfile::tempdir().unwrap();
        let name = tmp.path().join("book");
        let path = validated_destination(name.clone(), "pdf").unwrap();
        assert_eq!(path.extension().unwrap(), "pdf");
        assert!(validated_destination(path.clone(), "html").is_err());
        fs::write(&path, b"pdf").unwrap();
        assert!(validated_destination(name, "pdf").is_err());
        assert!(fingerprint(&path).unwrap().is_some());
    }
}
