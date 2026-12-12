#!/usr/bin/env bash
# Run with bash 3.2+ on macOS. VERSION may be set to a stable tag such as v0.1.0.
set -euo pipefail

fail() { printf 'MarkPulse: %s\n' "$*" >&2; exit 1; }
download() { curl -fsSL --proto '=https' --proto-redir '=https' --retry 2 -o "$2" "$1"; }

cleanup() {
  if [[ -n "$stage" ]]; then
    if [[ -e "$stage/previous.app" && ! -e "$dest" ]]; then
      mv "$stage/previous.app" "$dest" || return
    fi
    rm -rf -- "$stage"
  fi
  if [[ -n "$mount" && -d "$mount" ]] && ! hdiutil detach "$mount" -quiet; then
    printf 'Please eject %s manually.\n' "$mount" >&2
    return
  fi
  rm -rf -- "$work"
}

bundle_id() {
  /usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$1/Contents/Info.plist"
}

install_markpulse() {
  [[ "$(uname -s)" == Darwin ]] || fail "macOS is required."
  local arch tag base asset hash actual app version parent
  case "$(uname -m)" in
    arm64|aarch64) arch=aarch64 ;;
    x86_64)
      arch=x64
      if [[ "$(sysctl -in sysctl.proc_translated 2>/dev/null || true)" == 1 ]]; then arch=aarch64; fi ;;
    *) fail "Unsupported CPU." ;;
  esac

  work=$(mktemp -d "${TMPDIR:-/tmp}/markpulse.XXXXXXXX")
  stage='' mount='' dest=''
  trap cleanup EXIT
  trap 'exit 1' HUP INT TERM
  base=https://github.com/LovelyYuumi/MarkPulse/releases
  tag=${VERSION:-}
  if [[ -z "$tag" ]]; then
    # Resolve latest exactly once. Pin the binary URL to this manifest's version.
    download "$base/latest/download/SHA256SUMS" "$work/SHA256SUMS" || fail "Cannot download the latest release manifest."
    tag=$(sed -nE "s/^[a-f0-9]{64}  MarkPulse-(v[0-9]+[.][0-9]+[.][0-9]+)-macos-$arch[.]dmg$/\\1/p" "$work/SHA256SUMS")
    [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Missing or ambiguous version in the release manifest."
  else
    [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail "Expected VERSION=vX.Y.Z."
    download "$base/download/$tag/SHA256SUMS" "$work/SHA256SUMS"
  fi
  asset="MarkPulse-$tag-macos-$arch.dmg"
  printf 'Downloading %s ...\n' "$asset"
  download "$base/download/$tag/$asset" "$work/$asset"
  hash=$(awk -v name="$asset" '$2 == name {print $1}' "$work/SHA256SUMS")
  actual=$(shasum -a 256 "$work/$asset" | awk '{print $1}')
  [[ "$hash" =~ ^[a-f0-9]{64}$ && "$hash" == "$actual" ]] || fail "SHA-256 verification failed."

  hdiutil attach "$work/$asset" -readonly -nobrowse -noautoopen -mountpoint "$work/volume" -quiet
  mount="$work/volume"
  app="$mount/MarkPulse.app"
  [[ -d "$app" && ! -L "$app" && -x "$app/Contents/MacOS/markpulse" ]] || fail "Invalid app bundle."
  [[ "$(bundle_id "$app")" == io.github.lovelyyuumi.markpulse ]] || fail "Unexpected bundle identifier."
  version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")
  [[ "v$version" == "$tag" ]] || fail "Version mismatch."

  parent=/Applications
  if [[ ! -w "$parent" || ( -d "$parent/MarkPulse.app" && ! -w "$parent/MarkPulse.app" ) ]] ||
     ! stage=$(mktemp -d "$parent/.markpulse.XXXXXXXX" 2>/dev/null); then
    parent="$HOME/Applications"
    mkdir -p "$parent"
    stage=$(mktemp -d "$parent/.markpulse.XXXXXXXX")
  fi
  dest="$parent/MarkPulse.app"
  [[ ! -L "$dest" ]] || fail "Refusing to replace a symlink."
  if [[ -e "$dest" ]]; then
    [[ "$(bundle_id "$dest")" == io.github.lovelyyuumi.markpulse ]] || fail "A different app exists at $dest."
    if pgrep -x markpulse >/dev/null; then fail "Quit MarkPulse before updating."; fi
  fi
  ditto "$app" "$stage/MarkPulse.app"
  # Clear extended attributes only on this verified copy. Do not follow symlinks.
  xattr -cr -s "$stage/MarkPulse.app"
  if [[ -e "$dest" ]]; then mv "$dest" "$stage/previous.app"; fi
  mv "$stage/MarkPulse.app" "$dest"
  printf 'Installed MarkPulse %s at %s\n' "$tag" "$dest"
}

install_markpulse
