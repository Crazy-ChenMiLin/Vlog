"""Verify OpenResty/Nginx re-resolves a Docker gateway after its address changes."""
from pathlib import Path
import secrets
import subprocess
import tempfile
import time


IMAGE = 'nginx@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8'
PATH = '/servers/00000000000000000000000000000000/mcp'


def main():
    root = Path(__file__).resolve().parent
    prefix = 'cf-dns-' + secrets.token_hex(6)
    network = prefix + '-net'
    ingress = prefix + '-edge'
    first, second, blocker = [prefix + '-' + name for name in ('old', 'new', 'blocker')]

    def docker(*args, **kwargs):
        return subprocess.run(['docker', *args], text=True, timeout=20, check=True, **kwargs)

    def ip(name):
        return docker('inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', name,
                      capture_output=True).stdout.strip()

    def request():
        cmd = ['docker', 'exec', ingress, 'wget', '-q', '-T', '2', '-O', '-', 'http://127.0.0.1:8080' + PATH]
        return subprocess.run(cmd, capture_output=True, text=True, timeout=5)

    def expect(payload, timeout):
        expires = time.monotonic() + timeout
        while time.monotonic() < expires:
            result = request()
            if result.returncode == 0 and result.stdout == payload:
                return
            time.sleep(.2)
        raise RuntimeError('Proxy did not reach expected gateway within the recovery budget')

    with tempfile.TemporaryDirectory(prefix=prefix) as tmp:
        directory = Path(tmp)
        upstream = directory / 'upstream.conf'
        upstream.write_text('events {}\nhttp { server { listen 80; location / { return 200 "$hostname"; } } }\n', encoding='utf-8')
        config = directory / 'edge.conf'
        limits = (root / 'nginx-mcp-client.http.conf').read_text(encoding='utf-8')
        resolver = (root / 'nginx-docker-resolver.conf').read_text(encoding='utf-8')
        locations = (root / 'nginx-mcp-client.locations.conf').read_text(encoding='utf-8')
        if '127.0.0.1:4444$uri' not in locations:
            raise RuntimeError('Unexpected proxy template')
        config.write_text('events {}\nhttp {\n' + limits + '\nserver { listen 8080;\n' + resolver
                          + '\n' + locations.replace('127.0.0.1:4444$uri', 'gateway:80$uri') + '\n} }\n', encoding='utf-8')

        def start(name, conf, alias=None, address=None):
            options = ([] if alias is None else ['--network-alias', alias]) + ([] if address is None else ['--ip', address])
            docker('run', '--pull', 'never', '-d', '--name', name, '--hostname', name, '--network', network,
                   *options, '--mount', f'type=bind,source={conf.resolve()},target=/tmp/test.conf,readonly',
                   '--entrypoint', 'nginx', IMAGE, '-c', '/tmp/test.conf', '-g', 'daemon off;', stdout=subprocess.DEVNULL)

        try:
            docker('network', 'create', '--internal', network, stdout=subprocess.DEVNULL)
            start(first, upstream, alias='gateway')
            start(ingress, config)
            expect(first, 8)
            first_address = ip(first)
            ingress_started = docker('inspect', '--format', '{{.State.StartedAt}}', ingress, capture_output=True).stdout
            docker('rm', '-f', first, stdout=subprocess.DEVNULL)
            # Deliberately reserve the old address without the gateway alias.
            docker('run', '--pull', 'never', '-d', '--name', blocker, '--network', network, '--ip', first_address,
                   '--entrypoint', '/bin/sh', IMAGE, '-c', 'sleep 45', stdout=subprocess.DEVNULL)
            start(second, upstream, alias='gateway')
            if ip(second) == first_address:
                raise RuntimeError('Gateway fixture did not change IP')
            expect(second, 12)
            if docker('inspect', '--format', '{{.State.StartedAt}}', ingress, capture_output=True).stdout != ingress_started:
                raise RuntimeError('Ingress restarted during DNS refresh')
            print('PASS: gateway changed Docker IP; ingress reached replacement without restarting.')
        finally:
            subprocess.run(['docker', 'rm', '-f', ingress, first, second, blocker], capture_output=True, timeout=20)
            subprocess.run(['docker', 'network', 'rm', network], capture_output=True, timeout=20)


if __name__ == '__main__':
    main()
