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

After a frontend build, run `cargo run --manifest-path src-tauri/Cargo.toml --release --locked --example reader_bench --features tauri/custom-protocol -- tests/fixtures/find.md --find` to verify focus, match navigation and cleanup in the bundled WebView. CI runs this check on macOS and Windows.

Run `src-tauri/target/release/examples/reader_bench --diagram-perf` after building the bundled reader benchmark to exercise 36 charts. It checks node identities, offscreen refresh, scroll stability, zoom and split editing. Compare frame intervals on the same machine.

See the [benchmark and platform coverage](docs/stage4-verification.md). Main builds retain a verified installer set for seven days. Tag the same commit after the three desktop jobs and manifest check succeed. If artifacts expire, rerun CI on the same main revision first. The Release workflow verifies the version and hashes again. Run **Test published installers** after publication to exercise the latest and pinned installers on fresh hosted machines.

To audit an existing release while the package version still matches and CI artifacts are retained, run **Release** manually from main with the published tag as `verify_tag`. It resolves the tag commit, finds its successful main build, checks the manifest and compares each public file with the verified build. Only a version tag push can publish files.

### Updater signing

The public verification key lives in the updater configuration. Only the main branch packaging step uses the repository secret `MARKPULSE_UPDATER_KEY`. Keep the matching private key backed up outside the checkout, never print it and never send it to pull requests. Forks publishing their own apps need their own key pair, application identifier and release URLs. Local builds, pull requests and tests do not need signing credentials. Losing the private key requires a manual trust transition for installed clients.

The signer binds the exact version and asset filename. CI runs the Tauri verifier on every package, checks tampering and tests installs in an isolated Mac bundle or disposable Windows runner. The manifest embeds signatures for darwin-aarch64, darwin-x86_64, windows-x86_64-nsis and windows-x86_64-msi. After publishing, run the update_smoke example with a platform and `--live` to verify that public download without installing it.
