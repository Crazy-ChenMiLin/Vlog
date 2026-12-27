#!/usr/bin/env bash
# Schemathesis 运行时模糊测试（契约测试第 5 项：动态）
#
# 和 run.sh 的四项「静态」检查互补：
#   run.sh        读 openapi.json，不发请求，秒级，确定性
#   fuzz.sh       读 openapi.json，按 schema 生成大量边界值发真请求，分钟级
#
# 它管的是静态检查结构上看不到的东西：接口被打成 5xx、响应不符合 schema。
# 默认只测「公开、只读、无副作用」的几个 GET 接口（白名单见 FUZZ_PATHS），
# 不碰下单 / 反馈建 issue / RAG 流式回答这类会写数据或烧额度的接口。
#
# 用法：
#   bash test/contract/fuzz.sh                 # 默认：120 秒、positive、只查 5xx
#   bash test/contract/fuzz.sh --strict        # 有 failure 就返回 1（默认返回 0，只提示）
#   FUZZ_MAX_TIME=600 bash test/contract/fuzz.sh
#   FUZZ_BASE_URL=http://127.0.0.1:18080 bash test/contract/fuzz.sh
#   SKIP_FUZZ=1 git push                       # 临时跳过
#
# 前置：后端要起着（cd zhiguang_be && docker compose up -d），并装好
#   python -m pip install 'schemathesis==4.35.3'
# 后端没起 / 没装 schemathesis 时，默认「提示并跳过」，不会卡住本地 push。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SPEC="$ROOT/zhiguang_be/docs/API interface/openapi.json"
OUT="${FUZZ_OUTPUT_DIR:-$ROOT/.tmp/api-fuzz}"

BASE_URL="${FUZZ_BASE_URL:-http://127.0.0.1:18080}"
MAX_TIME="${FUZZ_MAX_TIME:-120}"
# Negative coverage can synthesize undefined HTTP methods; keep this job GET-only.
MODE="${FUZZ_MODE:-positive}"
if [ "$MODE" != positive ]; then
  echo '✗ 只读巡检只接受 FUZZ_MODE=positive；负向覆盖可能发送非 GET 请求。' >&2
  exit 2
fi

# 白名单：公开、GET、无副作用的接口（正则匹配 path）
# 过滤契约文件本身。Schemathesis 的多个 include 条件是 OR，不适合做安全边界。
DEFAULT_PATHS='^/api/v1/(comments|search|search/suggest|know-posts-bot/feed|know-posts-bot/channels|knowposts/feed)$'
PATHS="${FUZZ_PATHS:-$DEFAULT_PATHS}"
CHECKS="${FUZZ_CHECKS:-not_a_server_error}"

STRICT=0
REQUIRED=0
for arg in "$@"; do
  case "$arg" in
    --strict)   STRICT=1; REQUIRED=1 ;;
    --required) REQUIRED=1 ;;
    --soft)     STRICT=0; REQUIRED=0 ;;
    *) echo "未知参数：$arg（可用：--strict / --soft / --required）"; exit 2 ;;
  esac
done

if [ "${SKIP_FUZZ:-0}" = "1" ]; then
  echo "⚠ SKIP_FUZZ=1，跳过模糊测试"
  exit 0
fi

if [ ! -f "$SPEC" ]; then
  echo "✗ 找不到契约文件：$SPEC"
  exit 1
fi

# Windows 上通常是 python，Linux/macOS 是 python3
if command -v python3 >/dev/null 2>&1; then PY=python3; else PY=python; fi

run_st() {
  if command -v schemathesis >/dev/null 2>&1; then
    schemathesis "$@"
  else
    "$PY" -c 'from schemathesis.cli import schemathesis as s; s()' "$@"
  fi
}

if ! "$PY" -c "import schemathesis" >/dev/null 2>&1; then
  echo "⚠ 未安装 schemathesis，跳过。安装：$PY -m pip install 'schemathesis==4.35.3'"
  [ "$REQUIRED" = "1" ] && exit 1
  exit 0
fi

# 后端健康检查：/v3/api-docs 能打开就算活着
# 用 python 探活而不是 curl：Git Bash 里 curl 的 PATH 不保证有，且容易被 MSYS 改路径
if ! "$PY" -c "import sys,urllib.request; urllib.request.urlopen(sys.argv[1].rstrip('/')+'/v3/api-docs', timeout=5).read(1)" "$BASE_URL" >/dev/null 2>&1; then
  echo "⚠ $BASE_URL 不可访问（后端未启动），跳过模糊测试。"
  echo "   起后端：cd zhiguang_be && docker compose up -d"
  [ "$REQUIRED" = "1" ] && exit 1
  exit 0
fi

mkdir -p "$OUT"
echo "════ 契约模糊测试：Schemathesis（mode=$MODE，上限 ${MAX_TIME}s）════"
echo "   base : $BASE_URL"
echo "   paths: $PATHS"

extra_reports=()
if [ -n "${FUZZ_PRIVATE_HAR:-}" ]; then
  extra_reports+=(--report-har-path "$FUZZ_PRIVATE_HAR")
fi

filtered_spec=$(mktemp "$OUT/readonly.XXXXXX.json") || exit 2
trap 'rm -f -- "$filtered_spec"' EXIT
if ! "$PY" "$ROOT/test/contract/fuzz_followup.py" restrict-spec "$SPEC" "$filtered_spec" "$PATHS"; then
  echo '✗ 无法生成受限的只读契约。'
  exit 2
fi

run_st run "$filtered_spec" --url "$BASE_URL" \
  --max-redirects 0 \
  --generation-with-security-parameters false \
  --mode "$MODE" \
  --checks "$CHECKS" \
  --phases coverage,fuzzing \
  --max-time "$MAX_TIME" \
  --workers auto \
  --request-timeout 10 \
  --max-failures 20 \
  --report-junit-path "$OUT/junit.xml" \
  --report-html-path "$OUT/html" "${extra_reports[@]}" 2>&1 | tee "$OUT/run.log"
status="${PIPESTATUS[0]}"

# 白名单正则写错时，Schemathesis 也返回非 0，但这不是「发现 bug」，要区分开
if grep -q "No operations matched" "$OUT/run.log" 2>/dev/null; then
  echo
  echo "✗ 白名单没有匹配到任何接口，检查 FUZZ_PATHS 正则：$PATHS"
  exit 2
fi

if [ "$status" -ne 0 ]; then
  echo
  echo "✗ 模糊测试发现问题（5xx / 响应不符 schema）。报告：$OUT/html/index.html"
  if [ "$STRICT" = "1" ]; then
    exit 1
  fi
  echo "⚠ 当前非阻断模式，先记录，不拦 push。要阻断：bash test/contract/fuzz.sh --strict"
  exit 0
fi

echo "✅ 模糊测试通过"
