"""Match a protected SDK report against one strict audit JSONL file streamed on stdin."""
import argparse
import importlib.util
import io
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit


def local_module(name):
    spec = importlib.util.spec_from_file_location(name, Path(__file__).with_name(name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


audit = local_module('check-audit')
pilot = local_module('run-pilot-checks')


def protected_json(path, directory):
    if path.parent.resolve(strict=True) != directory or path.is_symlink() or not path.is_file():
        raise ValueError('Expected a regular file in the protected state directory')
    with path.open('rb') as file:
        data = file.read(65537)
    if len(data) > 65536:
        raise ValueError('Protected metadata exceeds limit')
    def unique_pairs(pairs):
        value = dict(pairs)
        if len(value) != len(pairs):
            raise ValueError('Duplicate protected metadata field')
        return value

    result = json.loads(data, object_pairs_hook=unique_pairs)
    if not isinstance(result, dict):
        raise ValueError('Invalid protected metadata')
    return result


def verify(state, report_path, origin, data=None, *, audit_directory=None, owner_only=False, reject_acl=False):
    if (data is None) == (audit_directory is None):
        raise ValueError('Expected exactly one audit source')
    target = urlsplit(origin)
    if (target.scheme != 'https' or not target.hostname or target.username is not None
            or target.path or target.query or target.fragment):
        raise ValueError('Invalid pilot origin')
    if not re.fullmatch(r'pilot-report-[A-Za-z0-9_-]+\.json', report_path.name):
        raise ValueError('Invalid report filename')
    report = protected_json(report_path, state)
    labels = {entry[0] for entry in pilot.PILOTS}
    if report.get('ok') is not True or set(report['services']) != labels:
        raise ValueError('Expected a passing two-service SDK report')
    checked, finished = (audit.after_ns(report[key]) for key in ('checked_at', 'finished_at'))
    # The wrapper uses one Reader for both services. The primary manifest owns
    # this identity; older PMM manifests need not duplicate it.
    primary = protected_json(state / pilot.PILOTS[0][1], state)
    actor = audit.read_expected_actor(io.BytesIO(primary['email'].encode('utf-8')))
    traces, results = set(), {}
    # Materialize each bounded file once, so both service decisions use the
    # same input bytes rather than rescanning a directory during rotation.
    snapshot = ([audit.load_audit_file(path, uid, owner_only, reject_acl)
                 for path, uid in audit.audit_files(audit_directory, owner_only, reject_acl)]
                if audit_directory is not None else [data])
    previous = checked
    for entry in pilot.PILOTS:
        manifest = primary if entry == pilot.PILOTS[0] else protected_json(state / entry[1], state)
        label, endpoint, _, tool, _ = pilot.checked_manifest(state, entry, origin, configuration=manifest)
        if 'email' in manifest and manifest['email'] != actor:
            raise ValueError('Conflicting Reader identity in pilot manifests')
        window = report['services'][label]
        start, end = (audit.after_ns(window[key]) for key in ('started_at', 'finished_at'))
        trace = window['trace_id']
        if (window.get('ok') is not True or not previous <= start < end <= finished
                or not re.fullmatch(r'[a-f0-9]{32}', trace) or trace == '0' * 32 or trace in traces):
            raise ValueError('Invalid service window or trace')
        traces.add(trace)
        previous = end
        server = urlsplit(endpoint).path.split('/')[2]
        counts, (_, _, missing_identity, restricted, invalid) = audit.read_counts(
            None, since=window['started_at'], until=window['finished_at'], actor_expected=actor,
            require_success=True, strict=True, snapshot=snapshot, routes={tool: server}, trace_expected=trace)
        results[label] = counts[tool] == 1 and not (missing_identity or restricted or invalid)
    return results


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-dir', type=Path, required=True)
    parser.add_argument('--report', type=Path, required=True)
    parser.add_argument('--origin', required=True)
    parser.add_argument('--audit-directory', type=Path, help='Read active and rotated audit files from an authorized local directory instead of stdin')
    parser.add_argument('--owner-only', action='store_true', help='With --audit-directory, enforce POSIX mode, owner, and link checks')
    parser.add_argument('--reject-extended-acl', action='store_true', help='With --owner-only, also enforce Linux ACL checks')
    args = parser.parse_args()
    if (args.owner_only or args.reject_extended_acl) and args.audit_directory is None:
        parser.error('File permission checks require --audit-directory')
    if args.reject_extended_acl and not args.owner_only:
        parser.error('--reject-extended-acl requires --owner-only')
    try:
        outcomes = verify(args.state_dir.resolve(strict=True), args.report, args.origin,
                          sys.stdin.buffer.read(audit.MAX_SIZE + 1) if args.audit_directory is None else None,
                          audit_directory=args.audit_directory, owner_only=args.owner_only, reject_acl=args.reject_extended_acl)
    except (OSError, ValueError, TypeError, AttributeError, KeyError):
        print('Pilot audit could not be validated against the protected report.', file=sys.stderr)
        return 1
    for label, passed in outcomes.items():
        print(f'{label}: {"exact audit match" if passed else "no unique valid audit match"}')
    return int(not all(outcomes.values()))


if __name__ == '__main__':
    raise SystemExit(main())
