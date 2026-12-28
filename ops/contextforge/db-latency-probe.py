"""Measure coarse PostgreSQL timings from the gateway network without modifying data."""
import argparse
from pathlib import Path
import re
import statistics
import sys
import time
from urllib.parse import urlsplit

import psycopg


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', type=Path, required=True, help='Read-only mount of the protected gateway state')
    parser.add_argument('--host', required=True, help='Explicit trusted PostgreSQL hostname or IP')
    parser.add_argument('--port', type=int, required=True)
    args = parser.parse_args()
    try:
        with args.env_file.open(encoding='utf-8') as file:
            text = file.read(32769)
        if len(text) > 32768:
            raise ValueError('Unexpected configuration size')
        records = re.findall(r"^DATABASE_URL='([^'\r\n]+)'$", text, re.MULTILINE)
        if len(records) != 1 or not records[0].startswith('postgresql+psycopg://'):
            raise ValueError('Unexpected database configuration')
        url = records[0].replace('postgresql+psycopg://', 'postgresql://', 1)
        target = urlsplit(url)
        if (target.hostname != args.host or target.port != args.port or target.path != '/contextforge'
                or target.username != 'contextforge_app' or not target.password or target.fragment
                or target.query not in ('', 'sslmode=disable', 'sslmode=prefer', 'sslmode=require', 'sslmode=verify-full')):
            raise ValueError('Unexpected pilot database identity')
        start = time.monotonic()
        with psycopg.connect(url, connect_timeout=8, autocommit=True,
                             options='-c default_transaction_read_only=on -c statement_timeout=3000') as connection:
            cold = time.monotonic() - start
            times = []
            for _ in range(5):
                start = time.monotonic()
                if connection.execute('SELECT 1').fetchone() != (1,):
                    raise RuntimeError('Unexpected probe response')
                times.append(time.monotonic() - start)
        print(f'cold_s={cold:.3f} warm_min_s={min(times):.3f} warm_median_s={statistics.median(times):.3f} warm_max_s={max(times):.3f}')
        return 0
    except Exception as exc:
        print(f'Database timing probe failed ({type(exc).__name__}).', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
