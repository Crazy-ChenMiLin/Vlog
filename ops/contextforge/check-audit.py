"""Read local Collector audit JSONL files and report aggregate evidence only."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import stat
import sys


RESTRICTED = re.compile(r'input|output|argument|payload|authorization|header|password|secret|token|body|url|cookie', re.I)
FILENAME = re.compile(r'tool-invocations(?:-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d+)?\.jsonl')
MAX_FILES = 9
MAX_SIZE = 5 * 1024 * 1024


def read_counts(directory):
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError('audit directory is not a real directory')
    paths = sorted(p for p in directory.iterdir() if FILENAME.fullmatch(p.name))
    if not paths or len(paths) > MAX_FILES:
        raise ValueError('unexpected audit file count')
    counts = Counter()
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
                            attributes = span.get('attributes', [])
                            if span.get('events') or any(RESTRICTED.search(a['key']) for a in attributes):
                                restricted += 1
                            values = {a['key']: a['value'].get('stringValue') for a in attributes}
                            if span.get('name') != 'tool.invoke' or not values.get('tool.name') or not span.get('startTimeUnixNano'):
                                invalid_shape += 1
                                continue
                            actor = values.get('user.email')
                            if not actor or actor == 'anonymous':
                                missing_identity += 1
                                continue
                            counts[values['tool.name']] += 1
    return counts, (len(paths), sum(counts.values()), missing_identity, restricted, invalid_shape)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--expect-tool', action='append', default=[], help='Require an attributable record for this tool')
    args = parser.parse_args()
    try:
        counts, stats = read_counts(args.directory)
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        raise SystemExit('Audit verification failed: malformed files, unexpected retention bounds, or insufficient access.') from None
    files, attributed, unattributed, restricted, invalid = stats
    missing = sum(1 for tool in set(args.expect_tool) if not counts[tool])
    print(f'files={files} attributed={attributed} missing_identity={unattributed} '
          f'restricted_spans={restricted} invalid_spans={invalid} missing_expected_tools={missing}')
    raise SystemExit(0 if attributed and not (unattributed or restricted or invalid or missing) else 1)


if __name__ == '__main__':
    main()
