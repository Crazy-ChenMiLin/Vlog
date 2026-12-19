#!/usr/bin/env bash
set -euo pipefail

SITE_URL="${SITE_URL:-https://web.chenmilin.xyz}"
INDEXNOW_KEY="${INDEXNOW_KEY:-8f4c2a9d6e1b7035c4a8e2f19d6b3057}"

python3 - "$SITE_URL" "$INDEXNOW_KEY" <<'PY'
import concurrent.futures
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

def fetch_map(tasks):
    """并发抓取；任一失败会向上抛错。tasks: [(name, url, ua)] -> {name: (code, ct, body)}"""
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(8, len(tasks))) as pool:
        futures = {pool.submit(fetch, url, ua): name for name, url, ua in tasks}
        for fut in concurrent.futures.as_completed(futures):
            results[futures[fut]] = fut.result()
    return results

# 1) 第一轮并行：首页、静态 GEO/SEO 资源、Sitemap、LLMs.txt
static_paths = [
    ("robots", "/robots.txt", "text/plain"),
    ("favicon", "/favicon.ico", "image/"),
    ("favicon48", "/favicon-48x48.png", "image/png"),
    ("keyfile", f"/{key}.txt", "text/plain"),
]
first = fetch_map(
    [("home", f"{site}/", "Mozilla/5.0")]
    + [(name, f"{site}{path}", "Mozilla/5.0") for name, path, _ in static_paths]
    + [("sitemap", f"{site}/sitemap.xml", "Mozilla/5.0"), ("llms", f"{site}/llms.txt", "Mozilla/5.0")]
)

# 2) 首页 meta + JSON-LD + favicons
code, ct, html = first["home"]
assert code == 200 and "text/html" in ct, f"home failed: {code} {ct}"
for needle in ['name="description"', "favicon.ico", "favicon-48x48.png", "zhiguang-site-jsonld"]:
    assert needle in html, f"live home HTML missing {needle}"

# 3) 静态 GEO/SEO 资源（不能回退成 text/html）
for name, path, expected_ct in static_paths:
    code, ct, body = first[name]
    assert code == 200 and expected_ct in ct, f"{path} unexpected: {code} {ct}"
    if name == "keyfile":
        assert body.strip() == key, f"IndexNow key file mismatch: {body!r}"

# 4) 动态 Sitemap + LLMs.txt
code, ct, sitemap = first["sitemap"]
assert code == 200 and "xml" in ct, f"sitemap.xml failed: {code} {ct}"
post_matches = re.findall(r"<loc>(https?://[^<]+/post/(\d+))</loc>", sitemap)
assert post_matches, "sitemap.xml contains no /post/<id> URLs"

code, ct, llms = first["llms"]
assert code == 200 and "text/plain" in ct and llms.startswith("# 知光"), f"llms.txt failed: {code} {ct}"

# 5) 文章页：Markdown 孪生 + 浏览器 SPA + Bot SSR，以及 IndexNow ping 并行执行
first_url, first_id = post_matches[0]
host = re.sub(r"^https?://", "", site).split("/")[0]
url_list = [f"{site}/"] + [u for u, _ in post_matches[:20]]
payload = json.dumps({
    "host": host,
    "key": key,
    "keyLocation": f"{site}/{key}.txt",
    "urlList": url_list,
})

def indexnow_ping():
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
        return f"IndexNow ping HTTP {status.strip()} ({len(url_list)} URLs): {resp_body.strip()[:120]}"
    return f"::warning::IndexNow ping skipped due to network error: {p.stderr.strip()}"

second_tasks = [
    ("markdown", f"{site}/api/v1/geo/posts/{first_id}.md", "Mozilla/5.0"),
    ("spa", first_url, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0"),
    ("googlebot", first_url, "Googlebot/2.1"),
    ("oai", first_url, "OAI-SearchBot/1.0"),
]
with concurrent.futures.ThreadPoolExecutor(max_workers=len(second_tasks) + 1) as pool:
    ping_future = pool.submit(indexnow_ping)
    futures = {}
    results = {}
    for name, url, ua in second_tasks:
        futures[pool.submit(fetch, url, ua)] = name
    for fut in concurrent.futures.as_completed(futures):
        results[futures[fut]] = fut.result()
    second = results
    ping_line = ping_future.result()

code, ct, md = second["markdown"]
assert code == 200 and "text/markdown" in ct and md.startswith("---"), f"markdown endpoint failed: {code} {ct}"

code, ct, spa = second["spa"]
assert code == 200 and '<div id="root">' in spa, f"browser SPA failed for {first_url}"

for bot, name in [("Googlebot/2.1", "googlebot"), ("OAI-SearchBot/1.0", "oai")]:
    code, ct, ssr = second[name]
    assert code == 200 and "<article>" in ssr and "TechArticle" in ssr, f"bot SSR failed ({bot}): {code} {ct}"

print(f"Post-deploy GEO smoke check passed ({len(post_matches)} posts indexed, verified post #{first_id}).")
print(ping_line)
PY
