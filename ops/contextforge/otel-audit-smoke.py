"""Test the Collector's durable filter with synthetic OTLP data in a disposable container."""
import argparse
from datetime import datetime, timedelta, timezone
import http.client
import json
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request


IMAGE = 'otel/opentelemetry-collector:0.120.0@sha256:1daa4312b48312dbae2d543e67b77e897dd5d9c48e7651d1416cdb417026ad06'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--minimal', action='store_true', help='Verify the optional strict field-allowlist Collector')
    args = parser.parse_args()
    source = Path(__file__).resolve().with_name('otel-audit-minimal.yaml' if args.minimal else 'otel-audit.yaml')
    image = ('otel/opentelemetry-collector-contrib:0.120.0@sha256:'
             '85ac41c2db88d0df9bd6145e608a3cb023f5d8443868adbfbbf66efb51087917') if args.minimal else IMAGE
    name = 'cf-audit-' + secrets.token_hex(6)

    def docker(*args, **kwargs):
        return subprocess.run(['docker', *args], check=True, text=True, timeout=30, **kwargs)

    temp = tempfile.TemporaryDirectory(prefix='cf-audit-fixture-')
    data_dir = Path(temp.name) / 'data'
    data_dir.mkdir(mode=0o700)
    config = Path(temp.name) / 'audit.yaml'
    template = source.read_text(encoding='utf-8')
    # Shrink only the fixture threshold so testing does not generate production-sized logs.
    for setting in ('max_megabytes: 5', 'max_backups: 8', 'max_days: 14'):
        if template.count(setting) != 1:
            raise RuntimeError('Retention policy changed; review the rotation fixture')
    config.write_text(template.replace('max_megabytes: 5', 'max_megabytes: 1'), encoding='utf-8')
    # The file exporter looks at timestamps in rotated filenames, not filesystem mtime.
    def seed_backup(age):
        stamp = datetime.now(timezone.utc) - timedelta(days=age)
        filename = 'tool-invocations-' + stamp.strftime('%Y-%m-%dT%H-%M-%S.000') + '.jsonl'
        file = data_dir / filename
        file.write_text('{}\n', encoding='utf-8')
        return file

    stale, recent = seed_backup(15), seed_backup(13)
    # Linux bind mounts preserve numeric ownership; the exporter creates 0600 files.
    fixture_user = f'{os.getuid()}:{os.getgid()}' if hasattr(os, 'getuid') else '0:0'
    try:
        docker('run', '-d', '--name', name, '-p', '127.0.0.1::4318', '--user', fixture_user,
               '--mount', f'type=bind,source={data_dir},target=/var/audit',
               '--mount', f'type=bind,source={config},target=/etc/otelcol/audit.yaml,readonly',
               image, '--config=/etc/otelcol/audit.yaml')
        binding = docker('port', name, '4318/tcp', capture_output=True).stdout.strip()
        if not binding.startswith('127.0.0.1:'):
            raise RuntimeError('Collector fixture is not loopback-only')
        ts = str(time.time_ns())
        marker = 'fixture-never-retain-this'

        def span(number, tool=True, actor=True):
            attributes = {'tool.name': f'fixture-tool-{number}', 'langfuse.observation.input': marker,
                          'http.request.header.authorization': marker}
            if args.minimal:
                attributes.update({'server_id': 'fixture-server', 'unclassified.extra': marker})
            if actor:
                attributes['user.email'] = 'fixture@example.invalid'
            return {'traceId': 'a' * 32, 'spanId': f'{number:016x}', 'name': 'tool.invoke' if tool else 'request',
                    'startTimeUnixNano': ts, 'endTimeUnixNano': ts,
                    'attributes': [{'key': k, 'value': {'stringValue': v}} for k, v in attributes.items()],
                    'events': [{'timeUnixNano': ts, 'name': marker}], 'status': {'code': 1, **({'message': marker} if args.minimal else {})},
                    **({'traceState': 'fixture=' + marker} if args.minimal else {})}

        def publish(spans):
            data = {'resourceSpans': [{'scopeSpans': [{'spans': spans}]}]}
            if args.minimal:
                data['resourceSpans'][0]['resource'] = {'attributes': [
                    {'key': 'service.name', 'value': {'stringValue': 'fixture-gateway'}},
                    {'key': 'unknown.resource.field', 'value': {'stringValue': marker}},
                ]}
                data['resourceSpans'][0]['scopeSpans'][0]['scope'] = {
                    'name': marker, 'version': marker,
                    'attributes': [{'key': 'unknown.scope.field', 'value': {'stringValue': marker}}],
                }
            req = urllib.request.Request(f'http://{binding}/v1/traces', data=json.dumps(data).encode(),
                                         headers={'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=8) as response:
                if response.status != 200 or json.load(response).get('partialSuccess', {}).get('rejectedSpans'):
                    raise RuntimeError('Collector rejected synthetic spans')
        for _ in range(15):
            try:
                # Check readiness without submitting spans that might be duplicated on retry.
                with urllib.request.urlopen(f'http://{binding}/v1/traces', timeout=2):
                    raise RuntimeError('OTLP trace endpoint unexpectedly accepted GET')
            except urllib.error.HTTPError as exc:
                if exc.code != 405:
                    raise
                break
            except (urllib.error.URLError, http.client.RemoteDisconnected, ConnectionResetError, TimeoutError):
                time.sleep(0.5)
        else:
            raise RuntimeError('OTLP fixture did not become ready')
        publish([span(1), span(2, tool=False), span(3, actor=False)])
        retained = data_dir / 'tool-invocations.jsonl'
        for _ in range(20):
            if retained.is_file() and retained.stat().st_size:
                break
            time.sleep(0.25)
        else:
            raise RuntimeError('Collector did not persist the synthetic tool span')
        contents = retained.read_text(encoding='utf-8')
        if marker in contents or 'fixture-tool-2' in contents or 'fixture-tool-3' in contents:
            raise RuntimeError('Collector retained excluded payloads, events, or spans')
        if 'fixture-tool-1' not in contents or 'fixture@example.invalid' not in contents:
            raise RuntimeError('Expected tool identity was not retained')
        if args.minimal:
            item = json.loads(contents.splitlines()[0])['resourceSpans'][0]
            scope = item['scopeSpans'][0]
            retained_span = scope['spans'][0]
            if ({a['key'] for a in retained_span['attributes']} != {'user.email', 'tool.name', 'server_id'}
                    or {a['key'] for a in item['resource']['attributes']} != {'service.name'}
                    or scope.get('scope', {}).get('attributes')
                    or retained_span.get('status', {}).get('message')
                    or retained_span.get('traceState')):
                raise RuntimeError('Strict field allowlist did not hold')
            print('PASS: strict field allowlist strips unknown span, resource and scope fields and free-text status.')
        print('PASS: attributed tool invocation persisted; unrelated spans, events, and sample credential/payload fields did not.')
        def rotate(batch):
            # Each request fits into one file, while consecutive requests trigger rotation.
            items = [span(10000 + batch * 1250 + index) for index in range(1250)]
            for item in items:
                item['attributes'][0]['value']['stringValue'] += '-rotation-fixture' * 10
            publish(items)
            time.sleep(0.05)

        for batch in range(3):
            rotate(batch)
        for _ in range(25):
            if not stale.exists():
                break
            time.sleep(0.2)
        else:
            raise RuntimeError('The rotated 15-day-old fixture was not pruned')
        if not recent.is_file():
            raise RuntimeError('The rotated 13-day-old fixture should survive age cleanup before the count limit')
        print('PASS: the 14-day policy pruned a 15-day-old backup and retained a 13-day-old backup.')
        for batch in range(3, 14):
            rotate(batch)
        for _ in range(25):
            files = [f for f in data_dir.glob('tool-invocations-*.jsonl') if f.is_file()]
            if len(files) == 8 and not recent.exists():
                break
            time.sleep(0.2)
        else:
            raise RuntimeError(f'Expected backup count to settle at eight without the oldest file; found {len(files)}')
        if any(f.stat().st_size > 1024 * 1024 for f in [retained, *files]):
            raise RuntimeError('The fixture rotation exceeded its 1 MiB file limit')
        print('PASS: multiple rotations occurred and the Collector retained only the configured backup count.')
        if args.minimal:
            checker = [sys.executable, str(source.with_name('check-audit.py')), str(data_dir), '--strict-fields']
            if sys.platform.startswith('linux'):
                checker.extend(['--owner-only', '--reject-extended-acl'])
            subprocess.run(checker, check=True, timeout=15)
            # Shift the real exporter output into a separate synthetic copy and
            # add an innocuous-looking key that a sensitive-name regex misses.
            invalid = Path(temp.name) / 'invalid'
            invalid.mkdir()
            rows = json.loads(contents.splitlines()[0])
            rows['resourceSpans'][0]['scopeSpans'][0]['spans'][0]['attributes'].append(
                {'key': 'unclassified.extra', 'value': {'stringValue': 'fixture'}})
            (invalid / retained.name).write_text(json.dumps(rows) + '\n', encoding='utf-8')
            rejected = subprocess.run([sys.executable, str(source.with_name('check-audit.py')),
                                       str(invalid), '--strict-fields'], capture_output=True, text=True, timeout=15)
            if rejected.returncode != 1 or 'restricted_spans=1' not in rejected.stdout:
                raise RuntimeError('Strict audit checker accepted an unknown field')
            print('PASS: strict checker validates active and rotated output and rejects an injected unknown field.')
    finally:
        try:
            subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
        finally:
            temp.cleanup()


if __name__ == '__main__':
    main()
