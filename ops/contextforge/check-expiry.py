"""Check recorded credential expirations without reading or printing tokens."""
import argparse
from datetime import datetime, timedelta, timezone
from pathlib import Path
import json


def check(report, now, warn_days):
    if not isinstance(report, dict) or set(report) != {'reader', 'pmm_viewer'}:
        raise ValueError('Expected reader and pmm_viewer expiration entries')
    ok = True
    for key, value in sorted(report.items()):
        if not isinstance(value, str):
            raise ValueError('Expiration must be ISO 8601 with timezone')
        expiry = datetime.fromisoformat(value.replace('Z', '+00:00'))
        if expiry.tzinfo is None:
            raise ValueError('Expiration must have a timezone')
        days = (expiry - now).total_seconds() / 86400
        status = 'EXPIRED' if expiry <= now else ('ROTATE' if expiry <= now + timedelta(days=warn_days) else 'OK')
        print(f'{key}: {status}; {days:.1f} days remaining; expires {expiry.astimezone(timezone.utc).isoformat()}')
        ok &= status == 'OK'
    return ok


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('report', type=Path)
    parser.add_argument('--warn-days', type=int, default=3)
    args = parser.parse_args()
    if args.warn_days < 0:
        parser.error('--warn-days must be nonnegative')
    try:
        ok = check(json.loads(args.report.read_text(encoding='utf-8')), datetime.now(timezone.utc), args.warn_days)
    except (ValueError, OSError, TypeError, OverflowError):
        raise SystemExit('Cannot verify recorded credential expiration metadata.') from None
    raise SystemExit(0 if ok else 1)


if __name__ == '__main__':
    main()
