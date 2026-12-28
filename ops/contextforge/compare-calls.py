"""Compare bounded direct upstream and private proxy timings without printing payloads."""
import argparse
import asyncio
import json
from pathlib import Path
import re
import ssl
import sys
import time
from urllib.parse import urlsplit

import httpx2


TARGETS = {
    'Zhiguang': ('pilot.json', 'https://mcp.chenmilin.xyz/mcp', 'get_site_directory', 'zhiguang-get-site-directory'),
    'PMM': ('pmm-pilot.json', 'https://pmm-mcp.chenmilin.xyz/mcp', 'pmm_list_services', 'pmm-monitoring-pmm-list-services'),
}


def load_token(path):
    with path.open(encoding='utf-8') as file:
        token = file.read(8194).rstrip('\r\n')
    if not token or len(token) > 8192 or any(c.isspace() for c in token):
        raise ValueError('Invalid protected token')
    return token


async def sample(url, tool, token, tls):
    started = time.monotonic()
    category = 'protocol_error'
    headers = {'Accept': 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    payload = {'jsonrpc': '2.0', 'id': 1, 'method': 'tools/call', 'params': {'name': tool, 'arguments': {}}}
    status = None
    first_response = None
    try:
        async with httpx2.AsyncClient(timeout=httpx2.Timeout(35, connect=8), verify=tls,
                                      follow_redirects=False, trust_env=False) as client:
            async with client.stream('POST', url, json=payload, headers=headers) as response:
                first_response = round(time.monotonic() - started, 2)
                status = response.status_code
                if status in (401, 403):
                    category = 'authorization'
                elif status == 429:
                    category = 'rate_limited'
                elif status != 200:
                    category = 'http_error'
                else:
                    text = bytearray()
                    async for chunk in response.aiter_bytes():
                        text.extend(chunk)
                        if len(text) > 1024 * 1024:
                            return report('response_too_large', started, status, first_response)
                    raw = text.decode('utf-8')
                    if 'text/event-stream' in response.headers.get('content-type', ''):
                        raw = next((line[6:] for line in raw.splitlines() if line.startswith('data: ')), '')
                    result = json.loads(raw)
                    if isinstance(result, dict) and isinstance(result.get('result'), dict):
                        tool_result = result['result']
                        if tool_result.get('isError') is True:
                            category = 'tool_error'
                        elif tool_result.get('content') or tool_result.get('structuredContent'):
                            category = 'ok'
    except (httpx2.HTTPError, ValueError) as exc:
        category = {httpx2.ConnectTimeout: 'connect_timeout', httpx2.ReadTimeout: 'read_timeout',
                    httpx2.ConnectError: 'connect_error'}.get(type(exc), 'transport_or_format_error')
    return report(category, started, status, first_response)


def report(category, started, status, first_response):
    return {'outcome': category, 'http': status, 'headers_seconds': first_response,
            'elapsed_seconds': round(time.monotonic() - started, 2)}


async def compare(origin, state):
    tls = ssl.create_default_context(cafile=str(state / 'pilot-ca.pem'))
    reader = load_token(state / 'reader-canary.token')
    pmm = load_token(state / 'pmm-viewer.token')
    values = {}
    for label, (filename, upstream, direct_tool, proxy_tool) in TARGETS.items():
        data = json.loads((state / filename).read_text(encoding='utf-8'))
        server = data.get('serverId')
        if data.get('origin') != origin or not isinstance(server, str) or not re.fullmatch(r'[a-f0-9]{32}', server):
            raise ValueError('Protected pilot metadata does not match this HTTPS origin')
        private = f'{origin}/servers/{server}/mcp'
        # Keep two concurrent requests per service and never retry. These are
        # representative reads only, not active probes from the gateway host.
        direct, gateway = await asyncio.gather(sample(upstream, direct_tool, pmm if label == 'PMM' else '', True),
                                               sample(private, proxy_tool, reader, tls))
        values[label] = {'direct_from_workstation': direct, 'via_private_gateway': gateway}
        print(json.dumps({label: values[label]}), flush=True)
    return all(v['outcome'] == 'ok' for pair in values.values() for v in pair.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--origin', required=True)
    parser.add_argument('--state-dir', type=Path, required=True)
    args = parser.parse_args()
    url = urlsplit(args.origin)
    if url.scheme != 'https' or not url.hostname or url.username or url.password or url.path or url.query or url.fragment:
        parser.error('Expected a trusted HTTPS origin without path, query or credentials')
    try:
        return 0 if asyncio.run(asyncio.wait_for(compare(args.origin, args.state_dir), timeout=90)) else 1
    except (ValueError, OSError, TypeError, AttributeError, TimeoutError) as exc:
        print(f'Comparison could not complete ({type(exc).__name__}).', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
