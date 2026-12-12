import { expect, it } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execPath } from "node:process";

const read = (path) => readFileSync(path, "utf8");
it("keeps the installer URLs and the SHA-256 manifest aligned with release bundles", () => {
  const cwd = mkdtempSync(join(tmpdir(), "markpulse-release-"));
  const tag = "v" + JSON.parse(read("package.json")).version;
  const run = (...args) =>
    execFileSync(execPath, [resolve("scripts/release-assets.mjs"), ...args], {
      cwd,
      stdio: "pipe",
    });
  const mac = read("scripts/install.sh")
    .match(/asset="([^"]+)"/)[1]
    .replace("$tag", tag);
  const win = read("scripts/install.ps1")
    .match(/\$asset = "([^"]+)"/)[1]
    .replace("$tag", tag);
  try {
    mkdirSync(join(cwd, "src-tauri"));
    for (const name of ["package.json", "src-tauri/Cargo.toml", "src-tauri/tauri.conf.json"]) {
      copyFileSync(name, join(cwd, name));
    }
    expect(() => run("check", "v9999.0.0")).toThrow();
    for (const [target, formats] of [
      ["aarch64-apple-darwin", ["dmg"]],
      ["x86_64-apple-darwin", ["dmg"]],
      ["x86_64-pc-windows-msvc", ["nsis", "msi"]],
    ]) {
      for (const format of formats) {
        const dir = join(cwd, "src-tauri", "target", target, "release", "bundle", format);
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "sample." + (format === "nsis" ? "exe" : format)), target);
      }
      run("collect", tag, target);
    }
    run("manifest", tag);
    const out = join(cwd, "release-assets");
    const lines = read(join(out, "SHA256SUMS")).trim().split("\n");
    expect(lines).toHaveLength(4);
    for (const name of [
      mac.replace("$arch", "aarch64"),
      mac.replace("$arch", "x64"),
      win,
      "MarkPulse-" + tag + "-windows-x64.msi",
    ]) {
      const digest = createHash("sha256")
        .update(read(join(out, name)))
        .digest("hex");
      expect(lines).toContain(digest + "  " + name);
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
it("restricts secondary Windows registrations to OpenWithProgids", () => {
  const config = JSON.parse(read("src-tauri/tauri.conf.json"));
  const windows = JSON.parse(read("src-tauri/tauri.windows.conf.json"));
  const [markdown, ...secondary] = config.bundle.fileAssociations;
  expect(windows.bundle.fileAssociations).toEqual([markdown]);
  const hooks = read("src-tauri/windows/open-with.nsh");
  const wix = read("src-tauri/windows/open-with.wxs");
  for (const group of secondary) {
    expect(group.rank).toBe("Alternate");
    for (const ext of group.ext) {
      expect(hooks).toContain("." + ext + "\\OpenWithProgids");
      expect(wix).toContain("." + ext + "\\OpenWithProgids");
    }
  }
  for (const ext of ["js", "ts", "rs", "py", "go", "sh", "env", "sql", "css", "html", "diff"]) {
    expect(config.bundle.fileAssociations.flatMap((x) => x.ext)).not.toContain(ext);
  }
});

it("resolves latest from the public checksum manifest without a GitHub API quota", () => {
  for (const script of ["scripts/install.sh", "scripts/install.ps1"]) {
    const installer = read(script);
    expect(installer).toContain("/latest/download/SHA256SUMS");
    expect(installer).not.toContain("api.github.com");
    expect(installer).toContain("/download/$tag/");
    expect(installer).toContain("Missing or ambiguous version");
  }
});
