import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [task, tag, target] = process.argv.slice(2);
const version = JSON.parse(readFileSync("package.json", "utf8")).version;
const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const cargo = readFileSync("src-tauri/Cargo.toml", "utf8").match(/^version\s*=\s*"([^"]+)"/m)?.[1];
if (
  !/^v\d+\.\d+\.\d+$/.test(tag) ||
  tag !== "v" + version ||
  config.version !== version ||
  cargo !== version
) {
  throw new Error("Tag, package.json, tauri.conf.json and Cargo.toml must match");
}

const prefix = "MarkPulse-" + tag;
const assets = {
  "aarch64-apple-darwin": [["dmg", ".dmg", prefix + "-macos-aarch64.dmg"]],
  "x86_64-apple-darwin": [["dmg", ".dmg", prefix + "-macos-x64.dmg"]],
  "x86_64-pc-windows-msvc": [
    ["nsis", ".exe", prefix + "-windows-x64-setup.exe"],
    ["msi", ".msi", prefix + "-windows-x64.msi"],
  ],
};
const out = "release-assets";
const platforms = {
  "darwin-aarch64": prefix + "-macos-aarch64.app.tar.gz",
  "darwin-x86_64": prefix + "-macos-x64.app.tar.gz",
  "windows-x86_64-nsis": prefix + "-windows-x64-setup.exe",
  "windows-x86_64-msi": prefix + "-windows-x64.msi",
};
function metadata() {
  const entries = {};
  for (const [key, name] of Object.entries(platforms)) {
    const signature = readFileSync(join(out, name + ".sig"), "utf8").trim();
    const comment = Buffer.from(signature, "base64")
      .toString("utf8")
      .split(/\r?\n/)[2]
      ?.split("\t");
    if (!comment?.includes("version:" + version) || !comment.includes("file:" + name))
      throw Error("Invalid signature metadata for " + name);
    entries[key] = {
      url: "https://github.com/LovelyYuumi/MarkPulse/releases/download/" + tag + "/" + name,
      signature,
    };
  }
  return JSON.stringify({ version, platforms: entries }, null, 2) + "\n";
}
if (task === "collect") {
  mkdirSync(out, { recursive: true });
  for (const [directory, suffix, asset] of assets[target]) {
    const folder = join("src-tauri", "target", target, "release", "bundle", directory);
    const matches = readdirSync(folder).filter((name) => name.endsWith(suffix));
    if (matches.length !== 1) throw new Error("Expected one installer in " + folder);
    copyFileSync(join(folder, matches[0]), join(out, asset));
  }
  if (target.endsWith("apple-darwin")) {
    const bundle = join("src-tauri", "target", target, "release", "bundle", "macos");
    const file = platforms[target.startsWith("aarch64") ? "darwin-aarch64" : "darwin-x86_64"];
    execFileSync("tar", ["-czf", join(out, file), "-C", bundle, "MarkPulse.app"], {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
    });
  }
} else if (task === "manifest") {
  const names = Object.values(assets)
    .flat()
    .map(([, , name]) => name)
    .sort();
  for (const file of Object.values(platforms)) {
    if (!names.includes(file)) names.push(file);
    names.push(file + ".sig");
  }
  const json = metadata();
  const path = join(out, "latest.json");
  if (readdirSync(out).includes("latest.json") && readFileSync(path, "utf8") !== json)
    throw Error("Changed update manifest");
  writeFileSync(path, json);
  names.push("latest.json");
  names.sort();
  if (readdirSync(out).sort().join("\n") !== names.join("\n"))
    throw new Error("Unexpected release files");
  const lines = names.map((name) => {
    const file = readFileSync(join(out, name));
    if (file.length === 0 || file.length >= 20_000_000)
      throw new Error("Check installer size for " + name);
    return createHash("sha256").update(file).digest("hex") + "  " + name;
  });
  writeFileSync(join(out, "SHA256SUMS"), lines.join("\n") + "\n");
} else if (task !== "check") {
  throw new Error("Expected check, collect or manifest");
}
