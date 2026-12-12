"""
TG 采集可行性探测：验证当前网络能否访问 Telegram 公开频道 Web 预览页。
零第三方依赖，只测连通性，不登录、不写库。

用法：
    python tools/tg_probe.py                # 默认测 3 个公开频道
    python tools/tg_probe.py <频道名1> ...  # 指定频道

代理（二选一）：
    设置环境变量 HTTPS_PROXY，如 set HTTPS_PROXY=http://127.0.0.1:7890
    脚本参数，如 python tools/tg_probe.py --proxy http://127.0.0.1:7890

判定：
    HTTP 200 且页面含 tgme_widget_message → 网络可达，公开频道采集路线可行
    连接失败/超时 → 需要代理或海外部署
"""
import json
import re
import sys
import urllib.request

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")
DEFAULT_CHANNELS = ["durov", "telegram", "whatsnew24"]  # 官方公开频道，肯定存在


def probe(channel: str, proxy: str | None, timeout: int = 15) -> dict:
    url = f"https://t.me/s/{channel}"
    result = {"channel": channel, "url": url, "ok": False, "messages": 0, "error": None}
    try:
        handler = urllib.request.ProxyHandler({"https": proxy, "http": proxy} if proxy else {})
        opener = urllib.request.build_opener(handler)
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with opener.open(req, timeout=timeout) as resp:
            html = resp.read().decode("utf-8", errors="replace")
            result["status"] = resp.status
            result["ok"] = "tgme_widget_message" in html
            result["messages"] = len(re.findall(r'class="tgme_widget_message_text', html))
    except Exception as exc:
        result["error"] = f"{type(exc).__name__}: {exc}"
    return result


def main() -> None:
    args = sys.argv[1:]
    proxy = None
    if "--proxy" in args:
        i = args.index("--proxy")
        proxy = args[i + 1]
        del args[i:i + 2]
    if not proxy:
        import os
        proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("HTTP_PROXY")
    channels = args or DEFAULT_CHANNELS

    print(f"代理：{proxy or '无（直连）'}")
    rows = [probe(c, proxy) for c in channels]
    for r in rows:
        if r["ok"]:
            print(f"[可达] {r['channel']}: HTTP {r['status']}，抓到 {r['messages']} 条消息文本")
        elif "error" in r and r["error"]:
            print(f"[失败] {r['channel']}: {r['error']}")
        else:
            print(f"[异常] {r['channel']}: HTTP {r.get('status')}，页面不含消息结构")

    print("\n===JSON===")
    print(json.dumps({"reachable": any(r["ok"] for r in rows), "results": rows}, ensure_ascii=False))


if __name__ == "__main__":
    main()
