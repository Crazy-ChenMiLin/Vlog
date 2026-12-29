"""Read local Collector audit JSONL files and report aggregate evidence only."""
import argparse
from collections import Counter
from datetime import datetime, timedelta, timezone
import errno
import json
import os
from pathlib import Path
import re
import stat
import sys


RESTRICTED = re.compile(r'input|output|argument|payload|authorization|header|password|secret|token|body|url|cookie', re.I)
FILENAME = re.compile(r'tool-invocations(?:-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d+)?\.jsonl')
MAX_FILES = 9
MAX_SIZE = 5 * 1024 * 1024


def after_ns(value):
    instant = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if instant.utcoffset() is None:
        raise ValueError('timestamp must include its timezone')
    delta = instant - datetime(1970, 1, 1, tzinfo=timezone.utc)
    return (delta.days * 86400 + delta.seconds) * 10**9 + delta.microseconds * 1000


def strict_fields(resource, scope, span):
    """Recognize the persisted metadata allowed by the optional Contrib config."""
    resource_attrs = resource.get('resource', {}).get('attributes', [])
    scope_meta = scope.get('scope', {})
    attrs = span.get('attributes', [])
    keys = [a['key'] for a in attrs]
    return (all(a['key'] == 'service.name' for a in resource_attrs)
            and len(resource_attrs) <= 1
            and scope_meta.get('name') == 'contextforge-audit'
            and not (scope_meta.get('attributes') or scope_meta.get('version'))
            and len(keys) == len(set(keys))
            and set(keys) <= {'user.email', 'tool.name', 'server_id'}
            and all(isinstance(a['value'].get('stringValue'), str) and len(a['value']['stringValue']) <= 254 for a in attrs)
            and not ((span.get('status') or {}).get('message') or span.get('traceState') or span.get('links')))


def reject_extended_acl(path, names):
    for name in names:
        try:
            value = (os.getxattr(path, name) if isinstance(path, int)
                     else os.getxattr(path, name, follow_symlinks=False))
        except OSError as exc:
            if exc.errno == errno.ENODATA:
                continue
            raise
        if value:
            raise ValueError('Unexpected extended POSIX ACL')


def audit_files(directory, owner_only=False, reject_acl=False):
    if reject_acl and not (owner_only and sys.platform.startswith('linux') and hasattr(os, 'getxattr')):
        raise ValueError('ACL verification requires --owner-only on Linux')
    if owner_only and os.name != 'posix':
        raise ValueError('Owner-only file mode check requires POSIX')
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError('audit directory is not a real directory')
    directory_stat = directory.stat()
    if owner_only and stat.S_IMODE(directory_stat.st_mode) != 0o700:
        raise ValueError('Expected mode 0700 on the audit directory')
    if reject_acl:
        reject_extended_acl(directory, ('system.posix_acl_access', 'system.posix_acl_default'))
    paths = sorted(p for p in directory.iterdir() if FILENAME.fullmatch(p.name))
    if not paths or len(paths) > MAX_FILES:
        raise ValueError('unexpected audit file count')
    for path in paths:
        st = path.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_SIZE:
            raise ValueError('audit entry is not a bounded regular file')
        if owner_only and (stat.S_IMODE(st.st_mode) != 0o600 or st.st_uid != directory_stat.st_uid or st.st_nlink != 1):
            raise ValueError('Audit file mode, owner or link count is unexpected')
        if reject_acl:
            reject_extended_acl(path, ('system.posix_acl_access',))
    return [(path, directory_stat.st_uid) for path in paths]


def read_protected_file(path, directory_uid, owner_only, reject_acl):
    # Revalidate the opened object; rotations or path replacement may occur
    # after enumeration. O_NONBLOCK prevents a substituted FIFO from hanging.
    flags = os.O_RDONLY | getattr(os, 'O_BINARY', 0)
    if os.name == 'posix':
        flags |= os.O_NOFOLLOW | os.O_NONBLOCK
    fd = os.open(path, flags)
    with os.fdopen(fd, 'rb') as file:
        st = os.fstat(file.fileno())
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_SIZE:
            raise ValueError('Opened audit entry is not a bounded regular file')
        if owner_only and (stat.S_IMODE(st.st_mode) != 0o600 or st.st_uid != directory_uid or st.st_nlink != 1):
            raise ValueError('Opened audit file mode, owner or link count is unexpected')
        if reject_acl:
            reject_extended_acl(file.fileno(), ('system.posix_acl_access',))
        return file.read(MAX_SIZE + 1)


def route_expectation(value):
    tool, separator, server = value.partition('=')
    if not separator or not re.fullmatch(r'[A-Za-z0-9_.-]{1,254}', tool) or not re.fullmatch(r'[a-f0-9]{32}', server):
        raise argparse.ArgumentTypeError('Expected TOOL=VIRTUAL_SERVER_ID')
    return tool, server


def load_audit_file(path, owner, owner_only=False, reject_acl=False):
    data = read_protected_file(path, owner, owner_only, reject_acl)
    if len(data) > MAX_SIZE:
        raise ValueError('audit input exceeds one file')
    return data


def read_counts(directory, since=None, actor_expected=None, require_success=False, strict=False, *, stdin=None,
                routes=None, owner_only=False, reject_acl=False, retention_since=None, expired_count=None, until=None,
                trace_expected=None, snapshot=None):
    if retention_since is not None and expired_count is None:
        raise ValueError('Retention checks require a result counter')
    if stdin is not None and (owner_only or reject_acl):
        raise ValueError('File permissions cannot be checked on stdin')
    if snapshot is not None:
        if (directory is not None or stdin is not None or owner_only or reject_acl
                or not 1 <= len(snapshot) <= MAX_FILES):
            raise ValueError('Expected a bounded prevalidated snapshot')
        sources = snapshot
    else:
        sources = [stdin] if stdin is not None else audit_files(directory, owner_only, reject_acl)
    counts = Counter()
    attributed = 0
    cutoff = after_ns(since) if since else None
    end = after_ns(until) if until else None
    if end is not None and cutoff is not None and end < cutoff:
        raise ValueError('Audit window end is before its start')
    missing_identity = restricted = invalid_shape = 0
    for source in sources:
        if snapshot is not None:
            data = source
        elif stdin is None:
            path, owner = source
            data = load_audit_file(path, owner, owner_only, reject_acl)
        else:
            data = source.read(MAX_SIZE + 1)
        if len(data) > MAX_SIZE:
            raise ValueError('audit input exceeds one file')
        for line in data.split(b'\n'):
            if not line.strip():
                continue
            for resource in json.loads(line)['resourceSpans']:
                for scope in resource['scopeSpans']:
                    for span in scope['spans']:
                        timestamp = span.get('startTimeUnixNano')
                        if type(timestamp) not in (int, str) or not re.fullmatch(r'[0-9]{1,20}', str(timestamp)):
                            invalid_shape += 1
                            continue
                        if retention_since is not None and int(timestamp) < retention_since:
                            expired_count[0] += 1
                        if ((cutoff is not None and int(timestamp) < cutoff)
                                or (end is not None and int(timestamp) >= end)):
                            continue
                        attributes = span.get('attributes', [])
                        if (span.get('events') or any(RESTRICTED.search(a['key']) for a in attributes)
                                or (strict and not strict_fields(resource, scope, span))):
                            restricted += 1
                        values = {a['key']: a['value'].get('stringValue') for a in attributes}
                        if span.get('name') != 'tool.invoke' or not values.get('tool.name') or not timestamp:
                            invalid_shape += 1
                            continue
                        actor = values.get('user.email')
                        if not actor or actor == 'anonymous':
                            missing_identity += 1
                            continue
                        if actor_expected is not None and actor != actor_expected:
                            continue
                        if trace_expected is not None and span.get('traceId') != trace_expected:
                            continue
                        attributed += 1
                        status = (span.get('status') or {}).get('code')
                        succeeded = type(status) in (int, str) and status in (1, 'STATUS_CODE_OK')
                        tool = values['tool.name']
                        if routes and tool in routes and values.get('server_id') != routes[tool]:
                            continue
                        if not require_success or succeeded:
                            counts[tool] += 1
    return counts, (len(sources), attributed, missing_identity, restricted, invalid_shape)


def read_expected_actor(source):
    raw = source.read(257)
    actor = raw.removesuffix(b'\r\n') if raw.endswith(b'\r\n') else raw.removesuffix(b'\n')
    if not 0 < len(actor) <= 254:
        raise ValueError('Invalid actor filter')
    value = actor.decode('utf-8')
    if value == 'anonymous' or any(ch.isspace() or not ch.isprintable() for ch in value):
        raise ValueError('Invalid actor filter')
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('directory', type=Path, nargs='?')
    source.add_argument('--audit-stdin', action='store_true', help='Read a single bounded audit file without a local copy')
    parser.add_argument('--expect-tool', action='append', default=[], help='Require an attributable record for this tool')
    parser.add_argument('--expect-route', type=route_expectation, action='append', default=[],
                        help='Require a matching tool and virtual-server ID on the same span (TOOL=ID)')
    parser.add_argument('--expect-single', action='store_true',
                        help='Require exactly one matching record for each expected tool or route')
    parser.add_argument('--since', help='Only count records at or after this ISO 8601 instant with timezone')
    parser.add_argument('--until', help='Exclude records at or after this ISO 8601 instant with timezone')
    parser.add_argument('--trace-file', type=Path, help='Require a trace ID from a protected single-line text file')
    actor_input = parser.add_mutually_exclusive_group()
    actor_input.add_argument('--actor-stdin', action='store_true', help='Read the exact expected actor from stdin')
    actor_input.add_argument('--actor-file', type=Path, help='Read the exact expected actor from a protected text file')
    parser.add_argument('--require-success', action='store_true',
                        help='Require an explicit OTLP OK span for each expected tool, not an error or unset status')
    parser.add_argument('--strict-fields', action='store_true',
                        help='Check the optional Collector Contrib metadata allowlist; not for legacy core logs')
    parser.add_argument('--owner-only', action='store_true',
                        help='POSIX only: require a 0700 directory and 0600 single-link files with the same owner')
    parser.add_argument('--reject-extended-acl', action='store_true',
                        help='Linux only, with --owner-only: reject access ACLs and directory default ACLs')
    parser.add_argument('--max-record-age-days', type=int, choices=range(1, 366), metavar='DAYS',
                        help='Fail if any supplied span predates this age, even outside the acceptance window')
    args = parser.parse_args()
    if args.reject_extended_acl and not args.owner_only:
        parser.error('--reject-extended-acl requires --owner-only')
    if args.audit_stdin and args.owner_only:
        parser.error('--owner-only needs a POSIX directory, not stdin')
    if args.audit_stdin and args.actor_stdin:
        parser.error('Audit input and actor input cannot both use stdin')
    routes = dict(args.expect_route)
    if len(routes) != len(args.expect_route):
        parser.error('Each route expectation must have a unique tool name')
    expected = set(args.expect_tool) | routes.keys()
    if (args.require_success or args.expect_single or args.actor_stdin or args.actor_file or args.trace_file) and not expected:
        parser.error('Actor, success and single-match checks need --expect-tool or --expect-route')
    expired = [0]
    retention_since = (after_ns((datetime.now(timezone.utc) - timedelta(days=args.max_record_age_days)).isoformat())
                       if args.max_record_age_days is not None else None)
    try:
        actor = None
        if args.actor_stdin:
            actor = read_expected_actor(sys.stdin.buffer)
        elif args.actor_file:
            if args.actor_file.is_symlink() or not args.actor_file.is_file():
                raise ValueError('Expected a regular protected actor file')
            with args.actor_file.open('rb') as file:
                actor = read_expected_actor(file)
        trace = None
        if args.trace_file:
            if args.trace_file.is_symlink() or not args.trace_file.is_file():
                raise ValueError('Expected a regular protected trace file')
            with args.trace_file.open('rb') as file:
                trace = file.read(35).decode('ascii')
            if not re.fullmatch(r'[a-f0-9]{32}(?:\r?\n)?', trace) or trace[:32] == '0' * 32:
                raise ValueError('Invalid trace identifier')
            trace = trace[:32]
        counts, stats = read_counts(args.directory, args.since, actor, args.require_success, args.strict_fields,
                                   stdin=sys.stdin.buffer if args.audit_stdin else None, routes=routes,
                                   owner_only=args.owner_only, reject_acl=args.reject_extended_acl,
                                   retention_since=retention_since, expired_count=expired, until=args.until,
                                   trace_expected=trace)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        raise SystemExit('Audit verification failed: malformed files, unexpected retention bounds, or insufficient access.') from None
    files, attributed, unattributed, restricted, invalid = stats
    missing = sum(1 for tool in expected if not counts[tool])
    ambiguous = sum(1 for tool in expected if counts[tool] > 1) if args.expect_single else 0
    print(f'files={files} attributed={attributed} missing_identity={unattributed} '
          f'restricted_spans={restricted} invalid_spans={invalid} missing_expected_tools={missing}'
          + (f' expired_spans={expired[0]}' if retention_since is not None else '')
          + (f' ambiguous_expected_tools={ambiguous}' if args.expect_single else ''))
    raise SystemExit(0 if attributed and not (unattributed or restricted or invalid or missing or expired[0] or ambiguous) else 1)


if __name__ == '__main__':
    main()
