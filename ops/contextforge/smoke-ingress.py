"""Check the client vhost path allowlist using a disposable nginx container."""
from pathlib import Path
import subprocess


def main():
    root = Path(__file__).resolve().parent
    limits = (root / 'nginx-mcp-client.http.conf').read_bytes()
    locations = (root / 'nginx-mcp-client.locations.conf').read_bytes()
    config = limits + b'\nserver { listen 8080;\n' + locations + b'\n}\n'
    script = r'''
set -eu
{
    echo 'events {}'
    echo 'http { server { listen 4444; location = /servers/00000000000000000000000000000000/mcp { if ($args != "") { return 400; } return 204; } location / { return 404; } }'
    cat
    echo '}'
} >/tmp/smoke-nginx.conf
nginx -t -c /tmp/smoke-nginx.conf
nginx -c /tmp/smoke-nginx.conf
allowed=/servers/00000000000000000000000000000000/mcp
# BusyBox wget succeeds on the 204 served by the stub gateway.
wget -q -O /dev/null "http://127.0.0.1:8080$allowed"
wget -q -O /dev/null "http://127.0.0.1:8080$allowed?unused=1"
wget -q -O /dev/null --post-data '{}' "http://127.0.0.1:8080$allowed"
for path in /mcp /admin /admin/login /rpc /tools /servers/another/mcp "$allowed/"; do
    result=$(wget -S -O /dev/null "http://127.0.0.1:8080$path" 2>&1 || true)
    case "$result" in
        *'404 Not Found'*) ;;
        *) printf '%s\n' "FAIL: $path was not blocked with HTTP 404"; exit 1 ;;
    esac
done
printf '%s\n' 'PASS: nginx forwards the exact approved MCP path and returns 404 for all unapproved paths.'

# Exercise only the disposable loopback proxy. A stub upstream always returns 204.
large=$(head -c 270336 /dev/zero | tr '\000' 'x')
# BusyBox wget --post-file avoids OS argv limits on payload size.
printf '%s' "$large" >/tmp/large-mcp-body
out=$(wget -S -O /dev/null --post-file /tmp/large-mcp-body "http://127.0.0.1:8080$allowed" 2>&1 || true)
case "$out" in
    *'413 Request Entity Too Large'*) ;;
    *) echo 'FAIL: expected HTTP 413 for oversized input'; exit 1 ;;
esac

pids=''
for i in $(seq 1 32); do
    (wget -S -O /dev/null --post-data '{}' "http://127.0.0.1:8080$allowed" >"/tmp/mcp-limit-$i" 2>&1 || true) &
    pids="$pids $!"
done
for pid in $pids; do wait "$pid"; done
grep -q '204 No Content' /tmp/mcp-limit-* || { echo 'FAIL: no request forwarded during burst'; exit 1; }
grep -q '429 Too Many Requests' /tmp/mcp-limit-* || { echo 'FAIL: no HTTP 429 from burst'; exit 1; }
sleep 1
wget -q -O /dev/null --post-data '{}' "http://127.0.0.1:8080$allowed"
printf '%s\n' 'PASS: oversized input returns 413, excess requests return 429, and service recovers.'
'''
    subprocess.run(['docker', 'run', '--rm', '--network', 'none', '-i', '--entrypoint', '/bin/sh',
                    'nginx@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8',
                    '-c', script],
                   input=config.replace(b'\r\n', b'\n'), check=True, timeout=90)


if __name__ == '__main__':
    main()
