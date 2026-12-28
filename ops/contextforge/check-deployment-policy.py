"""Check ContextForge private pilot deployment controls from a trusted Docker inspect JSON stream."""
import argparse
import ipaddress
import json
import sys
from urllib.parse import parse_qs, urlsplit

MAX_BYTES = 2 * 1024 * 1024
# Expected image IDs on the authorized Linux/amd64 pilot. Runtime IDs are
# checked rather than Config.Image, which may be only a mutable local tag.
IMAGES = {
    'gateway': 'sha256:de1528cf35a072bb32366a696b9ce125f8f7770aa4edf32613bd3317fd41494f',
    'collector': 'sha256:85ac41c2db88d0df9bd6145e608a3cb023f5d8443868adbfbbf66efb51087917',
    'ingress': 'sha256:a132c20a1a75bb4126acbddd1cf6fe3395231ab20a6f7506397d1eebfd200132',
}
POLICY = {
    'AUTH_REQUIRED': 'true', 'MCP_REQUIRE_AUTH': 'true', 'MCP_CLIENT_AUTH_ENABLED': 'true',
    'TRUST_PROXY_AUTH': 'false', 'ALLOW_PUBLIC_VISIBILITY': 'false', 'PUBLIC_REGISTRATION_ENABLED': 'false',
    'SSRF_PROTECTION_ENABLED': 'true', 'SSRF_ALLOW_LOCALHOST': 'false', 'SSRF_ALLOW_PRIVATE_NETWORKS': 'false',
    'SSRF_DNS_FAIL_CLOSED': 'true', 'ENABLE_HEADER_PASSTHROUGH': 'false', 'GUNICORN_WORKERS': '1', 'CACHE_TYPE': 'memory',
}


POSTGRES_CA_PATH = '/run/contextforge/postgres-ca.pem'


def verify_compose(data, postgres_tls=False):
    """Check the base or explicitly selected TLS Compose model before startup."""
    gateway = data['services']['gateway']
    environment = gateway['environment']
    drift = [key for key, expected in POLICY.items() if environment.get(key) != expected]
    ports = gateway.get('ports') or []
    if (len(ports) != 1 or ports[0].get('host_ip') != '127.0.0.1'
            or ports[0].get('target') != 4444 or str(ports[0].get('published')) != '4444'
            or ports[0].get('protocol') != 'tcp'):
        drift.append('loopback_port_binding')
    if gateway.get('image') != 'ghcr.io/ibm/mcp-context-forge:v1.1.4@' + IMAGES['gateway']:
        drift.append('gateway_image')
    if (gateway.get('privileged') or gateway.get('network_mode') == 'host' or gateway.get('pid') == 'host'
            or gateway.get('ipc') == 'host' or gateway.get('cap_add') or gateway.get('devices')
            or gateway.get('volumes_from')):
        drift.append('gateway_runtime_limits')
    volumes = gateway.get('volumes') or []
    if postgres_tls:
        if len(volumes) != 1 or not (volumes[0].get('type') == 'bind' and volumes[0].get('source')
                and volumes[0].get('target') == POSTGRES_CA_PATH and volumes[0].get('read_only') is True
                and volumes[0].get('bind', {}).get('create_host_path') is False):
            drift.append('postgres_ca_mount')
        database = urlsplit(environment.get('DATABASE_URL', ''))
        params = parse_qs(database.query, keep_blank_values=True)
        if (database.scheme != 'postgresql+psycopg' or not database.hostname or database.path != '/contextforge'
                or database.fragment or params.get('sslmode') != ['verify-full']
                or params.get('sslrootcert') != [POSTGRES_CA_PATH]):
            drift.append('postgres_tls_url')
    elif volumes and 'gateway_runtime_limits' not in drift:
        drift.append('gateway_runtime_limits')
    return drift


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
    if container.get('Image') != IMAGES['gateway']:
        drift.append('gateway_image')
    host = container['HostConfig']
    if (container['Config'].get('User') != '10001:10001' or host.get('Privileged') is not False
            or any(host.get(key) == 'host' for key in ('NetworkMode', 'PidMode', 'IpcMode'))
            or host.get('CapAdd') or host.get('Devices') or container.get('Mounts')):
        drift.append('gateway_runtime_limits')
    bindings = host.get('PortBindings') or {}
    if set(bindings) != {'4444/tcp'} or bindings['4444/tcp'] != [{'HostIp': '127.0.0.1', 'HostPort': '4444'}]:
        drift.append('loopback_port_binding')
    if container['State'].get('Health', {}).get('Status') != 'healthy':
        drift.append('gateway_health')
    return drift


def verify_audit_network(data, ingress_ip=None):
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
    if collector.get('Image') != IMAGES['collector']:
        drift.append('collector_image')
    if ingress.get('Image') != IMAGES['ingress']:
        drift.append('ingress_image')
    if ingress_ip is not None:
        # The pilot uses a single IPv4 Tailscale address, never a wildcard bind.
        if ipaddress.ip_address(ingress_ip) not in ipaddress.ip_network('100.64.0.0/10'):
            raise ValueError('Expected the trusted pilot Tailscale IPv4 address')
        ingress_host = ingress['HostConfig']
        if ingress_host.get('PortBindings') != {'9444/tcp': [{'HostIp': ingress_ip, 'HostPort': '9444'}]}:
            drift.append('ingress_private_port')
        logs = ingress_host.get('LogConfig', {})
        if logs.get('Type') != 'json-file' or logs.get('Config', {}).get('max-size') != '5m' or logs.get('Config', {}).get('max-file') != '3':
            drift.append('ingress_log_rotation')
        if [(mount['Destination'], mount['RW']) for mount in ingress['Mounts']] != [('/pilot', False)]:
            drift.append('ingress_mounts')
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
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--compose', action='store_true', help='Check the base Compose model rendered as JSON')
    mode.add_argument('--audit-network', action='store_true', help='Verify an object containing gateway, collector, ingress and network inspect objects')
    parser.add_argument('--ingress-ip', help='With --audit-network, require the exact trusted Tailscale IPv4 binding and ingress storage limits')
    parser.add_argument('--postgres-tls', action='store_true', help='With --compose, require the single PostgreSQL CA mount and verify-full URL')
    args = parser.parse_args()
    if args.postgres_tls and not args.compose:
        parser.error('--postgres-tls requires --compose')
    if args.ingress_ip is not None and not args.audit_network:
        parser.error('--ingress-ip requires --audit-network')
    try:
        data = sys.stdin.buffer.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ValueError('Inspect stream too large')
        payload = json.loads(data)
        if args.compose:
            drift = verify_compose(payload, postgres_tls=args.postgres_tls)
        else:
            drift = verify_audit_network(payload, args.ingress_ip) if args.audit_network else verify(payload)
    except (OSError, ValueError, AttributeError, TypeError, KeyError):
        print('Could not verify private pilot deployment metadata.', file=sys.stderr)
        return 1
    if drift:
        print('Deployment policy drift: ' + ', '.join(drift), file=sys.stderr)
        return 1
    if args.compose:
        print('Compose policy passed: authentication, isolation flags, loopback binding and pinned image.')
        if args.postgres_tls:
            print('PostgreSQL TLS Compose policy passed: one read-only CA mount and explicit verify-full URL.')
    else:
        print('Pilot deployment policy passed: authentication, isolation flags, loopback binding and health.')
    if args.audit_network:
        print('Audit isolation passed: internal network membership, collector limits and read-only config mount.')
    if args.ingress_ip is not None:
        print('Ingress isolation passed: exact private socket, bounded logging and read-only config.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
