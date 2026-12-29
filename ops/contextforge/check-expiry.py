"""Check recorded credential expirations without reading or printing tokens."""
import argparse
from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
import re
import sys
from contextlib import nullcontext


MAX_METADATA_BYTES = 4096
TIMESTAMP = re.compile(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})', re.ASCII)


def load_metadata(source):
    def unique_pairs(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                raise ValueError('Duplicate expiration metadata key')
            result[key] = value
        return result

    data = source.read(MAX_METADATA_BYTES + 1)
    if len(data) > MAX_METADATA_BYTES:
        raise ValueError('Expiration metadata exceeds limit')
    return json.loads(data.decode('utf-8-sig'), object_pairs_hook=unique_pairs)


def check(report, now, warn_days):
    if not isinstance(report, dict) or set(report) != {'reader', 'pmm_viewer'}:
        raise ValueError('Expected reader and pmm_viewer expiration entries')
    expiries = {}
    for key, value in report.items():
        if not isinstance(value, str) or not TIMESTAMP.fullmatch(value):
            raise ValueError('Expiration must be ISO 8601 with timezone')
        expiry = datetime.fromisoformat(value.replace('Z', '+00:00'))
        if expiry.utcoffset() is None:
            raise ValueError('Expiration must have a timezone')
        expiries[key] = expiry
    ok = True
    for key, expiry in sorted(expiries.items()):
        days = (expiry - now).total_seconds() / 86400
        status = 'EXPIRED' if expiry <= now else ('ROTATE' if expiry <= now + timedelta(days=warn_days) else 'OK')
        print(f'{key}: {status}; {days:.1f} days remaining; expires {expiry.astimezone(timezone.utc).isoformat()}')
        ok &= status == 'OK'
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument('report', type=Path, nargs='?')
    source.add_argument('--metadata-stdin', action='store_true', help='Read bounded expiration metadata from stdin')
    parser.add_argument('--warn-days', type=int, default=3)
    args = parser.parse_args()
    if args.warn_days < 0:
        parser.error('--warn-days must be nonnegative')
    try:
        with (nullcontext(sys.stdin.buffer) if args.metadata_stdin else args.report.open('rb')) as file:
            ok = check(load_metadata(file), datetime.now(timezone.utc), args.warn_days)
    except (ValueError, OSError, TypeError, OverflowError):
        print('Cannot verify recorded credential expiration metadata.', file=sys.stderr)
        raise SystemExit(3) from None
    raise SystemExit(0 if ok else 1)


if __name__ == '__main__':
    main()
