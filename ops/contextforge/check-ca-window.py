"""Check every certificate's expiry in a private trust bundle using OpenSSL."""
import argparse
from datetime import datetime, timezone
from pathlib import Path
import re
import subprocess
import sys


PEM = re.compile(rb'-----BEGIN CERTIFICATE-----\s+[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----')
MAX_BYTES = 64 * 1024
MAX_CERTIFICATES = 16


def certificates(data):
    if len(data) > MAX_BYTES:
        raise ValueError('CA bundle too large')
    blocks = PEM.findall(data)
    if not 1 <= len(blocks) <= MAX_CERTIFICATES or PEM.sub(b'', data).strip():
        raise ValueError('Expected a bounded PEM certificate-only bundle')
    return blocks


def check(path, warn_days, openssl, require_ca=False):
    with path.open('rb') as file:
        blocks = certificates(file.read(MAX_BYTES + 1))
    now = datetime.now(timezone.utc)
    expiries = []
    ca_count = 0
    for cert in blocks:
        result = subprocess.run([openssl, 'x509', '-noout', '-enddate', '-ext', 'basicConstraints'],
                                input=cert + b'\n', capture_output=True, timeout=5, check=True)
        text = result.stdout.decode('ascii')
        match = re.search(r'^notAfter=(.+) GMT$', text, re.MULTILINE)
        if not match:
            raise ValueError('Certificate has no readable expiry')
        ca_count += bool(re.search(r'^\s*CA:TRUE\s*$', text, re.MULTILINE))
        # OpenSSL's ASN.1 date output uses English month names regardless of locale.
        months = {name: i for i, name in enumerate('Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(), 1)}
        month, day, clock, year = match[1].split()
        hour, minute, second = map(int, clock.split(':'))
        expiries.append(datetime(int(year), months[month], int(day), hour, minute, second, tzinfo=timezone.utc))
    if require_ca and ca_count != len(expiries):
        raise ValueError('Not all certificates declare CA:TRUE')
    days = (min(expiries) - now).total_seconds() / 86400
    status = 'EXPIRED' if days <= 0 else 'ROTATE' if days <= warn_days else 'OK'
    print(f'Trust bundle: {status}; certificates={len(expiries)}; CA certificates={ca_count}; '
          f'earliest expiry={min(expiries).isoformat()}; {days:.1f} days remaining')
    return 0 if status == 'OK' else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('ca_file', type=Path)
    parser.add_argument('--warn-days', type=int, default=14, choices=range(366), metavar='DAYS')
    parser.add_argument('--openssl', default='openssl', help='Path to the OpenSSL executable')
    parser.add_argument('--require-ca', action='store_true', help='Require every certificate to declare CA:TRUE')
    args = parser.parse_args()
    try:
        return check(args.ca_file, args.warn_days, args.openssl, args.require_ca)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as exc:
        print(f'CA bundle check failed ({type(exc).__name__}).', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
