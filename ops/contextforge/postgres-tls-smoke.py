"""Verify the preflight's PostgreSQL TLS identity gate against a disposable cluster."""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import sys
import tempfile
import time

import preflight


PG = 'postgres:19-alpine@sha256:89b4108c50afe016d8515d3476fe68f73c8b2a316d445b08498e14e74451448e'
CLIENT = 'ghcr.io/ibm/mcp-context-forge:v1.1.4@sha256:de1528cf35a072bb32366a696b9ce125f8f7770aa4edf32613bd3317fd41494f'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--openssl', default='openssl')
    args = parser.parse_args()
    prefix = 'cf-pg-tls-' + secrets.token_hex(6)
    network, server, gateway = prefix + '-net', prefix + '-db', prefix + '-gateway'
    password = secrets.token_hex(24)
    admin_password = 'Aa!7' + secrets.token_hex(24)

    def docker(*cmd, **kwargs):
        return subprocess.run(['docker', *cmd], timeout=30, check=True, **kwargs)

    with tempfile.TemporaryDirectory(prefix=prefix) as temp:
        root = Path(temp)

        def openssl(*cmd):
            subprocess.run([args.openssl, *cmd], cwd=root, check=True, timeout=10, capture_output=True)

        for ca in ('trusted', 'other'):
            openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', f'/CN=Fixture {ca} CA',
                    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign',
                    '-keyout', ca + '.key', '-out', ca + '.pem')
        openssl('req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=fixture-db', '-keyout', 'server.key', '-out', 'server.csr')
        (root / 'leaf.ext').write_text('subjectAltName=DNS:fixture-db\nextendedKeyUsage=serverAuth\n', encoding='ascii')
        openssl('x509', '-req', '-in', 'server.csr', '-CA', 'trusted.pem', '-CAkey', 'trusted.key', '-CAcreateserial',
                '-days', '1', '-extfile', 'leaf.ext', '-out', 'server.pem')
        pem_names = ('server.pem', 'server.key', 'trusted.pem', 'other.pem')
        mounts = {n: f'type=bind,source={root / n},target=/fixture/{n},readonly' for n in pem_names}
        # Do not mount either CA private key. Server key gets PG's expected 0600 mode inside disposable tmpfs.
        bootstrap = ('install -m 0600 -o postgres -g postgres /fixture/server.key /tmp/pg-key; '
                     'exec docker-entrypoint.sh postgres -c ssl=on '
                     '-c ssl_cert_file=/fixture/server.pem -c ssl_key_file=/tmp/pg-key')
        client_code = ('import os,sys; os.environ["DATABASE_URL"]=sys.stdin.readline().strip(); '
                       'os.environ["CACHE_TYPE"]="memory"; exec(sys.stdin.read())')
        try:
            docker('network', 'create', '--internal', network, capture_output=True)
            docker('run', '-d', '--pull', 'never', '--name', server, '--network', network,
                   '--network-alias', 'fixture-db', '--network-alias', 'wrong-db',
                   '--tmpfs', '/var/lib/postgresql', '--tmpfs', '/tmp', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust',
                   '--mount', mounts['server.pem'], '--mount', mounts['server.key'],
                   '--entrypoint', 'sh', PG, '-ec', bootstrap, capture_output=True)
            for _ in range(25):
                ready = subprocess.run(['docker', 'exec', server, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'],
                                       capture_output=True, timeout=4)
                if ready.returncode == 0:
                    break
                time.sleep(.5)
            else:
                raise RuntimeError('TLS fixture did not become ready')
            sql = ['exec', '-i', server, 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'postgres']
            docker(*sql, input=f"CREATE ROLE contextforge_app LOGIN PASSWORD '{password}';\n"
                               "CREATE DATABASE contextforge OWNER contextforge_app;\n"
                               "REVOKE CONNECT ON DATABASE contextforge FROM PUBLIC;\n",
                   text=True, capture_output=True)
            # Replace bootstrap trust once the fixture role exists: local
            # maintenance uses the socket, TCP requires both TLS and SCRAM.
            docker('exec', '-i', '--user', 'postgres', server, 'sh', '-ec',
                   'cat > "$PGDATA/pg_hba.conf"; pg_ctl reload -D "$PGDATA" -s',
                   input='local all all trust\nhostssl all all all scram-sha-256\nhostnossl all all all reject\n',
                   text=True, capture_output=True)
            time.sleep(.5)
            for host, root_cert, credential, expected in (('fixture-db', 'trusted.pem', password, 0),
                    ('fixture-db', 'other.pem', password, 1), ('wrong-db', 'trusted.pem', password, 1),
                    ('fixture-db', 'trusted.pem', 'incorrect-fixture-password', 1)):
                url = (f'postgresql+psycopg://contextforge_app:{credential}@{host}/contextforge'
                       f'?sslmode=verify-full&sslrootcert=/fixture/{root_cert}')
                r = subprocess.run(['docker', 'run', '--rm', '-i', '--pull', 'never', '--network', network,
                                    '--mount', mounts[root_cert], '--entrypoint', 'python3', CLIENT,
                                    '-c', client_code, '--require-postgres-verify-full'],
                                   input=url + '\n' + preflight.PROBE, text=True, capture_output=True, timeout=20)
                marker = 'TLS active=True' if expected == 0 else 'FAIL: PostgreSQL readiness check failed (OperationalError)'
                if r.returncode != expected or marker not in r.stdout:
                    raise RuntimeError('Expected TLS identity case did not match preflight result: ' +
                                       str(r.returncode) + ' ' + r.stdout.strip())
            plaintext = subprocess.run(['docker', 'run', '--rm', '-i', '--pull', 'never', '--network', network,
                                       '--entrypoint', 'python3', CLIENT, '-c', client_code],
                                       input=(f'postgresql+psycopg://contextforge_app:{password}@fixture-db/contextforge'
                                              '?sslmode=disable\n' + preflight.PROBE),
                                       text=True, capture_output=True, timeout=20)
            if plaintext.returncode != 1 or 'FAIL: PostgreSQL readiness check failed (OperationalError)' not in plaintext.stdout:
                raise RuntimeError('TLS-only fixture did not reject plaintext transport')
            print('PASS: native TLS/SCRAM accepts the correct identity and rejects wrong CA, hostname, password and plaintext.')
            # Run the unmodified gateway startup/migrations using the same verified
            # connection path. No host port, production secrets or network egress.
            trust_path = '/run/contextforge/postgres-ca.pem'
            tls_url = (f'postgresql+psycopg://contextforge_app:{password}@fixture-db/contextforge'
                       f'?sslmode=verify-full&sslrootcert={trust_path}')
            repo = Path(__file__).resolve().parent
            compose = ['compose', '--env-file', str(repo / '.env.example'), '-f', str(repo / 'compose.yaml'),
                       '-f', str(repo / 'compose.postgres-tls.yaml')]
            rendered = docker(*compose, 'config', '--format', 'json', capture_output=True, text=True,
                              env=dict(os.environ, DATABASE_URL=tls_url, CONTEXTFORGE_POSTGRES_CA_FILE=str(root / 'trusted.pem'),
                                       JWT_SECRET_KEY='fixture', AUTH_ENCRYPTION_SECRET='fixture',
                                       PLATFORM_ADMIN_PASSWORD='fixture', PLATFORM_ADMIN_EMAIL='fixture@example.com',
                                       DEFAULT_USER_PASSWORD='fixture')).stdout
            guard = [sys.executable, str(repo / 'check-deployment-policy.py'), '--compose', '--postgres-tls']
            subprocess.run(guard, input=rendered, text=True, check=True, timeout=10)
            model = json.loads(rendered)
            [trust] = model['services']['gateway']['volumes']
            model['services']['gateway']['volumes'][0]['read_only'] = False
            rejected = subprocess.run(guard, input=json.dumps(model), text=True, capture_output=True, timeout=10)
            if rejected.returncode != 1 or 'postgres_ca_mount' not in rejected.stderr:
                raise RuntimeError('A writable CA mount passed the static TLS deployment guard')
            trust['read_only'] = True
            if (trust['target'] != trust_path or Path(trust['source']) != root / 'trusted.pem'
                    or not trust['read_only'] or trust['bind']['create_host_path'] is not False):
                raise RuntimeError('TLS overlay must mount only the existing CA file read-only')
            trust_mount = f"type=bind,source={trust['source']},target={trust['target']},readonly"
            for url, status, message in (
                    (tls_url, 0, 'TLS active=True'),
                    (tls_url.replace(trust_path, '/fixture/trusted.pem'), 1, 'requires the mounted sslrootcert path'),
                    (tls_url.split('&sslrootcert=', 1)[0], 1, 'requires the mounted sslrootcert path')):
                result = subprocess.run(['docker', 'run', '--rm', '-i', '--pull', 'never', '--network', network,
                                         '--mount', trust_mount, '--mount', mounts['trusted.pem'], '--entrypoint', 'python3', CLIENT,
                                         '-c', client_code, '--require-postgres-verify-full', '--postgres-tls-overlay'],
                                        input=url + '\n' + preflight.PROBE, text=True, capture_output=True, timeout=20)
                if result.returncode != status or message not in result.stdout:
                    raise RuntimeError('TLS overlay preflight did not enforce the mounted trust path')
            print('PASS: preflight requires the configured CA mount even when an alternate trusted CA file exists.')
            # This file holds only a generated password for the temporary cluster.
            env_file = root / 'fixture.env'
            with os.fdopen(os.open(env_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w', encoding='ascii') as file:
                file.write('DATABASE_URL=' + tls_url + '\nPLATFORM_ADMIN_PASSWORD=' + admin_password + '\n')
            starter = ('import os,secrets; '
                       'os.environ.update({k:"Aa!7"+secrets.token_hex(32) for k in '
                       '("JWT_SECRET_KEY","AUTH_ENCRYPTION_SECRET","DEFAULT_USER_PASSWORD")}); '
                       'os.execv("./docker-entrypoint.sh",["./docker-entrypoint.sh"])')
            docker('run', '-d', '--pull', 'never', '--name', gateway, '--network', network,
                   '--env-file', str(env_file), '--mount', trust_mount, '--entrypoint', 'python3',
                   '-e', 'HOST=127.0.0.1', '-e', 'CACHE_TYPE=memory', '-e', 'GUNICORN_WORKERS=1',
                   '-e', 'MCP_REQUIRE_AUTH=true', '-e', 'AUTH_REQUIRED=true', '-e', 'EMAIL_AUTH_ENABLED=true',
                   '-e', 'MCPGATEWAY_ADMIN_API_ENABLED=true', '-e', 'MCP_CLIENT_AUTH_ENABLED=true',
                   '-e', 'PLATFORM_ADMIN_EMAIL=fixture@example.com', CLIENT, '-c', starter,
                   text=True, capture_output=True)
            health = ('import json,urllib.request; r=urllib.request.urlopen("http://127.0.0.1:4444/health",timeout=2); '
                      'assert json.load(r)["status"]=="healthy"')
            for _ in range(35):
                check = subprocess.run(['docker', 'exec', gateway, 'python3', '-c', health],
                                       capture_output=True, timeout=4)
                if check.returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError('Actual gateway did not become healthy with the verified database connection')
            gateway_check = '''import json,sys,urllib.request,urllib.error
base = 'http://127.0.0.1:4444'
payload = json.dumps({'email': 'fixture@example.com', 'password': sys.stdin.readline().strip()}).encode()
with urllib.request.urlopen(urllib.request.Request(base+'/auth/email/login', data=payload,
                            headers={'Content-Type':'application/json'}), timeout=5) as response:
    token = json.load(response)['access_token']
assert token
with urllib.request.urlopen(urllib.request.Request(base+'/servers',
                            headers={'Authorization':'Bearer '+token}), timeout=5) as response:
    data = json.load(response)
    assert isinstance(data,(dict,list))
request = urllib.request.Request(base+'/mcp', data=b'{"jsonrpc":"2.0","id":1,"method":"initialize"}',
                                 headers={'Content-Type':'application/json','Accept':'application/json, text/event-stream'})
try:
    with urllib.request.urlopen(request, timeout=5):
        raise RuntimeError('Anonymous MCP request unexpectedly allowed')
except urllib.error.HTTPError as exc:
    assert exc.code in (401,403)
'''
            operations = subprocess.run(['docker', 'exec', '-i', gateway, 'python3', '-c', gateway_check],
                                        input=admin_password + '\n', text=True, capture_output=True, timeout=20)
            if operations.returncode:
                statuses = re.findall(r'HTTP Error [0-9]{3}', operations.stderr)
                raise RuntimeError('Gateway requests failed: ' + (statuses[-1] if statuses else 'unexpected response'))
            session = docker(*sql, '-At', input="SELECT count(*)>0 AND bool_and(COALESCE(s.ssl,false)) "
                             "FROM pg_stat_activity a LEFT JOIN pg_stat_ssl s USING (pid) "
                             "WHERE a.usename='contextforge_app' AND a.datname='contextforge';\n",
                             text=True, capture_output=True)
            if session.stdout.strip() != 't':
                raise RuntimeError('Expected every live gateway database session to use native TLS')
            print('PASS: real ContextForge startup and database sessions use verified native PostgreSQL TLS.')
        finally:
            subprocess.run(['docker', 'rm', '-f', '-v', gateway], timeout=15, capture_output=True)
            subprocess.run(['docker', 'rm', '-f', '-v', server], timeout=15, capture_output=True)
            subprocess.run(['docker', 'network', 'rm', network], timeout=15, capture_output=True)


if __name__ == '__main__':
    main()
