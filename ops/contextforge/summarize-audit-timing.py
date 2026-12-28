"""Summarize successful and failed ContextForge invocation timings from trusted OTLP JSONL."""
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


def summarize(data, since_ns=0, include_outcomes=False):
    if len(data) > MAX_BYTES:
        raise ValueError('Audit input exceeds one rotated file')
    buckets = {label: {'ok': [], 'error': [], 'unset': []} for label in TOOLS.values()}
    codes = {0: 'unset', 1: 'ok', 2: 'error', 'STATUS_CODE_UNSET': 'unset',
             'STATUS_CODE_OK': 'ok', 'STATUS_CODE_ERROR': 'error'}
    for line in data.splitlines():
        if not line.strip():
            continue
        for resource in json.loads(line)['resourceSpans']:
            for scope in resource['scopeSpans']:
                for span in scope['spans']:
                    if span.get('name') != 'tool.invoke':
                        continue
                    code = (span.get('status') or {}).get('code', 0)
                    outcome = codes.get(code, 'unset') if type(code) in (int, str) else 'unset'
                    if outcome != 'ok' and not include_outcomes:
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
                    buckets[TOOLS[attributes[0]]][outcome].append(duration / 10**9)

    def metrics(values):
        return {'count': len(values), **({'min_s': round(min(values), 3),
                'median_s': round(statistics.median(values), 3), 'max_s': round(max(values), 3)} if values else {})}

    if include_outcomes:
        return {label: {outcome: metrics(values) for outcome, values in group.items()}
                for label, group in buckets.items()}
    return {label: metrics(group['ok']) for label, group in buckets.items()}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--since-ns', type=ns, default=0, help='Inclusive start cutoff in Unix nanoseconds (UTC)')
    parser.add_argument('--outcomes', action='store_true', help='Report OK, error, and unset outcomes separately')
    args = parser.parse_args()
    try:
        result = summarize(sys.stdin.buffer.read(MAX_BYTES + 1), args.since_ns, args.outcomes)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        print('Audit timing could not be verified.', file=sys.stderr)
        return 1
    print(json.dumps(result, sort_keys=True))
    return int(not all((sum(item['count'] for item in service.values()) if args.outcomes else service['count'])
                       for service in result.values()))


if __name__ == '__main__':
    raise SystemExit(main())
