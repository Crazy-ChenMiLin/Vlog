"""Summarize successful ContextForge invocation durations from trusted OTLP JSONL on stdin."""
import argparse
import json
import re
import statistics
import sys

MAX_BYTES = 5 * 1024 * 1024
TOOLS = {'zhiguang-get-site-directory': 'Zhiguang', 'pmm-monitoring-pmm-list-services': 'PMM'}


def ns(value):
    if type(value) not in (str, int) or not re.fullmatch(r'[0-9]{1,20}', str(value)):
        raise ValueError('Invalid span timestamp')
    return int(value)


def summarize(data, since_ns=0):
    if len(data) > MAX_BYTES:
        raise ValueError('Audit input exceeds one rotated file')
    buckets = {label: [] for label in TOOLS.values()}
    for line in data.splitlines():
        if not line.strip():
            continue
        for resource in json.loads(line)['resourceSpans']:
            for scope in resource['scopeSpans']:
                for span in scope['spans']:
                    code = (span.get('status') or {}).get('code')
                    if span.get('name') != 'tool.invoke' or type(code) not in (int, str) or code not in (1, 'STATUS_CODE_OK'):
                        continue
                    attributes = [a['value'].get('stringValue') for a in span.get('attributes', []) if a['key'] == 'tool.name']
                    if len(attributes) != 1 or attributes[0] not in TOOLS:
                        continue
                    start = ns(span['startTimeUnixNano'])
                    if start < since_ns:
                        continue
                    duration = ns(span['endTimeUnixNano']) - start
                    if duration < 0:
                        raise ValueError('Invocation ended before it started')
                    buckets[TOOLS[attributes[0]]].append(duration / 10**9)
    return {label: {'count': len(values), **({'min_s': round(min(values), 3),
             'median_s': round(statistics.median(values), 3), 'max_s': round(max(values), 3)} if values else {})}
            for label, values in buckets.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--since-ns', type=ns, default=0, help='Inclusive start cutoff in Unix nanoseconds (UTC)')
    args = parser.parse_args()
    try:
        result = summarize(sys.stdin.buffer.read(MAX_BYTES + 1), args.since_ns)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        print('Audit timing could not be verified.', file=sys.stderr)
        return 1
    print(json.dumps(result, sort_keys=True))
    return int(not all(service['count'] for service in result.values()))


if __name__ == '__main__':
    raise SystemExit(main())
