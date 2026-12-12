# Changelog

## Unreleased

### Added

- Tauri 2 desktop shell with file associations for Markdown documents on macOS and Windows.
- File routing across tabs and windows, including transfer of unsaved drafts.
- Paper White reading view with highlighted code, tables, task lists and footnotes.
- CodeMirror 6 source editing and native file pickers.
- UTF-8 saves, disk change checks and confirmation before closing modified documents.

### Known limits

- A change on disk is detected when saving. Automatic reloading and conflict resolution are planned.
- Images must be inside the document directory. Remote images, raw HTML and active content are disabled.
- This development preview has no signed installers or release tags.
