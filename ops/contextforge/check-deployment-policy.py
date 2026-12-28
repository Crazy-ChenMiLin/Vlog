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


def verify_audit_network(data):
    if not isinstance(data, dict) or set(data) != {'gateway', 'collector', 'ingress', 'network'}:
        raise ValueError('Expected four trusted inspect objects')
    gateway, collector, ingress, network = (data[key] for key in ('gateway', 'collector', 'ingress', 'network'))
    drift = verify([gateway])
    project = 'zhiguang-contextforge'
    internal, ordinary = project + '_audit_only', project + '_default'
    if (network['Name'] != internal or network['Internal'] is not True
            or set(network.get('Containers', {})) != {gateway['Id'], collector['Id']}):
        drift.append('audit_network_membership')
    networks = lambda item: set(item['NetworkSettings']['Networks'])
    if networks(gateway) != {ordinary, internal} or networks(collector) != {internal} or networks(ingress) != {ordinary}:
        drift.append('audit_network_attachment')
    for item, prj, service in ((collector, project, 'contextforge-audit'), (ingress, project+'-ingress', 'proxy')):
        labels = item['Config']['Labels']
        if labels.get('com.docker.compose.project') != prj or labels.get('com.docker.compose.service') != service:
            raise ValueError('Unexpected pilot container identity')
        if item['State'].get('Running') is not True:
            drift.append(service + '_state')
    host = collector['HostConfig']
    if (host.get('PortBindings') or host.get('Privileged') is not False or host.get('ReadonlyRootfs') is not True
            or host.get('CapDrop') != ['ALL'] or 'no-new-privileges:true' not in (host.get('SecurityOpt') or [])):
        drift.append('collector_runtime_limits')
    mounts = {item['Destination']: item['RW'] for item in collector['Mounts']}
    if len(collector['Mounts']) != 2 or mounts != {'/etc/otelcol/audit.yaml': False, '/var/audit': True}:
        drift.append('collector_mounts')
    return drift


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--audit-network', action='store_true', help='Verify an object containing gateway, collector, ingress and network inspect objects')
    args = parser.parse_args()
    try:
        data = sys.stdin.buffer.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError('Inspect stream too large')
        drift = (verify_audit_network if args.audit_network else verify)(json.loads(data))
    except (OSError, ValueError, AttributeError, TypeError, KeyError):
        print('Could not verify private pilot deployment metadata.', file=sys.stderr)
        return 1
    if drift:
        print('Deployment policy drift: ' + ', '.join(drift), file=sys.stderr)
        return 1
    print('Pilot deployment policy passed: authentication, isolation flags, loopback binding and health.')
    if args.audit_network:
        print('Audit isolation passed: internal network membership, collector limits and read-only config mount.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
