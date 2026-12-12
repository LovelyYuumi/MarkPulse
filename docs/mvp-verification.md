# Desktop preview verification

## Tested during initial development

- macOS on Apple Silicon with a packaged WKWebView application. Opening a test file through Launch Services during cold startup reached the rendered document. The file name contained Chinese characters, spaces and a hash sign.
- Opening two documents with MarkPulse running produced two tabs. Opening the first document again while another window was active returned focus to its original window and tab.
- Source editing, saving a disposable file and returning to reading mode. The saved text was checked on disk.
- Moving an unsaved draft to a second window, closing its tab and checking the save, discard and cancel choices.
- Windows x64 GNU target checked and cross-compiled from macOS with LLVM-MinGW. The executable imports WebView2Loader.dll. Keep it next to the executable for portable testing.

## To verify on the target operating systems

Use disposable copies of [first.md](../tests/fixtures/first.md). Do not change the default file handler on a shared machine.

1. Build and install a signed or local test package. On Windows, test NSIS and MSI separately. Check that the application is offered for all four supported extensions. Choose it through the system UI on a test profile.
2. Double-click a file with the app closed. Repeat with it running, then repeat with the original window minimized. Verify only one editable copy is open.
3. Drag files to the window and, on macOS, to the Dock. Check Unicode, mixed case and spaced file names.
4. Edit a file, move it to a different window, undo and redo. Check Save As, cancellation and a destination already open in the other window.
5. Modify the same file externally, then try to save the local buffer. The external file must survive. Close a dirty document and test all three dialog actions.
6. Uninstall the package and verify that unrelated associations were left intact.

No native Windows runtime, installer registration, Intel Mac or startup latency result is implied by the cross-build.
