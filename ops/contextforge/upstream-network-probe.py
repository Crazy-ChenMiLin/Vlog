"""One-shot direct MCP reachability probe for the gateway's Docker network."""
import argparse
import asyncio
import json
import sys
import time
from urllib.parse import urlsplit

import httpx2
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client


async def probe(url, tool, arguments, token):
    headers = {'Authorization': 'Bearer ' + token} if token else {}
    async with httpx2.AsyncClient(headers=headers, timeout=12, follow_redirects=False, trust_env=False) as client:
        async with streamable_http_client(url, http_client=client, terminate_on_close=False) as streams:
            async with ClientSession(*streams, read_timeout_seconds=12) as session:
                start = time.monotonic()
                await session.initialize()
                print(f'initialize OK {time.monotonic() - start:.2f}s', flush=True)
                start = time.monotonic()
                result = await session.list_tools()
                if tool not in {item.name for item in result.tools}:
                    raise ValueError('Expected diagnostic tool missing')
                print(f'tools/list OK {time.monotonic() - start:.2f}s', flush=True)
                start = time.monotonic()
                result = await session.call_tool(tool, arguments)
                if getattr(result, 'is_error', True) or not (result.content or result.structured_content):
                    raise ValueError('Read-only tool failed')
                print(f'tools/call OK {time.monotonic() - start:.2f}s', flush=True)


def exception_types(exc):
    if isinstance(exc, BaseExceptionGroup):
        return set().union(*(exception_types(child) for child in exc.exceptions))
    return {type(exc).__name__}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('url')
    parser.add_argument('tool', choices=('get_site_directory', 'pmm_list_services'))
    parser.add_argument('--token-file', help='Optional read-only credential mounted as a protected file')
    args = parser.parse_args()
    destination = urlsplit(args.url)
    expected = {'get_site_directory': 'mcp.chenmilin.xyz', 'pmm_list_services': 'pmm-mcp.chenmilin.xyz'}
    if (destination.scheme != 'https' or destination.netloc != expected[args.tool]
            or destination.path != '/mcp' or destination.query or destination.fragment):
        parser.error('Use the exact trusted public MCP upstream with verified HTTPS')
    token = ''
    if args.token_file:
        with open(args.token_file, encoding='utf-8') as file:
            token = file.read(8193).strip()
        if not token or len(token) > 8192 or any(char.isspace() for char in token):
            parser.error('Invalid protected credential')
    if args.tool == 'pmm_list_services' and not token:
        parser.error('A dedicated Viewer token is required')
    if args.tool != 'pmm_list_services' and token:
        parser.error('Do not send a token to the public Zhiguang tool')
    try:
        asyncio.run(asyncio.wait_for(probe(args.url, args.tool, {}, token), timeout=38))
    except Exception as exc:
        print('FAILED ' + ','.join(sorted(exception_types(exc))), file=sys.stderr, flush=True)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
