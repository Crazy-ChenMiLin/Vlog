"""临时预览脚本：抓 t.me/s/<channel> 页面，抽取消息文本前 N 条预览。"""
import re
import sys
import urllib.request

channel = sys.argv[1] if len(sys.argv) > 1 else "TestFlightCN"
url = f"https://t.me/s/{channel}"
req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
html = urllib.request.urlopen(req, timeout=15).read().decode("utf-8", "replace")

texts = re.findall(r'class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>', html, re.S)
clean = [re.sub(r"<[^>]+>", " ", t).strip() for t in texts if t.strip()]

print(f"channel={channel}  消息条数={len(clean)}  前 5 条预览：")
for i, t in enumerate(clean[:5], 1):
    print(f"{i}. {t[:100]}")
