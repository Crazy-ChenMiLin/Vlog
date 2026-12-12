"""
一次性登录脚本：在手机（或任意机器）上运行，导出 Telegram session string。

用法：
    export TG_API_ID=xxx
    export TG_API_HASH=yyy
    python3 tools/tg_login.py

按提示输入手机号（含国家码，如 +8613800000000）、验证码、二次密码（如有）。
成功后会打印一行 `TG_SESSION=...`，把它存进 GitHub Secrets，不要提交到仓库。
"""
import os

from telethon.sync import TelegramClient
from telethon.sessions import StringSession


def main() -> None:
    api_id = os.environ.get("TG_API_ID")
    api_hash = os.environ.get("TG_API_HASH")
    if not api_id or not api_hash:
        raise SystemExit("请先设置环境变量 TG_API_ID / TG_API_HASH（my.telegram.org 获取）")

    with TelegramClient(StringSession(), int(api_id), api_hash) as client:
        me = client.get_me()
        print(f"\n已登录：{me.first_name or ''} (@{me.username or me.id})")
        print("\n把下面整行存成 GitHub Secret（名称 TG_SESSION），不要外传：\n")
        print("TG_SESSION=" + client.session.save())


if __name__ == "__main__":
    main()
