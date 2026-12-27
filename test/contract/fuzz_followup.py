"""Extract and confirm a functional finding from a private Schemathesis HAR.

Only replay bounded synthetic query values for known public GET operations.
Never forward captured headers, cookies, credentials, response data or a URL.
"""
import argparse
import hashlib
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

ROUTES = {
    "/api/v1/comments": "comment",
    "/api/v1/search": "search",
    "/api/v1/search/suggest": "search",
    "/api/v1/know-posts-bot/feed": "botpost",
    "/api/v1/know-posts-bot/channels": "botpost",
    "/api/v1/knowposts/feed": "knowpost",
}
MAX_HAR = 64 * 1024 * 1024
MAX_CANDIDATES = 8
MAX_HTTP_REQUESTS = 32  # includes health probes, controls and repeat requests
CONFIRM_TIMEOUT = 75
SYNTHETIC = re.compile(r"[A-Za-z0-9 _.,-]{0,64}\Z")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def origin(raw):
    value = urlsplit(raw)
    if (value.scheme not in {"http", "https"} or not value.hostname or value.username is not None
            or value.password is not None or value.port == 0):
        raise ValueError("invalid HTTP origin")
    return value.scheme, value.hostname, value.port or (443 if value.scheme == "https" else 80)


def require_local_refs(value):
    """Keep schema loading offline: reject external refs and alternate base URIs."""
    if isinstance(value, dict):
        for key, content in value.items():
            if key == "$id" or (key in {"$ref", "$dynamicRef", "$recursiveRef"} and
                                (not isinstance(content, str) or not content.startswith("#/"))):
                raise ValueError("nonlocal schema reference")
            require_local_refs(content)
    elif isinstance(value, list):
        for item in value:
            require_local_refs(item)


def safe_spec(spec, path_regex):
    """Physically remove all other operations (Schemathesis include filters are ORed)."""
    wanted = re.compile(path_regex)
    spec["paths"] = {
        path: {key: value for key, value in item.items() if key in {"get", "parameters", "summary", "description"}}
        for path, item in spec["paths"].items() if path in ROUTES and wanted.search(path) and "get" in item
    }
    # This private derived schema represents only anonymous, public reads.
    # The published schema intentionally advertises auth for interactive clients.
    spec.pop("security", None)
    for item in spec["paths"].values():
        item["get"] = {**item["get"], "security": []}
    # Webhooks are not part of the authorized probe surface.
    spec.pop("webhooks", None)
    if not spec["paths"]:
        raise ValueError("no authorized GET operations matched")
    require_local_refs(spec)
    return spec


def safe_query(raw, operation):
    if len(raw) > 768:
        return None
    known = {p.get("name"): p for p in operation.get("parameters", []) if p.get("in") == "query"}
    pairs = parse_qsl(raw, keep_blank_values=True, strict_parsing=bool(raw), max_num_fields=10, errors="strict")
    if len({name for name, _ in pairs}) != len(pairs):
        return None
    for name, value in pairs:
        if not re.fullmatch(r"[A-Za-z][A-Za-z0-9]{0,29}", name) or name not in known:
            return None
        if re.search(r"password|token|secret|auth|key|email|phone|cookie|session", name, re.I):
            return None
        schema = known[name].get("schema", {})
        kind = schema.get("type")
        if kind in {"integer", "number"}:
            if not re.fullmatch(r"-?[0-9]{1,19}(?:\.[0-9]{1,6})?" if kind == "number" else r"-?[0-9]{1,19}", value):
                return None
        elif kind == "string":
            if not SYNTHETIC.fullmatch(value):
                return None
        elif kind == "boolean":
            if value not in {"true", "false"}:
                return None
        else:
            return None
    return tuple(sorted(pairs))


def candidates(har, base, spec):
    controls, failures = {}, set()
    base_origin = origin(base)
    for entry in har["log"]["entries"]:
        request = entry["request"]
        if request.get("method") != "GET" or request.get("postData") or request.get("cookies"):
            continue
        if any(str(h.get("name")).lower() in {"authorization", "cookie", "proxy-authorization"}
               for h in request.get("headers", [])):
            continue
        try:
            url = urlsplit(request["url"])
            if origin(request["url"]) != base_origin or url.fragment or url.path not in ROUTES:
                continue
            operation = spec.get("paths", {}).get(url.path, {}).get("get")
            if not operation:
                continue
            status = entry["response"]["status"]
            if not (200 <= status < 300 or status == 500):
                continue
            pairs = safe_query(url.query, operation)
            if pairs is not None:
                if status == 500:
                    failures.add((url.path, pairs))
                else:
                    controls.setdefault(url.path, set()).add(pairs)
        except (ValueError, UnicodeError):
            continue
    # Parameterless operations (for example channels) cannot prove a successful
    # distinct control on the same route and therefore stay report-only.
    return sorted((path, pairs, tuple(sorted(controls[path] - {pairs})[:3])) for path, pairs in failures
                  if path in controls and controls[path] - {pairs})


def probe(base, path, pairs=()):
    parsed = urlsplit(base)
    url = urlunsplit((parsed.scheme, parsed.netloc, path, urlencode(pairs), ""))
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    req = urllib.request.Request(url, headers={"Accept": "application/json"}, method="GET")
    try:
        try:
            response = opener.open(req, timeout=5)
        except urllib.error.HTTPError as exc:
            response = exc
        with response:
            if response.headers.get_content_type() != "application/json":
                return response.code, None
            body = response.read(2 * 1024 * 1024 + 1)
            if len(body) > 2 * 1024 * 1024:
                return response.code, None
            try:
                return response.code, json.loads(body)
            except (ValueError, UnicodeError):
                return response.code, None
    except (OSError, ValueError):
        return 0, None


def confirm(har, base, spec, request=probe, pause=time.sleep):
    deadline = time.monotonic() + CONFIRM_TIMEOUT
    upstream = request
    remaining = MAX_HTTP_REQUESTS

    def request(*args):
        nonlocal remaining
        if remaining <= 0 or time.monotonic() >= deadline:
            return 0, None
        remaining -= 1
        return upstream(*args)

    failures = candidates(har, base, spec)
    if not failures:
        return []
    confirmed = {}

    def healthy():
        status, body = request(base, "/v3/api-docs")
        return status == 200 and isinstance(body, dict) and isinstance(body.get("openapi"), str)

    def application_error(path, pairs):
        status, body = request(base, path, pairs)
        return status == 500 and isinstance(body, dict) and body.get("code") == "INTERNAL_ERROR"

    if not healthy():
        return []
    attempts = {}
    for path, pairs, controls in failures:
        if remaining <= 0 or time.monotonic() >= deadline or sum(attempts.values()) >= MAX_CANDIDATES:
            break
        if path in confirmed or attempts.get(path, 0) >= 2:
            continue
        attempts[path] = attempts.get(path, 0) + 1
        control = next((item for item in controls if 200 <= request(base, path, item)[0] < 300), None)
        if control is None or not application_error(path, pairs):
            continue
        pause(1)
        if (not application_error(path, pairs) or not 200 <= request(base, path, control)[0] < 300
                or not healthy()):
            continue
        # One tracking item per endpoint/status family; fuzzed values vary between runs.
        key = hashlib.sha256(f"GET {path} application-500".encode()).hexdigest()[:20]
        confirmed[path] = {"key": key, "path": path, "module": ROUTES[path], "query": list(pairs),
                           "observed": 500, "confirmations": 2}
    return list(confirmed.values())


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "restrict-spec":
        _, _, source, output, path_regex = sys.argv
        filtered = safe_spec(json.loads(Path(source).read_text(encoding="utf-8-sig")), path_regex)
        Path(output).write_text(json.dumps(filtered, ensure_ascii=True), encoding="utf-8")
        return
    parser = argparse.ArgumentParser()
    parser.add_argument("har", type=Path)
    parser.add_argument("spec", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    import os
    base = os.environ["FUZZ_BASE_URL"]
    if not args.har.is_file() or args.har.stat().st_size > MAX_HAR:
        print("没有可用于复现的 HAR（未生成或超限）；不创建 Issue/PR。")
        return
    try:
        har = json.loads(args.har.read_text(encoding="utf-8"))
        spec = json.loads(args.spec.read_text(encoding="utf-8"))
        findings = confirm(har, base, spec)
    except (ValueError, TypeError, KeyError, AttributeError, RecursionError):
        print("巡检报告不完整或无效；不创建 Issue/PR。", file=sys.stderr)
        return
    if findings:
        args.output.write_text(json.dumps(findings, ensure_ascii=True), encoding="utf-8")
        for finding in findings:
            print(f"已复现应用 500：GET {finding['path']}（2 次）。")
    else:
        print("没有满足条件的稳定应用故障；不创建 Issue/PR。")


if __name__ == "__main__":
    main()
