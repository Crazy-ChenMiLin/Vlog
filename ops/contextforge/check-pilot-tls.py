"""Verify the private ingress TLS chain, endpoint identity and leaf expiry."""
import argparse
from datetime import datetime, timedelta, timezone
from pathlib import Path
import socket
import ssl
import sys
from urllib.parse import urlsplit


def leaf_window(not_after, now, warn_days):
    expiry = datetime.fromtimestamp(ssl.cert_time_to_seconds(not_after), timezone.utc)
    remaining = expiry - now
    status = 'EXPIRED' if remaining <= timedelta(0) else ('ROTATE' if remaining <= timedelta(days=warn_days) else 'OK')
    return status, expiry, remaining.total_seconds() / 86400


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--origin', required=True)
    parser.add_argument('--ca-file', type=Path, required=True)
    parser.add_argument('--warn-days', type=int, default=14, choices=range(366), metavar='DAYS')
    args = parser.parse_args()
    try:
        origin = urlsplit(args.origin)
        port = origin.port or 443
        if (origin.scheme != 'https' or not origin.hostname or origin.username is not None
                or origin.path or origin.query or origin.fragment):
            parser.error('Use the trusted private HTTPS origin without path, credentials, query, or fragment')
        # Use only the explicit trust bundle; do not silently fall back to system roots.
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
        context.load_verify_locations(cafile=str(args.ca_file))
        with socket.create_connection((origin.hostname, port), timeout=8) as connection:
            with context.wrap_socket(connection, server_hostname=origin.hostname) as peer:
                certificate = peer.getpeercert()
                status, expiry, days = leaf_window(certificate['notAfter'], datetime.now(timezone.utc), args.warn_days)
                protocol = peer.version()
        print(f'TLS leaf: {status}; {days:.1f} days remaining; expires {expiry.isoformat()}; protocol {protocol}')
        return 0 if status == 'OK' else 1
    except (OSError, ValueError, KeyError, OverflowError) as exc:
        print(f'TLS verification failed ({type(exc).__name__}).', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
