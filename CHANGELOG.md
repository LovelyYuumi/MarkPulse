# Changelog

## 0.1.6 · 2026-12-15

- Highlight the current match and other results independently of input focus in reading, source, split and text-based PDF views.
- Keep the text search bar clear of the document. Respect IME composition, handle literal braces, refresh highlights after preview changes and limit drawing on repetitive documents.
- Carry the selected occurrence into Replace. Ask the reader to choose a source match if Markdown formatting prevents an exact match.
- Exercise search navigation and highlight cleanup in the bundled macOS and Windows WebViews during CI.

## 0.1.5 · 2026-12-14

- Download stable updates in the background, verify the signed version and platform, retry or cancel a download and schedule installation.
- Check every document window before upgrading and restore saved file tabs and positions when reading history is enabled.
- Sign macOS archives and both Windows installer formats and verify them during CI. Users upgrading from 0.1.4 or earlier must install this release manually.

## 0.1.4 · 2026-12-14

- Added theme-aware Mermaid styling, per-chart source and collapse controls, diagram navigation and line-aware error recovery.
- Added pan, zoom, minimap, node search, direct flowchart relations and independent snapshot windows. The viewer also handles local images and formulas.
- Added PNG clipboard output, SVG copying, image export and static diagram rendering for HTML/PDF.
- Route eligible flowcharts orthogonally with space for edge labels and group titles.
- Distinguished flowchart branches and sequence senders. Refresh nearby diagrams first when switching themes.
- Added a bundled WebView diagram check for macOS and Windows.

## 0.1.3 · 2026-12-14

- Added searchable, date-grouped history with file pins, progress, PDF page counts and relocation. Open it with Cmd/Ctrl+Shift+H.
- Migrated the previous recent list. Added pause, retention periods, explicit clearing and optional Dock or Jump List entries.
- Added daily stable-release checks, manual checks and version-specific reminders. Installation stays under user control.

## 0.1.2 · 2026-12-14

- Align the source caret to reading selections and search hits, keep queries per tab and follow the active heading.
- Disambiguate file names, switch across windows, pin and reorder tabs, and follow relative document links.
- Resume reading from recent files or closed tabs. Clear or disable local history in Settings.
- Added focus mode, typography controls, responsive shortcuts and theme-aware hints.
- Added PDF rotation, pinch zoom, bookmarks and single, continuous and two-page layouts.

- Read local PDFs using a lazy-loaded viewer with thumbnails, page navigation, zoom, search and selectable text.
- Added a per-tab white sheet for Markdown reading and restored title bar double-click to maximize and restore.

## 0.1.0 · 2026-12-12

### Added

- Reveal a file in Finder or Explorer, copy its path and rename it without discarding edits.
- Export an offline HTML document or native PDF with embedded images, equations and diagrams.
- Large split previews parse in a worker when available. The editor reuses unchanged text during edits.

- Source-line synchronized split view, outline, frontmatter, KaTeX, Mermaid and local image insertion.
- Structured JSON/JSONC and CSV/TSV readers, text search, replacement and command palette.
- Ten themes with a live gallery, optional effects, favorites and system appearance.
- Native tray controls, global shortcut recording, settings and file change monitoring.
- UTF-8 text support for logs, code, configuration files, CSV/TSV, JSON/JSONC and arbitrary text extensions. Non-Markdown content stays literal.
- On-demand editor languages, a four-choice open dialog, large-file confirmation and binary protection for Save As.
- Simplified Chinese as the default README, English documentation, macOS and Windows installation scripts and a version-tag release workflow.
- Tauri 2 desktop shell with file associations for Markdown documents on macOS and Windows.
- File routing across tabs and windows, including transfer of unsaved drafts.
- Paper White reading view with highlighted code, tables, task lists and footnotes.
- CodeMirror 6 source editing and native file pickers.
- UTF-8 saves, disk change checks and confirmation before closing modified documents.

### Known limits

- Full interactive testing on Windows and physical Intel Macs remains open.
- Images must be inside the document directory. Remote images, raw HTML and active content are disabled.
- Installers lack publisher signatures and Apple notarization.
