#!/usr/bin/env python3
"""用 Git Data API 一次性提交多个文档文件（不依赖 git / node）。

环境变量：
  GITHUB_TOKEN        必填
  GITHUB_REPOSITORY   必填，如 owner/repo
  GITHUB_REF_NAME     可选，默认 main
  DOCS_FILES          必填，"仓库路径=本地路径" 逗号分隔
"""
import base64
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

TOKEN = os.environ.get("GITHUB_TOKEN")
REPO_FULL = os.environ.get("GITHUB_REPOSITORY")
BRANCH = os.environ.get("GITHUB_REF_NAME", "main")
FILES = [chunk for chunk in os.environ.get("DOCS_FILES", "").split(",") if chunk.strip()]
MESSAGE = "docs(auto): 同步 API 文档 [skip ci]"
MAX_BYTES = 2 * 1024 * 1024

if not TOKEN or not REPO_FULL or not FILES:
    print("缺少 GITHUB_TOKEN / GITHUB_REPOSITORY / DOCS_FILES", file=sys.stderr)
    sys.exit(1)

OWNER, REPO = REPO_FULL.split("/")
API = "https://api.github.com"


def call(path, method="GET", payload=None):
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(
        API + path,
        data=data,
        method=method,
        headers={
            "Authorization": f"Bearer {TOKEN}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "zhiguang-docs-bot",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            body = resp.read().decode()
            return json.loads(body) if body else None
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode()[:200]
        if exc.code == 404:
            return None
        raise SystemExit(f"{path} -> HTTP {exc.code} {detail}")


def allowed(repo_path):
    return (
        repo_path.startswith("docs/")
        or repo_path.startswith("zhiguang_be/docs/")
        # 前端契约快照也是流水线产物（禁止手改），Docs 任务需要提交它
        or repo_path == "zhiguang_fe/public/openapi.json"
        # 前端类型同样由 spec 派生（禁止手改）。spec 与类型必须出自同一次提交，
        # 否则 main 会带着「类型过期」的脏状态，挡住下一个正常 push。
        or repo_path == "zhiguang_fe/src/types/generated/openapi.d.ts"
    )


ref = call(f"/repos/{OWNER}/{REPO}/git/ref/heads/{BRANCH}")
head_sha = ref["object"]["sha"]
head_commit = call(f"/repos/{OWNER}/{REPO}/git/commits/{head_sha}")
base_tree = head_commit["tree"]["sha"]

entries = []
for chunk in FILES:
    repo_path, _, local_path = chunk.partition("=")
    repo_path = repo_path.strip()
    local_path = (local_path or repo_path).strip()

    if not allowed(repo_path):
        raise SystemExit(f"越界路径，拒绝提交: {repo_path}")

    local = Path(local_path)
    if not local.exists():
        raise SystemExit(f"本地文件不存在: {local_path}")
    if local.stat().st_size > MAX_BYTES:
        raise SystemExit(f"{local_path} 超过 {MAX_BYTES} 字节")

    content = local.read_text(encoding="utf-8")
    quoted = urllib.parse.quote(repo_path)
    current = call(f"/repos/{OWNER}/{REPO}/contents/{quoted}?ref={BRANCH}")
    if current and current.get("content"):
        existing = base64.b64decode(current["content"]).decode("utf-8", "ignore")
        if existing == content:
            print(f"未变化：{repo_path}")
            continue

    blob = call(
        f"/repos/{OWNER}/{REPO}/git/blobs",
        "POST",
        {"content": content, "encoding": "utf-8"},
    )
    entries.append({"path": repo_path, "sha": blob["sha"]})
    print(f"待提交：{repo_path}")

if not entries:
    print("文档无变化，不提交")
    sys.exit(0)

tree = call(
    f"/repos/{OWNER}/{REPO}/git/trees",
    "POST",
    {
        "base_tree": base_tree,
        "tree": [
            {"path": e["path"], "mode": "100644", "type": "blob", "sha": e["sha"]}
            for e in entries
        ],
    },
)
commit = call(
    f"/repos/{OWNER}/{REPO}/git/commits",
    "POST",
    {"message": MESSAGE, "tree": tree["sha"], "parents": [head_sha]},
)
call(f"/repos/{OWNER}/{REPO}/git/refs/heads/{BRANCH}", "PATCH", {"sha": commit["sha"], "force": False})
print(f"已提交 {len(entries)} 个文件：{commit['sha'][:8]}")
