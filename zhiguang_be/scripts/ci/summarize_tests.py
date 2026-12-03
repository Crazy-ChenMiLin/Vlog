#!/usr/bin/env python3
"""汇总 surefire 报告：按模块打印通过/失败，全部跑完后再决定成败。

用法（在 zhiguang_be 目录下）：
    python3 scripts/ci/summarize_tests.py target/surefire-reports

退出码：
    0  有报告且全部通过
    1  有失败/错误
    2  没找到任何报告（说明测试根本没跑，视为失败）
"""

import glob
import os
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict


def main() -> int:
    reports_dir = sys.argv[1] if len(sys.argv) > 1 else "target/surefire-reports"
    files = sorted(glob.glob(os.path.join(reports_dir, "TEST-*.xml")))
    if not files:
        print(f"✗ 没有找到测试报告：{reports_dir}")
        return 2

    by_pkg = defaultdict(lambda: {"tests": 0, "failures": 0, "errors": 0, "skipped": 0, "time": 0.0})
    failed_cases = []

    for path in files:
        try:
            root = ET.parse(path).getroot()
        except ET.ParseError as exc:
            print(f"✗ 报告损坏 {os.path.basename(path)}: {exc}")
            return 1
        cls = root.get("name") or os.path.basename(path)
        pkg = ".".join(cls.split(".")[:-1]) or cls
        bucket = by_pkg[pkg]
        bucket["tests"] += int(root.get("tests") or 0)
        bucket["failures"] += int(root.get("failures") or 0)
        bucket["errors"] += int(root.get("errors") or 0)
        bucket["skipped"] += int(root.get("skipped") or 0)
        bucket["time"] += float(root.get("time") or 0)
        for case in root.iter("testcase"):
            for bad in list(case.findall("failure")) + list(case.findall("error")):
                failed_cases.append((case.get("classname"), case.get("name"), (bad.get("message") or "")[:160]))

    total = sum(b["tests"] for b in by_pkg.values())
    fails = sum(b["failures"] + b["errors"] for b in by_pkg.values())
    skipped = sum(b["skipped"] for b in by_pkg.values())

    print(f"\n{'模块':<38} {'用例':>5} {'失败':>5} {'跳过':>5} {'耗时':>8}")
    print("-" * 68)
    for pkg in sorted(by_pkg):
        b = by_pkg[pkg]
        bad = b["failures"] + b["errors"]
        mark = "✗" if bad else "✓"
        print(f"{mark} {pkg:<36} {b['tests']:>5} {bad:>5} {b['skipped']:>5} {b['time']:>7.1f}s")
    print("-" * 68)
    print(f"合计 {total} 个用例，失败 {fails}，跳过 {skipped}")

    if failed_cases:
        print("\n失败用例：")
        for cls, name, msg in failed_cases:
            print(f"  • {cls}#{name}\n      {msg}")

    if fails:
        print("\n✗ 测试失败，阻塞部署")
        return 1
    print("\n✓ 全部通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
