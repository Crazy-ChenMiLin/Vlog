#!/usr/bin/env bash
# 静态契约测试一键入口（本地 pre-push 与 CI 共用同一套，避免两处行为不一致）
#
# 4 项静态检查：
#   1. Spectral            规范质量（oas3-schema / operationId / tag / summary / 路径前缀）
#   2. 路由与 Swagger 注解  Controller 注解 ↔ openapi.json paths / tag / summary / description
#   3. openapi-typescript  生成类型是否最新 + 前端类型断言（tsc 里跑，这里只查生成物是否过期）
#   4. oasdiff             破坏性变更（有 oasdiff 用官方二进制，没有则用内置精简比较器）
#
# 用法：
#   bash test/contract/run.sh                 # 全量
#   bash test/contract/run.sh --baseline-ref origin/main
#   SKIP_CONTRACT=1 git push             # 临时整段跳过（不推荐）
# 退出码：0 全部通过；1 有失败
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTRACT="$ROOT/test/contract"
SPEC="$ROOT/zhiguang_be/docs/API interface/openapi.json"
GEN_TS="$ROOT/zhiguang_fe/src/types/generated/openapi.d.ts"
BASELINE_REF="HEAD"

while [ $# -gt 0 ]; do
  case "$1" in
    --baseline-ref) BASELINE_REF="$2"; shift 2 ;;
    *) echo "未知参数：$1"; exit 2 ;;
  esac
done

if [ "${SKIP_CONTRACT:-0}" = "1" ]; then
  echo "⚠ SKIP_CONTRACT=1，跳过静态契约检查"
  exit 0
fi

if [ ! -f "$SPEC" ]; then
  echo "✗ 找不到契约文件：$SPEC"
  exit 1
fi

# Windows 上通常只有 python；Linux/macOS 是 python3
if command -v python3 >/dev/null 2>&1; then PY=python3; else PY=python; fi

fail=0
step_fail() { echo "✗ $1"; fail=1; }

echo "════ 静态契约 1/4：Spectral 规范质量 ════"
if [ -d "$CONTRACT/node_modules" ]; then
  if ( cd "$CONTRACT" && npx --no-install spectral lint --ruleset .spectral.yaml "$SPEC" ); then
    echo "✅ Spectral 通过"
  else
    step_fail "Spectral 报错（见上方 details）"
  fi
else
  echo "⚠ contract/node_modules 未安装，跳过 Spectral（先执行：cd test/contract && npm install）"
fi

echo
echo "════ 静态契约 2/4：路由与 Swagger 注解对齐（代码 ↔ 契约）════"
if ! "$PY" "$CONTRACT/check_route_alignment.py" --spec "$SPEC"; then
  step_fail "路由与契约不一致"
fi
if ! "$PY" "$CONTRACT/check_swagger_annotations.py" --spec "$SPEC"; then
  step_fail "Swagger 注解缺失，或注解与契约快照不一致"
fi

echo
echo "════ 静态契约 3/4：生成类型是否最新 ════"
if [ -d "$CONTRACT/node_modules" ] && [ -f "$GEN_TS" ]; then
  # 契约路径含空格，openapi-typescript 会把空格编码成 %20 导致 ENOENT，
  # 所以先拷到无空格路径再生成。
  spec_plain="$ROOT/.contract-spec.json"
  cp "$SPEC" "$spec_plain"
  tmp="$ROOT/.contract-gen.d.ts"
  if ( cd "$CONTRACT" && npx --no-install openapi-typescript "$spec_plain" -o "$tmp" >/dev/null 2>&1 ); then
    if diff -q --strip-trailing-cr "$tmp" "$GEN_TS" >/dev/null 2>&1; then
      echo "✅ 生成类型与契约一致"
    else
      step_fail "zhiguang_fe/src/types/generated/openapi.d.ts 已过期"
      echo "   修法：cd contract && npm run gen:types && cp src/openapi.d.ts ../zhiguang_fe/src/types/generated/openapi.d.ts"
    fi
  else
    step_fail "openapi-typescript 生成失败（加 2>&1 单独跑一次看原因）"
  fi
  rm -f "$tmp" "$spec_plain"
else
  echo "⚠ 工具或生成文件不存在，跳过（先 cd test/contract && npm install）"
fi

echo
echo "════ 静态契约 4/4：破坏性变更（baseline=$BASELINE_REF）════"
if ! "$PY" "$CONTRACT/check_breaking_changes.py" --baseline-ref "$BASELINE_REF" --current "$SPEC"; then
  step_fail "存在破坏性变更"
fi

echo
if [ "$fail" -ne 0 ]; then
  echo "✗ 静态契约检查未通过。修好再推；临时跳过：SKIP_CONTRACT=1 git push（不推荐）"
  exit 1
fi
echo "✅ 静态契约检查全部通过"
