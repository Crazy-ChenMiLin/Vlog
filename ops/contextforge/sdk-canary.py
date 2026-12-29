"""Client-side acceptance check using the MCP SDK from the pinned gateway image."""
import argparse
import asyncio
import getpass
import json
import re
import secrets
import ssl
import sys
import time
from urllib.parse import urlsplit, urlunsplit

import httpx2
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client
from mcp.types import PaginatedRequestParams


INIT = {'jsonrpc': '2.0', 'id': 1, 'method': 'initialize', 'params': {
    'protocolVersion': '2025-11-25', 'capabilities': {}, 'clientInfo': {'name': 'cf-route-canary', 'version': '1'},
}}
BLOCKED_PATHS = ('/mcp', '/admin', '/rpc', '/tools', '/auth/email/login', '/tokens')
MCP_HEADERS = {'Accept': 'application/json, text/event-stream'}


class CanaryError(RuntimeError):
    """Only fixed, operator-safe diagnostic messages."""


async def check_routes(args, token, tls):
    url = urlsplit(args.url)
    origin = urlunsplit((url.scheme, url.netloc, '', '', ''))
    async with httpx2.AsyncClient(timeout=8, follow_redirects=False, trust_env=False, verify=tls) as client:
        async with client.stream('POST', args.url, json=INIT, headers=MCP_HEADERS) as response:
            if args.require_auth_challenge and response.status_code != 401:
                raise CanaryError(f'Expected ingress to reach the authentication layer (HTTP {response.status_code})')
            if response.status_code not in (401, 403):
                raise CanaryError(f'Anonymous virtual-server connection was not rejected (HTTP {response.status_code})')
        for path in BLOCKED_PATHS:
            headers = {**MCP_HEADERS, 'Authorization': 'Bearer ' + token}
            async with client.stream('POST', origin + path, json=INIT, headers=headers) as response:
                if response.status_code != 404:
                    raise CanaryError(f'Client ingress did not block {path} (HTTP {response.status_code})')
    print('PASS: anonymous endpoint rejected and client ingress blocks global MCP and management paths.')


def classify_tool_failure(result):
    # Match only known categories and never echo vendor text or response data.
    messages = ' '.join(getattr(item, 'text', '')[:400] for item in (getattr(result, 'content', None) or [])[:3]
                        if isinstance(getattr(item, 'text', None), str)).lower()
    if re.search(r'\b(unknown tool|tool not found)\b', messages):
        return 'tool_lookup'
    if re.search(r'\b(timeout|timed out|deadline exceeded)\b', messages):
        return 'timeout'
    if re.search(r'\b(unauthorized|forbidden|access denied|401|403)\b', messages):
        return 'authorization'
    if not (getattr(result, 'content', None) or getattr(result, 'structured_content', None)):
        return 'empty_result'
    return 'tool_error'


def failure_label(exc):
    if isinstance(exc, BaseExceptionGroup):
        return ','.join(sorted({failure_label(child) for child in exc.exceptions}))
    if type(exc) is CanaryError:
        return str(exc)
    return type(exc).__name__


def is_visibility_denial(result, tool_name):
    # The pinned ContextForge transport emits this exact error before invocation.
    # Other tool failures (including timeouts) are not evidence for this check.
    content = getattr(result, 'content', None)
    return (getattr(result, 'is_error', False) is True and bool(content) and len(content) == 1
            and getattr(content[0], 'type', None) == 'text'
            and getattr(content[0], 'text', None) == f'Unknown tool: {tool_name}')


async def approved_call(session, tool, arguments, budget):
    deadline = asyncio.timeout(budget)
    try:
        async with deadline:
            return await session.call_tool(tool, arguments)
    except TimeoutError as exc:
        if deadline.expired():
            raise CanaryError('Approved call exceeded the client wall-clock budget') from exc
        raise


def trace_hook(trace_id, approved_tool):
    seen = False

    async def attach(request):
        nonlocal seen
        if request.method != 'POST' or not request.headers.get('content-type', '').startswith('application/json'):
            return
        message = json.loads(request.content)
        if (isinstance(message, dict) and message.get('method') == 'tools/call'
                and message.get('params', {}).get('name') == approved_tool):
            if seen:
                raise CanaryError('Approved trace is already attached to a request')
            seen = True
            request.headers['traceparent'] = '00-' + trace_id + '-' + secrets.token_hex(8) + '-01'

    return attach, lambda: seen


async def check(args, token):
    tls = ssl.create_default_context(cafile=args.ca_file)
    await check_routes(args, token, tls)
    attach, attached = trace_hook(args.trace_id, args.tool) if args.trace_id else (None, lambda: True)
    hooks = {'request': [attach]} if attach else None
    async with httpx2.AsyncClient(headers={'Authorization': 'Bearer ' + token}, event_hooks=hooks,
                                  timeout=args.call_timeout, follow_redirects=False, trust_env=False, verify=tls) as client:
        async with streamable_http_client(args.url, http_client=client, terminate_on_close=False) as streams:
            async with ClientSession(*streams, read_timeout_seconds=args.call_timeout) as session:
                started = time.monotonic()
                info = await session.initialize()
                print(f'PASS: initialize in {time.monotonic() - started:.2f}s.', flush=True)
                started = time.monotonic()
                names = set()
                seen_cursors = set()
                cursor = None
                for _ in range(20):
                    page = await session.list_tools(params=PaginatedRequestParams(cursor=cursor) if cursor else None)
                    for tool in page.tools:
                        if tool.name in names:
                            raise CanaryError('Duplicate tool name returned by MCP')
                        names.add(tool.name)
                    cursor = page.next_cursor
                    if not cursor:
                        break
                    if cursor in seen_cursors:
                        raise CanaryError('Repeated tool-list cursor')
                    seen_cursors.add(cursor)
                else:
                    raise CanaryError('Too many tool-list pages')
                if names != set(args.expect):
                    raise CanaryError('Advertised tool set differs from the approved set')
                print(f'PASS: exact tool list ({len(names)}) in {time.monotonic() - started:.2f}s.', flush=True)
                started = time.monotonic()
                result = await approved_call(session, args.tool, args.arguments, args.approved_call_budget)
                elapsed = time.monotonic() - started
                if not attached():
                    raise CanaryError('Approved trace was not attached to the tool request')
                if getattr(result, 'is_error', True) or not (result.content or result.structured_content):
                    raise CanaryError(f'Read-only call failed: {classify_tool_failure(result)} ({elapsed:.2f}s)')
                print(f'PASS: approved read-only call in {elapsed:.2f}s.', flush=True)
                for tool_name in args.expect_denied:
                    denied = await session.call_tool(tool_name, {})
                    if not is_visibility_denial(denied, tool_name):
                        raise CanaryError('An excluded diagnostic tool did not return the expected visibility denial')
                print(f'PASS: MCP {info.protocol_version}, exact allowlist ({len(names)}), '
                      f'a successful read-only call and {len(args.expect_denied)} explicit tool denials.')


def bearer_token(value):
    token = value.removesuffix('\r\n') if value.endswith('\r\n') else value.removesuffix('\n')
    if not token or len(token) > 8192 or any(not ('!' <= ch <= '~') for ch in token):
        raise ValueError('Invalid bearer token input')
    return token


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('--expect', action='append', required=True, help='Approved tool name; repeat for the exact set')
    parser.add_argument('--tool', required=True, help='One approved, side-effect-free tool to call')
    parser.add_argument('--expect-denied', action='append', default=[],
                        help='Excluded diagnostic tool; must be side-effect-free even if unexpectedly allowed')
    parser.add_argument('--arguments', type=json.loads, default={})
    parser.add_argument('--allow-local-http', action='store_true', help='Allow the isolated Compose ingress fixture only')
    parser.add_argument('--token-stdin', action='store_true', help='Read bearer token from stdin instead of a terminal prompt')
    parser.add_argument('--ca-file', help='Explicit trusted CA for the pilot HTTPS endpoint')
    parser.add_argument('--require-auth-challenge', action='store_true',
                        help='Require anonymous HTTP 401 on an approved route; a source-level 403 does not pass')
    parser.add_argument('--call-timeout', type=int, choices=range(1, 61), default=45, metavar='SECONDS',
                        help='SDK request timeout; allow the gateway time to return its own bounded error (default: 45)')
    parser.add_argument('--approved-call-budget', type=int, choices=range(1, 61), metavar='SECONDS',
                        help='Optional separate client wall-clock budget for the approved tool invocation')
    parser.add_argument('--trace-id', help='Optional 32-hex W3C trace ID for this single approved call')
    args = parser.parse_args()
    if args.trace_id is not None and (not re.fullmatch(r'[a-f0-9]{32}', args.trace_id) or args.trace_id == '0' * 32):
        parser.error('Expected a nonzero lowercase W3C trace ID')
    url = urlsplit(args.url)
    local_fixture = args.allow_local_http and url.netloc == 'smoke-ingress:8080' and url.scheme == 'http'
    if ((url.scheme != 'https' and not local_fixture) or not url.hostname or url.username or url.password
            or url.query or url.fragment or not re.fullmatch(r'/servers/[a-zA-Z0-9_-]+/mcp', url.path)):
        parser.error('Use the HTTPS virtual-server MCP endpoint with no URL credentials, query or fragment')
    if args.tool not in args.expect or len(args.expect) != len(set(args.expect)) or not isinstance(args.arguments, dict):
        parser.error('Provide unique approved names and call only an approved tool with object arguments')
    if set(args.expect_denied) & set(args.expect) or len(set(args.expect_denied)) != len(args.expect_denied):
        parser.error('Excluded diagnostic names must be unique and outside the approved set')
    try:
        token = bearer_token(sys.stdin.read(8195) if args.token_stdin else getpass.getpass('Non-admin gateway token: '))
    except (OSError, ValueError):
        parser.error('A single bounded printable ASCII bearer token is required')
    try:
        asyncio.run(asyncio.wait_for(check(args, token), timeout=args.call_timeout + 30))
    except Exception as exc:
        # SDK/HTTP exceptions may include upstream payloads. Never print them.
        raise SystemExit(f'MCP canary failed: {failure_label(exc)}') from None


if __name__ == '__main__':
    main()
