"""Check ContextForge private pilot deployment controls from a trusted Docker inspect JSON stream."""
import argparse
import json
import sys

MAX_BYTES = 2 * 1024 * 1024
POLICY = {
    'AUTH_REQUIRED': 'true', 'MCP_REQUIRE_AUTH': 'true', 'MCP_CLIENT_AUTH_ENABLED': 'true',
    'TRUST_PROXY_AUTH': 'false', 'ALLOW_PUBLIC_VISIBILITY': 'false', 'PUBLIC_REGISTRATION_ENABLED': 'false',
    'SSRF_PROTECTION_ENABLED': 'true', 'SSRF_ALLOW_LOCALHOST': 'false', 'SSRF_ALLOW_PRIVATE_NETWORKS': 'false',
    'SSRF_DNS_FAIL_CLOSED': 'true', 'ENABLE_HEADER_PASSTHROUGH': 'false', 'GUNICORN_WORKERS': '1', 'CACHE_TYPE': 'memory',
}


def verify(data):
    if not isinstance(data, list) or len(data) != 1:
        raise ValueError('Expected inspect output for one pilot gateway')
    container = data[0]
    if (container['Config']['Labels'].get('com.docker.compose.project') != 'zhiguang-contextforge'
            or container['Config']['Labels'].get('com.docker.compose.service') != 'gateway'):
        raise ValueError('Expected the dedicated pilot gateway')
    rows = {key: [] for key in POLICY}
    for row in container['Config']['Env']:
        key, _, value = row.partition('=')
        if key in rows:
            rows[key].append(value)
    drift = [key for key, expected in POLICY.items() if rows[key] != [expected]]
    bindings = container['HostConfig'].get('PortBindings') or {}
    if set(bindings) != {'4444/tcp'} or bindings['4444/tcp'] != [{'HostIp': '127.0.0.1', 'HostPort': '4444'}]:
        drift.append('loopback_port_binding')
    if container['State'].get('Health', {}).get('Status') != 'healthy':
        drift.append('gateway_health')
    return drift


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    try:
        data = sys.stdin.buffer.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError('Inspect stream too large')
        drift = verify(json.loads(data))
    except (OSError, ValueError, AttributeError, TypeError, KeyError):
        print('Could not verify private pilot deployment metadata.', file=sys.stderr)
        return 1
    if drift:
        print('Deployment policy drift: ' + ', '.join(drift), file=sys.stderr)
        return 1
    print('Pilot deployment policy passed: authentication, isolation flags, loopback binding and health.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
