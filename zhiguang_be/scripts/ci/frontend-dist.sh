#!/usr/bin/env bash
# 自托管 runner 本地准备前端构建产物（替代 GitHub artifact 跨 runner 传输）：
# - 复用 zhiguang_fe/node_modules（按 package-lock.json 树哈希校验）
# - 复用 zhiguang_fe/dist（按 zhiguang_fe 目录树哈希校验）
set -euo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$REPO_ROOT/zhiguang_fe"

LOCK_TREE="$(git rev-parse HEAD:zhiguang_fe/package-lock.json 2>/dev/null || echo none)"
if [ ! -x node_modules/.bin/vite ] || [ "$(cat node_modules/.lock-tree 2>/dev/null || true)" != "$LOCK_TREE" ]; then
  echo "安装前端依赖（缓存未命中或 package-lock 变化）"
  npm install --prefer-offline --no-audit --no-fund
  printf '%s\n' "$LOCK_TREE" > node_modules/.lock-tree
else
  echo "Reuse cached zhiguang_fe/node_modules"
fi

FE_TREE="$(git rev-parse HEAD:zhiguang_fe 2>/dev/null || echo none)"
export VITE_NATIVE_DSH_ENTRY_ENABLED="${VITE_NATIVE_DSH_ENTRY_ENABLED:-false}"
case "$VITE_NATIVE_DSH_ENTRY_ENABLED" in true|false) ;; *) echo 'Invalid native DSH frontend flag' >&2; exit 1 ;; esac
FE_BUILD_KEY="$FE_TREE:native-dsh=$VITE_NATIVE_DSH_ENTRY_ENABLED"
if [ ! -f dist/index.html ] || [ "$(cat dist/.fe-tree 2>/dev/null || true)" != "$FE_BUILD_KEY" ]; then
  echo "构建前端 dist（源码变化或缓存不存在）"
  npm run build
  printf '%s\n' "$FE_BUILD_KEY" > dist/.fe-tree
else
  echo "Reuse cached zhiguang_fe/dist"
fi
