"""Verify the optional audit receiver is isolated from ordinary service containers."""
import os
from pathlib import Path
import secrets
import subprocess
import tempfile


COLLECTOR = ('otel/opentelemetry-collector:0.120.0@sha256:'
             '1daa4312b48312dbae2d543e67b77e897dd5d9c48e7651d1416cdb417026ad06')
PROBE = ('ghcr.io/ibm/mcp-context-forge:v1.1.4@sha256:'
         'de1528cf35a072bb32366a696b9ce125f8f7770aa4edf32613bd3317fd41494f')


def main():
    root = Path(__file__).resolve().parent
    name = 'cf-audit-net-' + secrets.token_hex(6)
    # Render the actual overlay, but run a synthetic client instead of the gateway and PG.
    def docker(*args, **kwargs):
        return subprocess.run(['docker', *args], check=True, timeout=45, text=True, **kwargs)

    with tempfile.TemporaryDirectory(prefix='cf-audit-network-') as temporary:
        directory = (Path(temporary) / 'data').resolve()
        directory.mkdir(mode=0o700)
        env = dict(os.environ, CONTEXTFORGE_AUDIT_DATA=str(directory),
                   DATABASE_URL='postgresql+psycopg://fixture:fixture@invalid/contextforge',
                   JWT_SECRET_KEY='fixture-only', AUTH_ENCRYPTION_SECRET='fixture-only',
                   PLATFORM_ADMIN_EMAIL='fixture@example.invalid', PLATFORM_ADMIN_PASSWORD='fixture-only',
                   DEFAULT_USER_PASSWORD='fixture-only')
        import json
        rendered = docker('compose', '-f', str(root / 'compose.yaml'), '-f', str(root / 'compose.audit.yaml'),
                          '--env-file', str(root / '.env.example'), 'config', '--format', 'json',
                          env=env, capture_output=True).stdout
        cfg = json.loads(rendered)
        gateway, audit = (cfg['services'][item] for item in ('gateway', 'contextforge-audit'))
        if (set(gateway['networks']) != {'default', 'audit_only'} or set(audit['networks']) != {'audit_only'}
                or cfg['networks']['audit_only'].get('internal') is not True or audit.get('ports')
                or audit['image'] != COLLECTOR):
            raise RuntimeError('Audit overlay network policy did not match the isolated design')
        ordinary, isolated = name + '-app', name + '-sink'
        try:
            docker('network', 'create', ordinary, stdout=subprocess.DEVNULL)
            docker('network', 'create', '--internal', isolated, stdout=subprocess.DEVNULL)
            docker('run', '-d', '--pull', 'never', '--name', name, '--network', isolated,
                   '--network-alias', 'contextforge-audit', '--read-only', '--cap-drop', 'ALL',
                   '--security-opt', 'no-new-privileges:true', '--user', '0:0',
                   '--mount', f'type=bind,source={root / "otel-audit.yaml"},target=/etc/otelcol/audit.yaml,readonly',
                   '--mount', f'type=bind,source={directory},target=/var/audit',
                   COLLECTOR, '--config=/etc/otelcol/audit.yaml', stdout=subprocess.DEVNULL)
            address = docker('inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', name,
                             capture_output=True).stdout.strip()
            code = '''import socket,sys,time
host=sys.argv[1]
for attempt in range(8):
 try:
  with socket.create_connection((host,4318),1): pass
  sys.exit(0)
 except OSError: time.sleep(.2)
sys.exit(4)'''
            # Authorized path: gateway's audit network. Negative path: ordinary
            # client-side network, against both DNS alias and the known receiver IP.
            docker('run', '--rm', '--pull', 'never', '--network', isolated, '--entrypoint', 'python3',
                   PROBE, '-c', code, 'contextforge-audit')
            for target in ('contextforge-audit', address):
                result = subprocess.run(['docker', 'run', '--rm', '--pull', 'never', '--network', ordinary,
                                         '--entrypoint', 'python3', PROBE, '-c', code, target], timeout=20)
                if result.returncode != 4:
                    raise RuntimeError('Ordinary network could reach the Collector or negative probe could not run')
            print('PASS: audit network reaches the receiver; ordinary network cannot reach it by DNS or IP.')
        finally:
            for items in (('rm', '-f', name), ('network', 'rm', isolated), ('network', 'rm', ordinary)):
                subprocess.run(['docker', *items], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)


if __name__ == '__main__':
    main()
