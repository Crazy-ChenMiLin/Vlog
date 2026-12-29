"""Check the catalog of a ContextForge custom dump without connecting to PostgreSQL.

Pass the decrypted archive on stdin using an authorized backup tool and a
matching pg_restore client. Catalog validation is not a full restore test.
"""
import argparse
import subprocess
import sys

REQUIRED_TABLES = frozenset({
    'alembic_version', 'email_users', 'servers', 'tools', 'server_tool_association',
    'permission_audit_log', 'email_api_tokens',
})


def matches_catalog(catalog):
    entries = {tuple(line.split()[3:7]) for line in catalog.decode('utf-8', errors='replace').splitlines()
               if line.strip() and not line.lstrip().startswith(';')}
    return all(('TABLE', 'DATA', 'public', name) in entries for name in REQUIRED_TABLES)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pg-restore', default='pg_restore', help='Trusted PostgreSQL client executable')
    args = parser.parse_args()
    try:
        result = subprocess.run([args.pg_restore, '--list'], stdin=sys.stdin.buffer,
                                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=30)
    except (OSError, subprocess.TimeoutExpired):
        print('Archive catalog could not be checked.', file=sys.stderr)
        return 1
    if result.returncode != 0 or not matches_catalog(result.stdout):
        print('Archive is unreadable or missing required ContextForge data entries.', file=sys.stderr)
        return 1
    print('Archive catalog contains the required ContextForge data entries; full restore not verified.')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
