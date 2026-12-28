"""Run bounded checks for the deployed private Zhiguang ContextForge pilot."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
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


def checked_manifest(root, entry, origin):
    service, filename, expected, called, excluded = entry
    configuration = json.loads((root / filename).read_text(encoding='utf-8'))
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


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--state-dir', type=Path, default=Path(os.environ.get('LOCALAPPDATA', Path.home())) / 'zhiguang-contextforge')
    parser.add_argument('--origin', default=os.environ.get('MCP_PILOT_ORIGIN'),
                        help='Trusted private HTTPS origin (or MCP_PILOT_ORIGIN)')
    parser.add_argument('--warn-days', type=int, default=3)
    args = parser.parse_args()
    url = urlsplit(args.origin or '')
    if (url.scheme != 'https' or not url.hostname or url.username or url.password
            or url.path or url.query or url.fragment or args.warn_days < 0):
        parser.error('Expected an HTTPS origin without path or credentials, and nonnegative warning days')
    state = args.state_dir.resolve(strict=True)
    root = Path(__file__).resolve().parent
    manifests = [checked_manifest(state, entry, args.origin) for entry in PILOTS]
    token = (state / 'reader-canary.token').read_text(encoding='utf-8').strip()
    if not token or len(token) > 8192 or any(c.isspace() for c in token):
        raise ValueError('Reader token input is invalid')
    ca = (state / 'pilot-ca.pem').resolve(strict=True)
    expiry = subprocess.run([sys.executable, str(root / 'check-expiry.py'), str(state / 'credential-expiry.json'),
                             '--warn-days', str(args.warn_days)], timeout=10)
    failed = expiry.returncode != 0
    for label, endpoint, expected, called, excluded in manifests:
        command = ['docker', 'run', '--rm', '-i', '--pull', 'never',
                   '--mount', f'type=bind,source={root / "sdk-canary.py"},target=/tmp/canary.py,readonly',
                   '--mount', f'type=bind,source={ca},target=/tmp/ca.pem,readonly',
                   '--entrypoint', 'python3', SDK_IMAGE, '/tmp/canary.py', endpoint,
                   '--ca-file', '/tmp/ca.pem', '--token-stdin', '--tool', called, '--expect-denied', excluded]
        for name in expected:
            command.extend(['--expect', name])
        print(f'{label}: checking deployed private ingress', flush=True)
        result = subprocess.run(command, input=token + '\n', text=True, timeout=85)
        failed |= result.returncode != 0
    return int(failed)


if __name__ == '__main__':
    try:
        raise SystemExit(run())
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        raise SystemExit(f'Pilot checks could not complete ({type(error).__name__}).') from None
