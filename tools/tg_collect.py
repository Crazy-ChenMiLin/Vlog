"""
读取当前账号已加入的群/频道，打印清单（验证链路第一步，不写库）。

环境变量：
    TG_API_ID / TG_API_HASH / TG_SESSION —— 来自 GitHub Secrets
可选：
    TG_LIMIT —— 最多列出多少个会话（默认 100）
    TG_PREVIEW —— 每个会话带几条最近消息（默认 1，设 0 则不带）
"""
import asyncio
import json
import os

from telethon import TelegramClient
from telethon.sessions import StringSession


async def main() -> None:
    api_id = int(os.environ["TG_API_ID"])
    api_hash = os.environ["TG_API_HASH"]
    session = os.environ["TG_SESSION"]
    limit = int(os.environ.get("TG_LIMIT", "100"))
    preview = int(os.environ.get("TG_PREVIEW", "1"))

    rows = []
    async with TelegramClient(StringSession(session), api_id, api_hash) as client:
        me = await client.get_me()
        print(f"账号：{me.first_name or ''} (@{me.username or me.id})")

        dialogs = await client.get_dialogs(limit=limit)
        for d in dialogs:
            kind = "user"
            if d.is_group:
                kind = "group"
            elif d.is_channel:
                kind = "channel"
            if kind == "user":
                continue

            item = {
                "id": d.id,
                "kind": kind,
                "title": d.title,
                "username": getattr(d.entity, "username", None),
                "megagroup": bool(getattr(d.entity, "megagroup", False)),
                "last_date": d.date.isoformat() if d.date else None,
            }

            if preview > 0:
                try:
                    msgs = await client.get_messages(d.entity, limit=preview)
                    item["recent"] = [
                        {
                            "id": m.id,
                            "date": m.date.isoformat() if m.date else None,
                            "text": (m.message or "")[:120],
                            "has_media": bool(m.media),
                        }
                        for m in msgs
                    ]
                except Exception as exc:  # 单个会话失败不影响整体
                    item["recent_error"] = str(exc)[:200]

            rows.append(item)
            print(f"- [{kind}] {d.title}  id={d.id}  @{item['username'] or '-'}")

    print("\n===JSON===")
    print(json.dumps({"dialogs": rows}, ensure_ascii=False))


if __name__ == "__main__":
    asyncio.run(main())
