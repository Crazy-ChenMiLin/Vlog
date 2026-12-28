"""Read local Collector audit JSONL files and report aggregate evidence only."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import json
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


def read_counts(directory, since=None, actor_expected=None, require_success=False, strict=False):
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError('audit directory is not a real directory')
    paths = sorted(p for p in directory.iterdir() if FILENAME.fullmatch(p.name))
    if not paths or len(paths) > MAX_FILES:
        raise ValueError('unexpected audit file count')
    counts = Counter()
    attributed = 0
    cutoff = after_ns(since) if since else None
    missing_identity = restricted = invalid_shape = 0
    for path in paths:
        st = path.lstat()
        if not stat.S_ISREG(st.st_mode) or st.st_size > MAX_SIZE:
            raise ValueError('audit entry is not a bounded regular file')
        with path.open('r', encoding='utf-8') as file:
            for line in file:
                if not line.strip():
                    continue
                for resource in json.loads(line)['resourceSpans']:
                    for scope in resource['scopeSpans']:
                        for span in scope['spans']:
                            timestamp = span.get('startTimeUnixNano')
                            if isinstance(timestamp, bool) or not isinstance(timestamp, (int, str)) or not re.fullmatch(r'[0-9]{1,20}', str(timestamp)):
                                invalid_shape += 1
                                continue
                            if cutoff is not None and int(timestamp) < cutoff:
                                continue
                            attributes = span.get('attributes', [])
                            if (span.get('events') or any(RESTRICTED.search(a['key']) for a in attributes)
                                    or (strict and not strict_fields(resource, scope, span))):
                                restricted += 1
                            values = {a['key']: a['value'].get('stringValue') for a in attributes}
                            if span.get('name') != 'tool.invoke' or not values.get('tool.name') or not span.get('startTimeUnixNano'):
                                invalid_shape += 1
                                continue
                            actor = values.get('user.email')
                            if not actor or actor == 'anonymous':
                                missing_identity += 1
                                continue
                            if actor_expected is not None and actor != actor_expected:
                                continue
                            attributed += 1
                            status = (span.get('status') or {}).get('code')
                            succeeded = type(status) in (int, str) and status in (1, 'STATUS_CODE_OK')
                            if not require_success or succeeded:
                                counts[values['tool.name']] += 1
    return counts, (len(paths), attributed, missing_identity, restricted, invalid_shape)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--expect-tool', action='append', default=[], help='Require an attributable record for this tool')
    parser.add_argument('--since', help='Only count records at or after this ISO 8601 instant with timezone')
    parser.add_argument('--actor-stdin', action='store_true',
                        help='Require expected tools for the exact authenticated actor supplied over stdin')
    parser.add_argument('--require-success', action='store_true',
                        help='Require an explicit OTLP OK span for each expected tool, not an error or unset status')
    parser.add_argument('--strict-fields', action='store_true',
                        help='Check the optional Collector Contrib metadata allowlist; not for legacy core logs')
    args = parser.parse_args()
    if args.require_success and not args.expect_tool:
        parser.error('--require-success needs at least one --expect-tool')
    try:
        actor = sys.stdin.read(256).rstrip('\r\n') if args.actor_stdin else None
        if args.actor_stdin and (not actor or len(actor) > 254 or any(c.isspace() for c in actor)
                                 or actor == 'anonymous' or not args.expect_tool):
            raise ValueError('Invalid actor filter or no expected tools')
        counts, stats = read_counts(args.directory, args.since, actor, args.require_success, args.strict_fields)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        raise SystemExit('Audit verification failed: malformed files, unexpected retention bounds, or insufficient access.') from None
    files, attributed, unattributed, restricted, invalid = stats
    missing = sum(1 for tool in set(args.expect_tool) if not counts[tool])
    print(f'files={files} attributed={attributed} missing_identity={unattributed} '
          f'restricted_spans={restricted} invalid_spans={invalid} missing_expected_tools={missing}')
    raise SystemExit(0 if attributed and not (unattributed or restricted or invalid or missing) else 1)


if __name__ == '__main__':
    main()
