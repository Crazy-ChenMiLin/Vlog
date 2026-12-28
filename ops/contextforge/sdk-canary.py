"""Client-side acceptance check using the MCP SDK from the pinned gateway image."""
import argparse
import asyncio
import getpass
import json
import re
import ssl
import sys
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
            if response.status_code not in (401, 403):
                raise CanaryError(f'Anonymous virtual-server connection was not rejected (HTTP {response.status_code})')
        for path in BLOCKED_PATHS:
            headers = {**MCP_HEADERS, 'Authorization': 'Bearer ' + token}
            async with client.stream('POST', origin + path, json=INIT, headers=headers) as response:
                if response.status_code != 404:
                    raise CanaryError(f'Client ingress did not block {path} (HTTP {response.status_code})')
    print('PASS: anonymous endpoint rejected and client ingress blocks global MCP and management paths.')


async def check(args, token):
    tls = ssl.create_default_context(cafile=args.ca_file)
    await check_routes(args, token, tls)
    async with httpx2.AsyncClient(headers={'Authorization': 'Bearer ' + token},
                                  timeout=args.call_timeout, follow_redirects=False, trust_env=False, verify=tls) as client:
        async with streamable_http_client(args.url, http_client=client, terminate_on_close=False) as streams:
            async with ClientSession(*streams, read_timeout_seconds=args.call_timeout) as session:
                info = await session.initialize()
                names = set()
                seen_cursors = set()
                cursor = None
                for _ in range(20):
                    page = await session.list_tools(params=PaginatedRequestParams(cursor=cursor) if cursor else None)
                    for tool in page.tools:
                        if tool.name in names:
                            raise RuntimeError('Duplicate tool name returned by MCP')
                        names.add(tool.name)
                    cursor = page.next_cursor
                    if not cursor:
                        break
                    if cursor in seen_cursors:
                        raise RuntimeError('Repeated tool-list cursor')
                    seen_cursors.add(cursor)
                else:
                    raise RuntimeError('Too many tool-list pages')
                if names != set(args.expect):
                    raise RuntimeError('Advertised tool set differs from the approved set')
                result = await session.call_tool(args.tool, args.arguments)
                if getattr(result, 'is_error', True) or not (result.content or result.structured_content):
                    raise RuntimeError('Representative read-only tool failed or returned no content')
                for tool_name in args.expect_denied:
                    denied = await session.call_tool(tool_name, {})
                    if not getattr(denied, 'is_error', False):
                        raise CanaryError('An excluded diagnostic tool did not return an MCP tool error')
                print(f'PASS: MCP {info.protocol_version}, exact allowlist ({len(names)}), '
                      f'a successful read-only call and {len(args.expect_denied)} explicit tool denials.')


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
    parser.add_argument('--call-timeout', type=int, choices=range(1, 61), default=45, metavar='SECONDS',
                        help='SDK request timeout; allow the gateway time to return its own bounded error (default: 45)')
    args = parser.parse_args()
    url = urlsplit(args.url)
    local_fixture = args.allow_local_http and url.netloc == 'smoke-ingress:8080' and url.scheme == 'http'
    if ((url.scheme != 'https' and not local_fixture) or not url.hostname or url.username or url.password
            or url.query or url.fragment or not re.fullmatch(r'/servers/[a-zA-Z0-9_-]+/mcp', url.path)):
        parser.error('Use the HTTPS virtual-server MCP endpoint with no URL credentials, query or fragment')
    if args.tool not in args.expect or len(args.expect) != len(set(args.expect)) or not isinstance(args.arguments, dict):
        parser.error('Provide unique approved names and call only an approved tool with object arguments')
    if set(args.expect_denied) & set(args.expect) or len(set(args.expect_denied)) != len(args.expect_denied):
        parser.error('Excluded diagnostic names must be unique and outside the approved set')
    token = (sys.stdin.readline() if args.token_stdin else getpass.getpass('Non-admin gateway token: ')).strip()
    if not token or any(char.isspace() for char in token):
        parser.error('A non-empty bearer token is required')
    try:
        asyncio.run(asyncio.wait_for(check(args, token), timeout=args.call_timeout + 30))
    except Exception as exc:
        # SDK/HTTP exceptions may include upstream payloads. Never print them.
        while isinstance(exc, BaseExceptionGroup) and len(exc.exceptions) == 1:
            exc = exc.exceptions[0]
        message = str(exc) if type(exc) is CanaryError or (type(exc) is RuntimeError and str(exc) in {
            'Duplicate tool name returned by MCP', 'Repeated tool-list cursor', 'Too many tool-list pages',
            'Advertised tool set differs from the approved set', 'Representative read-only tool failed or returned no content',
        }) else type(exc).__name__
        raise SystemExit(f'MCP canary failed: {message}') from None


if __name__ == '__main__':
    main()
