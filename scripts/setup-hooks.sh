#!/usr/bin/env bash
# 启用仓库自带的 git hooks（pre-push 会跑后端测试）
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
git config core.hooksPath .githooks
echo "✓ 已启用 .githooks（pre-push 跑测试）"
echo "  跳过单次：git push --no-verify"
