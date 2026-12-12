use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;

pub type Result<T> = std::result::Result<T, String>;
pub const EXTENSIONS: &[&str] = &["md", "markdown", "mdown", "mkd"];
pub fn markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|v| v.to_str())
        .is_some_and(|v| EXTENSIONS.contains(&v.to_ascii_lowercase().as_str()))
}

pub fn canonical(path: &Path) -> Result<PathBuf> {
    if !markdown(path) {
        return Err("请选择 Markdown 文件".into());
    }
    let resolved = dunce::canonicalize(path).map_err(|e| e.to_string())?;
    if !resolved.is_file() || !markdown(&resolved) {
        return Err("目标不是 Markdown 文件".into());
    }
    Ok(resolved)
}

pub fn same(a: &Path, b: &Path) -> bool {
    a == b || same_file::is_same_file(a, b).unwrap_or(false)
}

#[derive(Clone, Debug, Serialize)]
pub struct FileInfo {
    pub path: PathBuf,
    pub text: String,
    pub bom: bool,
    pub crlf: bool,
    #[serde(skip)]
    digest: [u8; 32],
    #[serde(skip)]
    separators: Vec<bool>,
}

impl FileInfo {
    fn decode(path: PathBuf, bytes: &[u8]) -> Result<Self> {
        let raw =
            std::str::from_utf8(bytes).map_err(|_| "文件不是有效的 UTF-8，已阻止有损编辑。")?;
        if raw.contains('\0') {
            return Err("无法编辑二进制文件".into());
        }
        let bom = raw.starts_with('\u{feff}');
        let raw = raw.strip_prefix('\u{feff}').unwrap_or(raw);
        let separators: Vec<_> = raw
            .split_inclusive('\n')
            .filter(|s| s.ends_with('\n'))
            .map(|s| s.ends_with("\r\n"))
            .collect();
        let crlf = separators.first().copied().unwrap_or(cfg!(windows));
        Ok(Self {
            path,
            text: raw.replace("\r\n", "\n"),
            bom,
            crlf,
            separators,
            digest: Sha256::digest(bytes).into(),
        })
    }

    pub fn read(path: PathBuf) -> Result<Self> {
        let path = canonical(&path)?;
        let bytes = fs::read(&path).map_err(|e| e.to_string())?;
        Self::decode(path, &bytes)
    }

    // Keep the unchanged prefix and suffix, including their original line separators.
    fn encode(&self, text: &str) -> Vec<u8> {
        let mut out = String::with_capacity(text.len() + 3);
        if self.bom {
            out.push('\u{feff}');
        }
        let before: Vec<_> = self.text.split_inclusive('\n').collect();
        let after: Vec<_> = text.split_inclusive('\n').collect();
        let prefix = before
            .iter()
            .zip(&after)
            .take_while(|(a, b)| a == b)
            .count();
        let suffix = before[prefix..]
            .iter()
            .rev()
            .zip(after[prefix..].iter().rev())
            .take_while(|(a, b)| a == b)
            .count();
        for (idx, line) in after.iter().enumerate() {
            if let Some(body) = line.strip_suffix('\n') {
                out.push_str(body);
                let source = if idx >= after.len() - suffix {
                    before.len() - (after.len() - idx)
                } else {
                    idx
                };
                if self.separators.get(source).copied().unwrap_or(self.crlf) {
                    out.push('\r');
                }
                out.push('\n');
            } else {
                out.push_str(line);
            }
        }
        out.into_bytes()
    }
}

fn signature(path: &Path) -> Result<Option<[u8; 32]>> {
    match fs::read(path) {
        Ok(data) => Ok(Some(Sha256::digest(data).into())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[derive(Debug)]
pub struct Target {
    pub path: PathBuf,
    expected: Option<[u8; 32]>,
}
impl Target {
    pub fn prepare(path: &Path, original: Option<&FileInfo>) -> Result<Self> {
        if !markdown(path) {
            return Err("请选择 .md、.markdown、.mdown 或 .mkd 文件名".into());
        }
        let requested = path;
        let path = if path.try_exists().map_err(|e| e.to_string())? {
            canonical(path)?
        } else {
            dunce::canonicalize(path.parent().ok_or("无效目录")?)
                .map_err(|e| e.to_string())?
                .join(path.file_name().ok_or("文件名为空")?)
        };
        if original.is_some_and(|o| o.path == requested && o.path != path) {
            return Err("文件路径已被重定向，请另存为。".into());
        }
        let expected = match original.filter(|o| same(&o.path, &path)) {
            Some(info) => Some(info.digest),
            None => signature(&path)?,
        };
        Ok(Self { path, expected })
    }
    pub fn write(self, base: Option<&FileInfo>, text: &str) -> Result<FileInfo> {
        let path = self.path;
        let parent = path.parent().ok_or("无效目录")?;
        let bytes = match base {
            Some(info) => info.encode(text),
            None if cfg!(windows) => text.replace('\n', "\r\n").into_bytes(),
            None => text.as_bytes().to_vec(),
        };
        let next = FileInfo::decode(path.clone(), &bytes)?;
        let mut temp = NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
        if let Ok(meta) = fs::metadata(&path) {
            if meta.permissions().readonly() {
                return Err("文件只读，请另存为。".into());
            }
            #[cfg(unix)]
            {
                use std::os::unix::fs::MetadataExt;
                if meta.nlink() > 1 {
                    return Err("目标有多个硬链接，请另存为以保留链接。".into());
                }
            }
            temp.as_file()
                .set_permissions(meta.permissions())
                .map_err(|e| e.to_string())?;
        }
        temp.write_all(&bytes)
            .and_then(|_| temp.as_file().sync_all())
            .map_err(|e| e.to_string())?;
        if signature(&path)? != self.expected {
            return Err("磁盘文件已更改或移除，原文件未覆盖。请另存为后核对。".into());
        }
        if self.expected.is_some() {
            temp.persist(&path)
        } else {
            temp.persist_noclobber(&path)
        }
        .map_err(|e| e.error.to_string())?;
        Ok(next)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn encodings_roundtrip() {
        for source in ["", "\u{feff}中文\r\nhello\r\n", "abc\nxyz", "a\r\nb\nc\r\n"] {
            let doc = FileInfo::decode("x.md".into(), source.as_bytes()).unwrap();
            assert_eq!(doc.encode(&doc.text), source.as_bytes());
        }
        assert!(FileInfo::decode("x.md".into(), &[0xff]).is_err());
    }
    #[test]
    fn new_and_modified() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("测试 #1.MDOWN");
        let doc = Target::prepare(&p, None)
            .unwrap()
            .write(None, "abc")
            .unwrap();
        let next = Target::prepare(&p, Some(&doc))
            .unwrap()
            .write(Some(&doc), "new")
            .unwrap();
        assert_eq!(next.text, "new");
        assert_eq!(fs::read_to_string(p).unwrap(), "new");
    }
    #[test]
    fn no_silent_overwrite() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("文档.md");
        fs::write(&p, "one").unwrap();
        let doc = FileInfo::read(p.clone()).unwrap();
        fs::write(&p, "two").unwrap();
        assert!(Target::prepare(&p, Some(&doc))
            .unwrap()
            .write(Some(&doc), "three")
            .is_err());
        assert_eq!(fs::read_to_string(&p).unwrap(), "two");
        fs::remove_file(&p).unwrap();
        assert!(Target::prepare(&p, Some(&doc))
            .unwrap()
            .write(Some(&doc), "three")
            .is_err());
        assert!(!p.exists());
        let target = Target::prepare(&p, None).unwrap();
        fs::write(&p, "race").unwrap();
        assert!(target.write(None, "oops").is_err());
        assert_eq!(fs::read_to_string(p).unwrap(), "race");
    }
}
