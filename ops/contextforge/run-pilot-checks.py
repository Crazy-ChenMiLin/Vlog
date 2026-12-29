"""Run bounded checks for the deployed private Zhiguang ContextForge pilot."""
import argparse
from datetime import datetime, timezone
import io
import json
import os
from pathlib import Path
import re
import secrets
import stat
import subprocess
import sys
import time
from urllib.parse import urlsplit


SDK_IMAGE = 'ghcr.io/ibm/mcp-context-forge:v1.1.4@sha256:de1528cf35a072bb32366a696b9ce125f8f7770aa4edf32613bd3317fd41494f'
TOOLS = re.compile(r'^[A-Za-z0-9_.-]+$')
PILOTS = (
    ('Zhiguang', 'pilot.json', {'zhiguang-search-posts', 'zhiguang-get-post', 'zhiguang-get-post-markdown',
                                'zhiguang-get-feed', 'zhiguang-list-news', 'zhiguang-list-news-channels',
                                'zhiguang-get-site-directory'}, 'zhiguang-get-site-directory', 'zhiguang-suggest'),
    ('PMM', 'pmm-pilot.json', {'pmm-monitoring-pmm-list-services'},
     'pmm-monitoring-pmm-list-services', 'pmm-monitoring-pmm-whoami'),
)


def read_protected(path, directory, limit):
    if path.parent.resolve(strict=True) != directory or path.is_symlink() or not path.is_file():
        raise ValueError('Expected a regular file in the protected state directory')
    flags = os.O_RDONLY | getattr(os, 'O_BINARY', 0)
    if os.name == 'posix':
        flags |= os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(path, flags), 'rb') as file:
        opened = os.fstat(file.fileno())
        if not stat.S_ISREG(opened.st_mode):
            raise ValueError('Expected a regular protected file after opening')
        if os.name == 'posix' and (stat.S_IMODE(opened.st_mode) & 0o077 or opened.st_nlink != 1
                                   or opened.st_uid != directory.stat().st_uid):
            raise ValueError('Protected file mode, owner or link count does not match state directory')
        return file.read(limit + 1)


def protected_json(path, directory):
    data = read_protected(path, directory, 65536)
    if len(data) > 65536:
        raise ValueError('Protected metadata exceeds limit')

    def unique_pairs(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise ValueError('Duplicate protected metadata field')
        return result

    result = json.loads(data, object_pairs_hook=unique_pairs)
    if not isinstance(result, dict):
        raise ValueError('Invalid protected metadata')
    return result


def checked_manifest(root, entry, origin, *, configuration=None):
    service, filename, expected, called, excluded = entry
    if configuration is None:
        configuration = protected_json(root / filename, root.resolve(strict=True))
    if not isinstance(configuration, dict):
        raise ValueError('Invalid pilot manifest')
    remote = configuration.get('origin')
    identifier = configuration.get('serverId')
    names = configuration.get('allowed')
    if (remote != origin or not isinstance(identifier, str) or not re.fullmatch(r'[a-f0-9]{32}', identifier)
            or not isinstance(names, list) or not all(isinstance(n, str) and TOOLS.fullmatch(n) for n in names)
            or set(names) != expected or len(names) != len(expected) or configuration.get('tool') != called
            or excluded in expected):
        raise ValueError(f'{service} manifest does not match the pinned pilot policy')
    return service, f'{origin}/servers/{identifier}/mcp', sorted(expected), called, excluded


def report_path(state, destination):
    path = destination.absolute()
    if path.parent.resolve(strict=True) != state or not re.fullmatch(r'pilot-report-[A-Za-z0-9_-]+\.json', path.name):
        raise ValueError('Report must be a new pilot-report-*.json directly under the protected state directory')
    if path.exists() or path.is_symlink():
        raise FileExistsError('Report already exists')
    return path


def trust_file(state, candidate=None):
    path = candidate if candidate is not None else state / 'pilot-ca.pem'
    # Limit overrides to a separate PEM file in the protected state directory.
    if (path.parent.resolve(strict=True) != state or path.suffix.lower() != '.pem'
            or path.is_symlink() or (candidate is not None and path.name.lower() == 'pilot-ca.pem')
            or not path.is_file() or not 0 < path.stat().st_size <= 64 * 1024):
        raise ValueError('Expected a bounded trust PEM directly under the protected state directory')
    return path.resolve(strict=True)


def summarize_process(result, elapsed):
    # Never retain transcript output. Extract only explicit fixed-format metrics from the canary.
    phases = {}
    for line in (result.stdout or '').splitlines():
        metric = re.fullmatch(r'PASS: (initialize|exact tool list \(\d+\)|approved read-only call) in (\d+\.\d{2})s\.', line)
        if metric:
            label, seconds = metric.groups()
            key = 'tools_list' if label.startswith('exact tool list') else (
                'tools_call' if label == 'approved read-only call' else 'initialize')
            phases[key] = float(seconds)
    summary = {'ok': result.returncode == 0, 'elapsed_seconds': round(elapsed, 2), 'phases_seconds': phases}
    if not summary['ok']:
        summary['failure_category'] = canary_failure_category(result.stderr or '')
    return summary


def canary_failure_category(stderr):
    # The child emits fixed diagnostics; never copy arbitrary stderr into the report.
    for line in reversed(stderr.splitlines()):
        if not line.startswith('MCP canary failed: '):
            continue
        detail = line.removeprefix('MCP canary failed: ')
        tool_error = re.fullmatch(r'Read-only call failed: (tool_lookup|timeout|authorization|empty_result|tool_error) \(\d+\.\d{2}s\)', detail)
        if tool_error:
            return tool_error[1]
        if detail == 'Expected ingress to reach the authentication layer (HTTP 403)':
            return 'auth_layer_not_reached'
        if detail == 'Approved call exceeded the client wall-clock budget':
            return 'client_call_budget'
        if detail == 'Advertised tool set differs from the approved set':
            return 'catalog_mismatch'
        if detail == 'An excluded diagnostic tool did not return the expected visibility denial':
            return 'visibility_denial_missing'
        if re.fullmatch(r'[A-Za-z]+(?:,[A-Za-z]+)*', detail):
            classes = set(detail.split(','))
            for kind, label in (('ReadTimeout', 'read_timeout'), ('ConnectTimeout', 'connect_timeout'),
                                ('TimeoutError', 'timeout'), ('ConnectError', 'connect_error')):
                if kind in classes:
                    return label
        break
    return 'unclassified'


def validated_token(source):
    value = source.read(8195)
    token = value.removesuffix('\r\n') if value.endswith('\r\n') else value.removesuffix('\n')
    if not token or len(token) > 8192 or any(not ('!' <= char <= '~') for char in token):
        raise ValueError('Reader token input is invalid')
    return token


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-dir', type=Path, default=Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'zhiguang-contextforge')
    parser.add_argument('--origin', default=os.environ.get('MCP_PILOT_ORIGIN'),
                        help='Trusted private HTTPS origin (or MCP_PILOT_ORIGIN)')
    parser.add_argument('--warn-days', type=int, default=3)
    parser.add_argument('--tls-warn-days', type=int, default=14, choices=range(366), metavar='DAYS',
                        help='Warn when the ingress TLS leaf expires within this many days (default: 14)')
    parser.add_argument('--approved-call-budget', type=int, choices=range(1, 61), metavar='SECONDS',
                        help='Optional client wall-clock budget for each approved tool invocation')
    parser.add_argument('--candidate-trust-file', type=Path,
                        help='Verify using a separate PEM in the protected state directory; never replace the active trust file')
    parser.add_argument('--report', type=Path, help='Write an aggregate JSON report to a new file in the protected state directory')
    parser.add_argument('--trace-audit', action='store_true',
                        help='Attach a fresh trace to each approved call and keep its ID only in the protected report')
    parser.add_argument('--reader-token-stdin', action='store_true',
                        help='Verify a replacement Reader token from stdin without changing the active token file')
    args = parser.parse_args()
    if args.trace_audit and not args.report:
        parser.error('--trace-audit requires a protected --report destination')
    url = urlsplit(args.origin or '')
    if (url.scheme != 'https' or not url.hostname or url.username or url.password
            or url.path or url.query or url.fragment or args.warn_days < 0):
        parser.error('Expected an HTTPS origin without path or credentials, and nonnegative warning days')
    state = args.state_dir.resolve(strict=True)
    destination = report_path(state, args.report) if args.report else None
    report = {'checked_at': datetime.now(timezone.utc).isoformat(), 'services': {}}
    root = Path(__file__).resolve().parent
    manifests = [checked_manifest(state, entry, args.origin) for entry in PILOTS]
    ca = trust_file(state, args.candidate_trust_file)
    try:
        tls = subprocess.run([sys.executable, str(root / 'check-pilot-tls.py'), '--origin', args.origin,
                              '--ca-file', str(ca), '--warn-days', str(args.tls_warn_days)], timeout=25)
        report['tls_window_ok'] = tls.returncode == 0
        report['tls_verified'] = tls.returncode in (0, 1)
    except subprocess.TimeoutExpired:
        print('TLS certificate check exceeded its time budget.', file=sys.stderr, flush=True)
        report['tls_window_ok'] = report['tls_verified'] = False
    try:
        metadata = read_protected(state / 'credential-expiry.json', state, 4096)
        expiry = subprocess.run([sys.executable, str(root / 'check-expiry.py'), '--metadata-stdin',
                                 '--warn-days', str(args.warn_days)], input=metadata, timeout=10)
        report['credential_window_ok'] = expiry.returncode == 0
        report['credential_metadata_valid'] = expiry.returncode in (0, 1)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        print('Credential expiration metadata could not be checked.', file=sys.stderr, flush=True)
        report['credential_window_ok'] = report['credential_metadata_valid'] = False
    failed = not (report['credential_window_ok'] and report['tls_window_ok'])
    token = None
    skip_reason = None
    if not report['tls_verified']:
        skip_reason = 'tls_not_verified'
    elif not report['credential_metadata_valid']:
        skip_reason = 'credential_metadata_invalid'
    if skip_reason is None:
        if args.reader_token_stdin:
            token = validated_token(sys.stdin)
        else:
            raw_token = read_protected(state / 'reader-canary.token', state, 8194)
            if len(raw_token) > 8194:
                raise ValueError('Reader token input is too large')
            token = validated_token(io.StringIO(raw_token.decode('utf-8')))
    else:
        print(f'Skipping authenticated canaries: {skip_reason}.', file=sys.stderr, flush=True)
    for label, endpoint, expected, called, excluded in manifests:
        if token is None:
            report['services'][label] = {'ok': False, 'skip_reason': skip_reason}
            continue
        command = ['docker', 'run', '--rm', '-i', '--pull', 'never',
                   '--mount', f'type=bind,source={root / "sdk-canary.py"},target=/tmp/canary.py,readonly',
                   '--mount', f'type=bind,source={ca},target=/tmp/ca.pem,readonly',
                   '--entrypoint', 'python3', SDK_IMAGE, '/tmp/canary.py', endpoint,
                   '--ca-file', '/tmp/ca.pem', '--require-auth-challenge', '--token-stdin', '--tool', called, '--expect-denied', excluded]
        if args.approved_call_budget is not None:
            command.extend(['--approved-call-budget', str(args.approved_call_budget)])
        trace_id = secrets.token_hex(16) if args.trace_audit else None
        if trace_id:
            command.extend(['--trace-id', trace_id])
        for name in expected:
            command.extend(['--expect', name])
        print(f'{label}: checking deployed private ingress', flush=True)
        started_at = datetime.now(timezone.utc).isoformat()
        start = time.monotonic()
        try:
            result = subprocess.run(command, input=token + '\n', text=True, timeout=85, capture_output=True)
        except subprocess.TimeoutExpired:
            print(f'{label}: canary process exceeded its time budget', file=sys.stderr, flush=True)
            report['services'][label] = {'ok': False, 'elapsed_seconds': round(time.monotonic() - start, 2),
                                         'phases_seconds': {}, 'process_timeout': True,
                                         'failure_category': 'process_timeout'}
        else:
            if result.stdout:
                print(result.stdout.rstrip(), flush=True)
            if result.stderr:
                print(result.stderr.rstrip(), file=sys.stderr, flush=True)
            report['services'][label] = summarize_process(result, time.monotonic() - start)
        report['services'][label].update(started_at=started_at, finished_at=datetime.now(timezone.utc).isoformat())
        if trace_id:
            report['services'][label]['trace_id'] = trace_id
        failed |= not report['services'][label]['ok']
    report['finished_at'] = datetime.now(timezone.utc).isoformat()
    report['ok'] = not failed
    if destination:
        # Keep optional trace identifiers as private as the state directory.
        # Exclusive creation preserves the previous no-overwrite guarantee.
        flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
        if os.name == 'posix':
            flags |= os.O_NOFOLLOW
        with os.fdopen(os.open(destination, flags, 0o600), 'w', encoding='utf-8') as file:
            json.dump(report, file, indent=2)
            file.write('\n')
        print('Aggregate pilot report saved.', flush=True)
    return int(failed)


if __name__ == '__main__':
    try:
        raise SystemExit(run())
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise SystemExit(f'Pilot checks could not complete ({type(error).__name__}).') from None
