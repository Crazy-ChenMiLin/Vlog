#!/usr/bin/env bash
set -euo pipefail

DIST_DIR="${1:-zhiguang_fe/zhiguang_fe-main/dist}"
INDEXNOW_KEY="8f4c2a9d6e1b7035c4a8e2f19d6b3057"

for f in \
  "$DIST_DIR/index.html" \
  "$DIST_DIR/robots.txt" \
  "$DIST_DIR/favicon.ico" \
  "$DIST_DIR/favicon-48x48.png" \
  "$DIST_DIR/favicon-192x192.png" \
  "$DIST_DIR/apple-touch-icon.png" \
  "$DIST_DIR/${INDEXNOW_KEY}.txt"; do
  if [[ ! -s "$f" ]]; then
    echo "::error::缺少必需的 GEO/SEO 构建产物：$f" >&2
    exit 1
  fi
done

python3 - "$DIST_DIR/index.html" "$DIST_DIR/robots.txt" <<'PY'
import json, re, sys
from pathlib import Path

html = Path(sys.argv[1]).read_text(encoding="utf-8")
robots = Path(sys.argv[2]).read_text(encoding="utf-8")

for needle in [
    'name="description"',
    'rel="canonical"',
    'href="/favicon.ico"',
    'href="/favicon-48x48.png"',
    'llms.txt',
    'id="zhiguang-site-jsonld"',
]:
    assert needle in html, f"index.html 缺少 {needle}"

m = re.search(r'<script[^>]+id="zhiguang-site-jsonld"[^>]*>(.*?)</script>', html, re.S)
assert m, "index.html 缺少 zhiguang-site-jsonld 内容"
data = json.loads(m.group(1))
types = {item.get("@type") for item in data.get("@graph", [])}
assert {"WebSite", "Organization"}.issubset(types), f"JSON-LD 缺少 WebSite/Organization: {types}"

assert "Sitemap: https://web.chenmilin.xyz/sitemap.xml" in robots, "robots.txt 缺少 Sitemap 声明"
assert "OAI-SearchBot" in robots and "Bingbot" in robots, "robots.txt 缺少主流爬虫放行"

print("Frontend GEO dist check passed.")
PY
