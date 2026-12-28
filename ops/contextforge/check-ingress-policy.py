"""Check the known self-contained private OpenResty pilot config (not a general Nginx parser)."""
import argparse
import ipaddress
import re
import sys

MAX_BYTES = 64 * 1024


def verify(config, source, servers):
    if ipaddress.ip_address(source) not in ipaddress.ip_network('100.64.0.0/10'):
        raise ValueError('Expected a Tailscale IPv4 source')
    if not servers or len(servers) != len(set(servers)) or any(not re.fullmatch(r'[a-f0-9]{32}', item) for item in servers):
        raise ValueError('Expected distinct virtual server IDs')
    body = '\n'.join(line for line in config.splitlines() if not line.lstrip().startswith('#'))
    failures = []
    if re.search(r'(?:^|[;{}])\s*(?:include|real_ip_header|set_real_ip_from|satisfy)\s+', body, re.M):
        failures.append('unexpected_indirection_or_ip_override')
    if re.findall(r'\b(allow|deny)\s+([^;\s]+)\s*;', body) != [('allow', source), ('deny', 'all')]:
        failures.append('source_allowlist')
    locations = re.findall(r'^\s*location\s+([^{}\n]+)\{', body, re.M)
    expected = {'/'} | {f'= /servers/{item}/mcp' for item in servers}
    normalized = [' '.join(item.split()) for item in locations]
    if len(normalized) != len(expected) or set(normalized) != expected or not re.search(r'^\s*location\s+/\s*\{\s*return\s+404\s*;\s*\}', body, re.M):
        failures.append('exact_route_allowlist')
    for server in servers:
        location = re.search(r'^\s*location\s*=\s*/servers/' + server + r'/mcp\s*\{([^{}]*)\}', body, re.M)
        if not location or not re.search(r'^\s*proxy_pass\s+http://gateway:4444\$uri\s*;\s*$', location[1], re.M):
            failures.append('normalized_proxy_route')
            break
    return failures


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--allow-source', required=True)
    parser.add_argument('--server-id', required=True, action='append')
    args = parser.parse_args()
    try:
        raw = sys.stdin.buffer.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError('Configuration exceeds limit')
        failures = verify(raw.decode('utf-8'), args.allow_source, args.server_id)
    except (OSError, ValueError):
        print('Ingress policy could not be verified.', file=sys.stderr)
        return 1
    if failures:
        print('Ingress policy drift: ' + ', '.join(failures), file=sys.stderr)
        return 1
    print('Ingress config matches the expected source, exact routes, normalized forwarding and fallback.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
