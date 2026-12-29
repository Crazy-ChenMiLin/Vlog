"""Check database/cache readiness from the gateway image without starting the gateway."""
import argparse
from pathlib import Path
import subprocess

# Executed by the gateway image's Python, with its Compose environment.
PROBE = r'''
import os
import sys
from urllib.parse import urlsplit


def check_postgres():
    import psycopg

    url = os.environ.get('DATABASE_URL', '')
    prefix = 'postgresql+psycopg://'
    strict_tls = '--require-postgres-verify-full' in sys.argv
    try:
        if not url.startswith(prefix) or urlsplit(url).path != '/contextforge':
            print('FAIL: expected a dedicated contextforge database using postgresql+psycopg://')
            return False
        address = 'postgresql://' + url[len(prefix):]
        if strict_tls:
            info = psycopg.conninfo.conninfo_to_dict(address)
            if info.get('sslmode') != 'verify-full':
                print('FAIL: PostgreSQL DATABASE_URL must explicitly set sslmode=verify-full')
                return False
            if '--postgres-tls-overlay' in sys.argv and info.get('sslrootcert') != '/run/contextforge/postgres-ca.pem':
                print('FAIL: PostgreSQL TLS overlay requires the mounted sslrootcert path in DATABASE_URL')
                return False
        with psycopg.connect(address, connect_timeout=5,
                             options='-c statement_timeout=5000', autocommit=True) as conn:
            with conn.transaction():
                conn.execute('SET TRANSACTION READ ONLY')
                (db, is_super, create_role, create_db, bypass_rls, replication, has_membership,
                 writable_server, schema_create, tls, public_connect, foreign_owner, public_schema_create) = conn.execute("""
                    SELECT current_database(), rolsuper, rolcreaterole, rolcreatedb, rolbypassrls, rolreplication,
                           EXISTS (SELECT 1 FROM pg_auth_members WHERE member = pg_roles.oid),
                           NOT pg_is_in_recovery(), has_schema_privilege(current_user, current_schema(), 'CREATE'),
                           COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()), false),
                           EXISTS (SELECT 1 FROM pg_database d
                                   CROSS JOIN LATERAL aclexplode(COALESCE(d.datacl, acldefault('d', d.datdba))) acl
                                   WHERE d.datname = current_database() AND acl.grantee = 0
                                       AND acl.privilege_type = 'CONNECT'),
                           EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                   WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p', 'S')
                                         AND c.relowner <> pg_roles.oid
                                         AND NOT EXISTS (SELECT 1 FROM pg_depend d
                                                         WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
                                                               AND d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e')),
                           EXISTS (SELECT 1 FROM pg_namespace n
                                   CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) acl
                                   WHERE n.nspname = current_schema() AND acl.grantee = 0
                                         AND acl.privilege_type = 'CREATE')
                      FROM pg_roles WHERE rolname = current_user
                """).fetchone()
        if db != 'contextforge' or any((is_super, create_role, create_db, bypass_rls, replication, has_membership)):
            print('FAIL: PostgreSQL database or role does not match the least-privilege pilot requirements')
            return False
        if public_connect:
            print('FAIL: PostgreSQL still grants PUBLIC CONNECT on the dedicated database')
            return False
        if not (writable_server and schema_create):
            print('FAIL: PostgreSQL is in recovery or the active schema does not allow migrations')
            return False
        if public_schema_create:
            print('FAIL: active schema still grants CREATE to PUBLIC')
            return False
        if foreign_owner:
            print('FAIL: active schema contains non-extension tables or sequences not owned by the gateway role')
            return False
        if (strict_tls or '--require-postgres-tls' in sys.argv) and not tls:
            print('FAIL: PostgreSQL native TLS is required but not active')
            return False
        print(f'PASS: dedicated PostgreSQL database is reachable; role checks passed; TLS active={tls}')
        return True
    except Exception as exc:
        # Driver messages can contain usernames, internal hostnames or connection strings.
        print(f'FAIL: PostgreSQL readiness check failed ({type(exc).__name__})')
        return False


def check_cache():
    mode = os.environ.get('CACHE_TYPE', 'memory')
    if mode == 'memory':
        print('SKIP: memory cache selected; no Redis connection made')
        return True
    if mode != 'redis':
        print('FAIL: expected CACHE_TYPE=memory or redis')
        return False
    from redis import Redis

    url = os.environ.get('REDIS_URL', '')
    try:
        dest = urlsplit(url)
        if (dest.scheme not in ('redis', 'rediss') or not (dest.hostname and dest.username and dest.password)
                or dest.username.lower() == 'default'):
            print('FAIL: Redis requires a server URL and a dedicated non-default ACL user')
            return False
        if dest.hostname in ('localhost', '127.0.0.1', '::1'):
            print('FAIL: Redis must be reachable outside the gateway container loopback')
            return False
        with Redis.from_url(url, socket_connect_timeout=5, socket_timeout=5) as client:
            if client.ping() is not True:
                print('FAIL: Redis PING did not succeed')
                return False
        print('PASS: Redis PING succeeded; command, key and channel ACL isolation still needs separate validation')
        return True
    except Exception as exc:
        print(f'FAIL: Redis readiness check failed ({type(exc).__name__})')
        return False


pg_ok = check_postgres()
cache_ok = check_cache()
sys.exit(0 if pg_ok and cache_ok else 1)
'''


def probe(compose=None, env=None, *, require_postgres_tls=False, require_postgres_verify_full=False,
          postgres_tls_overlay=False):
    root = Path(__file__).resolve().parent
    compose = compose or ['docker', 'compose', '-f', 'compose.yaml']
    flags = ['--require-postgres-tls'] if require_postgres_tls else []
    if require_postgres_verify_full or postgres_tls_overlay:
        flags.append('--require-postgres-verify-full')
    if postgres_tls_overlay:
        flags.append('--postgres-tls-overlay')
    return subprocess.run([*compose, 'run', '--rm', '--no-deps', '--entrypoint', 'python3',
                           'gateway', '-c', PROBE, *flags], cwd=root, env=env, timeout=90).returncode


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--require-postgres-tls', action='store_true', help='Fail unless the actual database session negotiated native TLS')
    parser.add_argument('--require-postgres-verify-full', action='store_true',
                        help='Require sslmode=verify-full in the URL and a verified native TLS session')
    parser.add_argument('--postgres-tls-overlay', action='store_true',
                        help='Mount the configured PostgreSQL CA using the deployment overlay; implies verify-full')
    args = parser.parse_args()
    compose = (['docker', 'compose', '-f', 'compose.yaml', '-f', 'compose.postgres-tls.yaml']
               if args.postgres_tls_overlay else None)
    if probe(compose, require_postgres_tls=args.require_postgres_tls,
             require_postgres_verify_full=args.require_postgres_verify_full,
             postgres_tls_overlay=args.postgres_tls_overlay) != 0:
        raise SystemExit('ContextForge preflight failed. Review the redacted checks above.')


if __name__ == '__main__':
    # Avoid including a command or container environment in an error traceback.
    try:
        main()
    except (subprocess.SubprocessError, OSError):
        raise SystemExit('ContextForge preflight failed. Review the redacted checks above.') from None
