use objc2_app_kit::{NSPasteboard, NSPasteboardTypePNG};
use objc2_foundation::NSData;

pub fn write(board: &NSPasteboard, bytes: &[u8]) -> Result<(), String> {
    let image = NSData::with_bytes(bytes);
    board.clearContents();
    if board.setData_forType(Some(&image), unsafe { NSPasteboardTypePNG }) {
        Ok(())
    } else {
        Err("无法写入图片，请尝试保存 PNG。".into())
    }
}
