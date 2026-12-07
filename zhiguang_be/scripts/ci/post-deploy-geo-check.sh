#!/usr/bin/env bash
set -euo pipefail

SITE_URL="${SITE_URL:-https://web.chenmilin.xyz}"
INDEXNOW_KEY="${INDEXNOW_KEY:-8f4c2a9d6e1b7035c4a8e2f19d6b3057}"

python3 - "$SITE_URL" "$INDEXNOW_KEY" <<'PY'
import json, re, subprocess, sys

site = sys.argv[1].rstrip("/")
key = sys.argv[2].strip()

def fetch(url, ua="Mozilla/5.0"):
    p = subprocess.run(
        ["curl", "-sS", "-m", "15", "-A", ua, "-w", "\n__CODE__%{http_code}__CT__%{content_type}", url],
        capture_output=True
    )
    if p.returncode != 0:
        raise RuntimeError(f"curl failed ({p.returncode}) for {url}: {p.stderr.decode('utf-8', 'ignore').strip()}")
    out = p.stdout.decode("utf-8", errors="ignore")
    body, meta = out.rsplit("\n__CODE__", 1)
    code, ct = meta.split("__CT__", 1)
    return int(code), ct.strip(), body

# 1) Home page meta + JSON-LD + favicons
code, ct, html = fetch(f"{site}/")
assert code == 200 and "text/html" in ct, f"home failed: {code} {ct}"
for needle in ['name="description"', "favicon.ico", "favicon-48x48.png", "zhiguang-site-jsonld"]:
    assert needle in html, f"live home HTML missing {needle}"

# 2) Static GEO/SEO assets (must NOT fall back to text/html)
for path, expected_ct in [
    ("/robots.txt", "text/plain"),
    ("/favicon.ico", "image/"),
    ("/favicon-48x48.png", "image/png"),
    (f"/{key}.txt", "text/plain"),
]:
    code, ct, body = fetch(f"{site}{path}")
    assert code == 200 and expected_ct in ct, f"{path} unexpected: {code} {ct}"
    if path == f"/{key}.txt":
        assert body.strip() == key, f"IndexNow key file mismatch: {body!r}"

# 3) Dynamic Sitemap + LLMs.txt
code, ct, sitemap = fetch(f"{site}/sitemap.xml")
assert code == 200 and "xml" in ct, f"sitemap.xml failed: {code} {ct}"
post_matches = re.findall(r"<loc>(https?://[^<]+/post/(\d+))</loc>", sitemap)
assert post_matches, "sitemap.xml contains no /post/<id> URLs"

code, ct, llms = fetch(f"{site}/llms.txt")
assert code == 200 and "text/plain" in ct and llms.startswith("# 知光"), f"llms.txt failed: {code} {ct}"

# 4) Post page: Browser SPA vs Bot SSR + Markdown twin
first_url, first_id = post_matches[0]
code, ct, md = fetch(f"{site}/api/v1/geo/posts/{first_id}.md")
assert code == 200 and "text/markdown" in ct and md.startswith("---"), f"markdown endpoint failed: {code} {ct}"

code, ct, spa = fetch(first_url, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0")
assert code == 200 and '<div id="root">' in spa, f"browser SPA failed for {first_url}"

for bot in ["Googlebot/2.1", "OAI-SearchBot/1.0"]:
    code, ct, ssr = fetch(first_url, bot)
    assert code == 200 and "<article>" in ssr and "TechArticle" in ssr, f"bot SSR failed ({bot}): {code} {ct}"

print(f"Post-deploy GEO smoke check passed ({len(post_matches)} posts indexed, verified post #{first_id}).")

# 5) Best-effort IndexNow ping (Bing / Yandex / ChatGPT Search)
host = re.sub(r"^https?://", "", site).split("/")[0]
url_list = [f"{site}/"] + [u for u, _ in post_matches[:20]]
payload = json.dumps({
    "host": host,
    "key": key,
    "keyLocation": f"{site}/{key}.txt",
    "urlList": url_list,
})
p = subprocess.run(
    [
        "curl", "-sS", "-m", "15", "-X", "POST",
        "-H", "Content-Type: application/json; charset=utf-8",
        "-d", payload,
        "-w", "\n__CODE__%{http_code}",
        "https://api.indexnow.org/indexnow",
    ],
    capture_output=True, text=True
)
if p.returncode == 0 and "__CODE__" in p.stdout:
    resp_body, status = p.stdout.rsplit("\n__CODE__", 1)
    print(f"IndexNow ping HTTP {status.strip()} ({len(url_list)} URLs): {resp_body.strip()[:120]}")
else:
    print(f"::warning::IndexNow ping skipped due to network error: {p.stderr.strip()}")
PY
