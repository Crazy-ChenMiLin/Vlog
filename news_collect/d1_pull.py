#!/usr/bin/env python3
"""
从 Cloudflare D1 拉取采集结果，写入站内 MySQL（经后端内部接口）。

数据流：CF Worker Cron → D1 → 本脚本 → POST /api/internal/know-posts-bot/ingest → know_posts_bot

环境变量（也可用参数覆盖）：
    NEWS_WORKER_URL      Worker 地址，如 https://zhiguang-news.<account>.workers.dev
    NEWS_SYNC_TOKEN      Worker 拉取接口的 Bearer 令牌（wrangler secret put SYNC_TOKEN）
    ZG_API_BASE          后端地址，默认 http://localhost:8080
    AGENT_INTERNAL_TOKEN 后端内部接口令牌（X-Agent-Internal-Token）

用法：
    python news_collect/d1_pull.py                 # 增量拉取并入库
    python news_collect/d1_pull.py --dry-run       # 只打印，不入库
    python news_collect/d1_pull.py --reset         # 清空本地游标，从头拉（靠 MySQL 唯一键去重）
    python news_collect/d1_pull.py --from-file d1_items.json  # 离线调试：直接从文件读
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

WATERMARK_FILE = Path(__file__).with_name(".d1_watermark.json")
BATCH_SIZE = 200
INGEST_PATH = "/api/internal/know-posts-bot/ingest"


def load_watermark() -> int:
    try:
        return int(json.loads(WATERMARK_FILE.read_text("utf-8")).get("lastId", 0))
    except (FileNotFoundError, ValueError, json.JSONDecodeError):
        return 0


def save_watermark(last_id: int) -> None:
    WATERMARK_FILE.write_text(json.dumps({"lastId": last_id}), "utf-8")


def http_json(url: str, *, method: str = "GET", headers: dict | None = None, payload=None, timeout: int = 30):
    data = None
    headers = dict(headers or {})
    # Cloudflare Bot Fight 会拦 urllib 默认 UA（403），必须显式带一个
    headers.setdefault("User-Agent", "zhiguang-news-puller/1.0")
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = resp.status
            body = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", "replace")[:300]
        raise SystemExit(f"请求 {url} 失败：HTTP {exc.code} {detail}") from exc
    if not body.strip():
        return {}
    try:
        return json.loads(body)
    except json.JSONDecodeError as exc:
        snippet = body.strip()[:300].replace("\n", " ")
        raise SystemExit(f"{url} 返回的不是 JSON（HTTP {status}）：{snippet}") from exc


def fetch_items(worker_url: str, token: str, after: int, limit: int) -> tuple[list[dict], int, bool]:
    url = f"{worker_url.rstrip('/')}/items?after={after}&limit={limit}"
    resp = http_json(url, headers={"Authorization": f"Bearer {token}"})
    items = resp.get("items") or []
    return items, int(resp.get("lastId") or after), bool(resp.get("hasMore"))


def push_to_backend(api_base: str, internal_token: str, items: list[dict], dry_run: bool) -> dict:
    payload = {
        "items": [
            {
                "channel": item["channel"],
                "messageId": str(item["messageId"]),
                "title": item["title"],
                "description": item.get("description"),
                "content": item.get("content"),
                "sourceUrl": item.get("sourceUrl"),
                "publishedAt": item.get("publishedAt"),
            }
            for item in items
        ]
    }
    if dry_run:
        return {"dryRun": True, "received": len(payload["items"])}
    return http_json(
        f"{api_base.rstrip('/')}{INGEST_PATH}",
        method="POST",
        headers={"X-Agent-Internal-Token": internal_token},
        payload=payload,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="拉取 D1 采集结果并写入站内 MySQL")
    parser.add_argument("--worker-url", default=os.environ.get("NEWS_WORKER_URL", ""))
    parser.add_argument("--sync-token", default=os.environ.get("NEWS_SYNC_TOKEN", ""))
    parser.add_argument("--api-base", default=os.environ.get("ZG_API_BASE", "http://localhost:8080"))
    parser.add_argument("--internal-token", default=os.environ.get("AGENT_INTERNAL_TOKEN", ""))
    parser.add_argument("--after", type=int, default=None, help="指定游标（默认读本地水位文件）")
    parser.add_argument("--limit", type=int, default=BATCH_SIZE)
    parser.add_argument("--max-batches", type=int, default=10, help="单次最多拉几批，避免跑飞")
    parser.add_argument("--dry-run", action="store_true", help="只拉取并打印，不写库")
    parser.add_argument("--reset", action="store_true", help="清空本地游标后从头拉")
    parser.add_argument("--from-file", help="离线调试：直接从 JSON 文件读 items，跳过 Worker 请求")
    args = parser.parse_args()

    if args.reset and WATERMARK_FILE.exists():
        WATERMARK_FILE.unlink()

    cursor = args.after if args.after is not None else load_watermark()
    total_received = total_inserted = total_skipped = 0
    batches = 0

    if args.from_file:
        items = json.loads(Path(args.from_file).read_text("utf-8"))
        if isinstance(items, dict):
            items = items.get("items") or []
        print(f"读取文件 {args.from_file}：{len(items)} 条")
        result = push_to_backend(args.api_base, args.internal_token, items, args.dry_run)
        print(json.dumps(result, ensure_ascii=False))
        return 0

    if not args.worker_url or not (args.sync_token or args.dry_run):
        print("缺少 --worker-url / --sync-token（或环境变量 NEWS_WORKER_URL / NEWS_SYNC_TOKEN）", file=sys.stderr)
        return 2

    while batches < args.max_batches:
        try:
            items, last_id, has_more = fetch_items(args.worker_url, args.sync_token, cursor, args.limit)
        except urllib.error.HTTPError as exc:
            print(f"拉取失败：HTTP {exc.code} {exc.reason}", file=sys.stderr)
            return 1
        except urllib.error.URLError as exc:
            print(f"拉取失败：{exc.reason}", file=sys.stderr)
            return 1

        if not items:
            break

        batches += 1
        try:
            result = push_to_backend(args.api_base, args.internal_token, items, args.dry_run)
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", "replace")[:300]
            print(f"入库失败：HTTP {exc.code} {detail}", file=sys.stderr)
            return 1
        except urllib.error.URLError as exc:
            print(f"入库失败：{exc.reason}", file=sys.stderr)
            return 1

        received = int(result.get("received") or len(items))
        total_received += received
        total_inserted += int(result.get("inserted") or 0)
        total_skipped += int(result.get("skipped") or 0)
        print(
            f"batch {batches}: 拉到 {len(items)} 条，库返回 received={received} "
            f"inserted={result.get('inserted', '-')} skipped={result.get('skipped', '-')}"
        )

        cursor = last_id
        if not args.dry_run:
            save_watermark(cursor)
        if not has_more:
            break

    if total_received == 0:
        print("没有新数据")
        return 0

    print(
        f"完成：共 {total_received} 条，新增 {total_inserted}，去重跳过 {total_skipped}，游标 {cursor}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
