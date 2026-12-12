# Stage 3 verification

This preview targets macOS and Windows. Use copies of the [Markdown sample](../tests/fixtures/stage3.md) and disposable local files for interactive testing.

## Coverage

| Area | Verified | Remaining checks |
| --- | --- | --- |
| Apple Silicon | Packaged app opened four files. Frontmatter, inline and display math, Mermaid, the ten-theme gallery, split mode, outline navigation and command palette were visible in WKWebView. | Retest long-distance jumps with the final measurement correction. Check IME, clipboard images, physical drag and drop, tray and global keys in an interactive session. |
| Windows x64 | Rust target check, GNU cross-build and ZIP integrity. | Run on Windows with WebView2. Check real hotkey collisions, tray activation, file drops, DPI and installer associations. |
| Reader and editor | Vitest covers source ranges, interpolation, off-screen measurement correction, quoted CSV, JSONC preservation, formatting history, find and replace, language loading and keyboard bindings. | Profile very large tables and mixed 10,000-line documents. |
| Window interactions | Svelte DOM tests with simulated Tauri IPC exercise split switching, theme preview and cancellation, effect disposal, command search, shortcut verification, conflicts, image insertion and undo. | Simulated IPC does not verify an OS hotkey or a clipboard transfer. |
| File safety | Rust tests cover file ownership, atomic writes, strict UTF-8 handling, version checks, replacement detection and image storage. A native macOS directory notification was observed outside the filesystem sandbox. | Test removable volumes, interrupted network drives and external application save patterns. |
| Bundling | The entry module has no static imports of the editor, KaTeX, Mermaid or particle renderer. Two lazy Mermaid chunks exceed Vite’s 500 kB warning threshold. | Measure cold launch latency, idle CPU, GPU and memory, installer sizes and signed packages before publishing. |

## Reproducible checks

Run the commands in [CONTRIBUTING.md](../CONTRIBUTING.md). The UI suite uses jsdom with mocked native commands. Build a desktop app for the following additional checks.

1. Open Markdown and expand its metadata. Switch to split mode. Scroll each pane past a large image, a fenced block and a diagram. Reverse direction, change the divider and navigate with the outline.
2. Open a CSV containing a quoted newline. Find text in a horizontally distant column. Edit the quoted cell in split mode and confirm that both source lines still correspond to the same record.
3. Open JSONC containing comments and a large integer. Fold and expand it. Format and undo. Remove a delimiter and confirm that the error identifies a line and column.
4. Preview an animated theme and cancel. Apply a favorite. Toggle motion, reduce its strength, hide the window and reopen it. Confirm that switching back to Paper White removes the effect host.
5. Record a free global shortcut, press it twice to verify and use it from a second application. Check rejection of occupied keys and cancellation of a pending registration.
6. Modify a clean document externally, then repeat with unsaved edits. Keep the local text, change the disk file again and confirm that an earlier overwrite confirmation cannot silently replace the new version.
7. Paste and drop a picture into a Markdown editor. Confirm a unique file under assets/, the relative link, undo and retention of the file on disk.
