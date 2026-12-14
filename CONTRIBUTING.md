# Contributing to MarkPulse

Read the [setup guide](README.en.md#local-development) and [design notes](docs/architecture.zh-CN.md). The project focuses on opening, reading and editing local Markdown files. For a new feature or theme, describe the intended workflow in an issue before making broad changes.

## Local checks

Use pnpm with the committed lockfile and a stable Rust toolchain with rustfmt and Clippy.

```sh
pnpm format:check
pnpm lint
pnpm check
pnpm test
pnpm build
cd src-tauri
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
```

For file-handling changes, use disposable fixtures to cover UTF-8 BOM, LF, CRLF, paths with spaces and Unicode, external changes and failed saves. Test unsaved edits when moving tabs and closing windows. Check app associations in a packaged build and report the platforms you actually tested.

## Pull requests

- Keep changes focused. Include a short description, test results and any remaining platform gaps.
- Include before and after images for UI changes. Check keyboard focus and text contrast.
- Never include tokens, signing material, unrelated local paths or private documents in reports.
- Contributions are distributed under the [MIT license](LICENSE).

## Release checks

Run `src-tauri/target/release/examples/reader_bench --diagram-perf` after building the bundled reader benchmark to exercise 36 charts. It checks node identities, offscreen refresh, scroll stability, zoom and split editing. Compare frame intervals on the same machine.

See the [benchmark and platform coverage](docs/stage4-verification.md). Main builds retain a verified installer set for seven days. Tag the same commit after the three desktop jobs and manifest check succeed. If artifacts expire, rerun CI on the same main revision first. The Release workflow verifies the version and hashes again. Run **Test published installers** after publication to exercise the latest and pinned installers on fresh hosted machines.

To audit an existing release while the package version still matches and CI artifacts are retained, run **Release** manually from main with the published tag as `verify_tag`. It resolves the tag commit, finds its successful main build, checks the manifest and compares each public file with the verified build. Only a version tag push can publish files.
