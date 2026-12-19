#!/usr/bin/env bash
set -euo pipefail

version=v20.20.2
case "$(uname -m)" in
  x86_64) architecture=x64 ;;
  aarch64|arm64) architecture=arm64 ;;
  *) echo "Unsupported runner architecture: $(uname -m)" >&2; exit 1 ;;
esac

cache_root="${HOME:-/tmp}/.cache/zhiguang-node"
cache_dir="$cache_root/node-$version-linux-$architecture"
if [ -x "$cache_dir/bin/node" ]; then
  echo "Reuse cached Node $version: $cache_dir"
  "$cache_dir/bin/node" --version
  printf '%s\n' "$cache_dir/bin" >> "${GITHUB_PATH:?Set GITHUB_PATH}"
  exit 0
fi

download_dir="$(mktemp -d "${RUNNER_TEMP:?Set RUNNER_TEMP}/zhiguang-node.XXXXXX")"
archive="node-$version-linux-$architecture.tar.xz"
release_url="https://nodejs.org/dist/$version"
mirror_url="https://mirrors.tuna.tsinghua.edu.cn/nodejs-release/$version"

cd "$download_dir"
curl_options=(--fail --silent --show-error --location --connect-timeout 10)
curl "${curl_options[@]}" --max-time 20 --retry 2 --output SHASUMS256.txt "$release_url/SHASUMS256.txt"
awk -v archive="$archive" '$2 == archive {print}' SHASUMS256.txt > node.sha256
test -s node.sha256

if ! curl "${curl_options[@]}" --max-time 45 --output "$archive" "$mirror_url/$archive" ||
   ! sha256sum --check node.sha256; then
  curl "${curl_options[@]}" --max-time 90 --output "$archive" "$release_url/$archive"
  sha256sum --check node.sha256
fi
tar -xJf "$archive"

mkdir -p "$cache_root"
extracted="$download_dir/${archive%.tar.xz}"
if [ -d "$cache_dir" ]; then
  rm -rf "$extracted"
else
  mv "$extracted" "$cache_dir" 2>/dev/null || { rm -rf "$extracted"; [ -x "$cache_dir/bin/node" ] || { mkdir -p "$cache_dir"; tar -xJf "$archive" -C "$cache_dir" --strip-components=1; }; }
fi

bin="$cache_dir/bin"
"$bin/node" --version
printf '%s\n' "$bin" >> "${GITHUB_PATH:?Set GITHUB_PATH}"
