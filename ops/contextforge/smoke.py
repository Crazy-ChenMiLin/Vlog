"""Run an isolated ContextForge startup and authentication smoke test."""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import secrets
import string
import subprocess
import sys
import tempfile
import time
import urllib.error
from urllib.parse import quote
import urllib.request

from preflight import probe


def fixture_password():
    # Alternating letters and digits prevents sequential runs. Unique values
    # within each group also prevent repeated adjacent pairs in the vendor policy.
    rng = secrets.SystemRandom()
    uppercase = rng.sample(string.ascii_uppercase, 5)
    lowercase = rng.sample(string.ascii_lowercase, 5)
    digits = rng.sample(string.digits, 10)
    return '!'.join(''.join(letter + digit for letter, digit in zip(group, numbers))
                    for group, numbers in ((uppercase, digits[:5]), (lowercase, digits[5:])))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--policy', action='store_true', help='Check the read-only tool allowlist and audit records')
    parser.add_argument('--require-attribution', action='store_true', help='Fail if tool traces lack the authenticated actor')
    parser.add_argument('--require-revocation', action='store_true', help='Fail if team removal leaves an existing session usable')
    parser.add_argument('--otel', action='store_true', help='Test attribution through a disposable OTLP Collector')
    parser.add_argument('--otel-strict', action='store_true', help='Verify real gateway spans against the strict audit sink')
    parser.add_argument('--resilience', action='store_true', help='Verify timeout and recovery with the official slow fixture')
    parser.add_argument('--redis', action='store_true', help='Verify a disposable shared Redis ACL and cache use')
    parser.add_argument('--restore', action='store_true', help='Verify backup and restore in the disposable PostgreSQL container')
    parser.add_argument('--rotate-reader', action='store_true', help='Exercise official Reader token issue, overlap, and revocation APIs')
    parser.add_argument('--lifecycle', action='store_true', help='Measure synthetic upstream handshake and session teardown')
    parser.add_argument('--pg19', action='store_true', help='Use the pinned PostgreSQL 19 fixture instead of PostgreSQL 16')
    args = parser.parse_args()
    if (args.require_attribution or args.require_revocation or args.otel or args.resilience or args.redis or args.restore or args.rotate_reader or args.lifecycle or args.otel_strict) and not args.policy:
        parser.error('strict acceptance options require --policy')
    root = Path(__file__).resolve().parent
    project = 'cf-smoke-' + secrets.token_hex(6)
    env = dict(os.environ, CONTEXTFORGE_PORT='14444', APP_DOMAIN='https://localhost:14444',
               DATABASE_URL='postgresql+psycopg://contextforge:local-smoke-only@smoke-db:5432/contextforge',
               CACHE_TYPE='memory', REDIS_URL='redis://127.0.0.1:6379/0',
               PLATFORM_ADMIN_EMAIL='contextforge-smoke@example.com')
    for key in ('JWT_SECRET_KEY', 'AUTH_ENCRYPTION_SECRET', 'PLATFORM_ADMIN_PASSWORD', 'DEFAULT_USER_PASSWORD'):
        env[key] = 'Aa!7' + secrets.token_hex(32)
    compose = ['docker', 'compose', '--project-name', project, '--env-file', '.env.example',
               '-f', 'compose.yaml', '-f', 'compose.smoke.yaml']
    if args.pg19:
        compose += ['-f', 'compose.pg19-smoke.yaml']
    if args.otel:
        compose += ['-f', 'compose.otel-smoke.yaml']
    if args.resilience:
        compose += ['-f', 'compose.resilience-smoke.yaml']
    if args.lifecycle:
        if args.resilience:
            parser.error('--lifecycle and --resilience use separate timing fixtures')
        compose += ['-f', 'compose.lifecycle-smoke.yaml']
    if args.redis:
        compose += ['-f', 'compose.redis-smoke.yaml']

    if args.otel and args.otel_strict:
        parser.error('Choose either the debug OTLP fixture or the strict sink')
    audit_tmp = None
    if args.otel_strict:
        audit_tmp = tempfile.TemporaryDirectory(prefix='cf-strict-gateway-audit-')
        audit_root = Path(audit_tmp.name).resolve()
        for name in ('legacy', 'strict'):
            (audit_root / name).mkdir(mode=0o700)
        env.update(CONTEXTFORGE_AUDIT_DATA=str(audit_root / 'legacy'),
                   CONTEXTFORGE_AUDIT_MINIMAL_DATA=str(audit_root / 'strict'))
        compose += ['-f', 'compose.audit.yaml', '-f', 'compose.audit-minimal.yaml']
        if hasattr(os, 'getuid'):
            # The exporter writes 0600 files; keep the disposable runner as owner.
            runner_overlay = audit_root / 'runner.json'
            runner_overlay.write_text(json.dumps({'services': {'contextforge-audit': {
                'user': f'{os.getuid()}:{os.getgid()}'}}}), encoding='utf-8')
            compose += ['-f', str(runner_overlay)]

    def docker(*args):
        subprocess.run([*compose, *args], cwd=root, env=env, check=True)

    def redis_cli(user, *args):
        return subprocess.check_output([*compose, 'exec', '-T', '-e', f'REDISCLI_AUTH={user}-only', 'smoke-redis',
                                        'redis-cli', '--user', user, '--raw', *args],
                                       cwd=root, env=env, text=True).strip()

    direct = 'http://127.0.0.1:14444'
    ingress = 'http://127.0.0.1:14445'

    def request(path, payload=None, token=None, headers=None, *, base=direct, http_method=None):
        request_headers = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream'}
        if token:
            request_headers['Authorization'] = 'Bearer ' + token
        request_headers.update(headers or {})
        body = None if payload is None else json.dumps(payload).encode()
        req = urllib.request.Request(base + path, data=body, headers=request_headers, method=http_method)
        try:
            response = urllib.request.urlopen(req, timeout=15)
        except urllib.error.HTTPError as exc:
            if exc.code == 422:
                try:
                    data = json.load(exc)
                    detail = data.get('detail', data.get('message'))
                    if isinstance(detail, list):
                        print('Validation locations:', [entry.get('loc') for entry in detail])
                    elif isinstance(detail, str) and path == '/gateways':
                        # This endpoint is called only with a credential-free public upstream fixture.
                        print('Gateway registration:', detail)
                except (ValueError, AttributeError):
                    pass
            return exc.code, None, exc.headers
        with response:
            text = response.read().decode()
            if response.headers.get_content_type() == 'text/event-stream':
                text = next((line[6:] for line in text.splitlines() if line.startswith('data: ')), '')
            return response.status, json.loads(text) if text.strip() else None, response.headers

    def api(path, payload=None, token=None):
        status, data, _ = request(path, payload, token)
        if not 200 <= status < 300:
            raise RuntimeError(f'{path} returned HTTP {status}')
        return data

    init = {'protocolVersion': '2025-06-18', 'capabilities': {},
            'clientInfo': {'name': 'contextforge-smoke', 'version': '1'}}

    def rpc(path, method, params, token=None, headers=None, notification=False, *, base=direct):
        payload = {'jsonrpc': '2.0', 'method': method, 'params': params}
        if not notification:
            payload['id'] = 1
        return request(path, payload, token, headers, base=base)

    def verify_policy():
        admin = api('/auth/email/login', {'email': env['PLATFORM_ADMIN_EMAIL'],
                                          'password': env['PLATFORM_ADMIN_PASSWORD']})['access_token']
        def create_reader(email):
            password = fixture_password()
            api('/auth/email/admin/users', {'email': email, 'password': password, 'is_admin': False}, admin)
            return password

        email = 'readonly-smoke@example.com'
        password = create_reader(email)
        outsider_email = 'outside-team-smoke@example.com'
        outsider_password = create_reader(outsider_email)
        team = api('/teams/', {'name': 'Smoke readers', 'visibility': 'private'}, admin)
        team_id = (team.get('team') or team)['id']
        api(f'/teams/{team_id}/members', {'email': email, 'role': 'member'}, admin)
        reader = api('/auth/email/login', {'email': email, 'password': password})['access_token']
        def db_query(sql):
            return subprocess.check_output([*compose, 'exec', '-T', 'smoke-db', 'psql', '-U', 'contextforge',
                                            '-d', 'contextforge', '-Atc', sql], cwd=root, env=env, text=True,
                                           timeout=15).strip()

        denial_sql = "SELECT COUNT(*) FROM permission_audit_log WHERE user_email = 'readonly-smoke@example.com' AND NOT granted"
        before_admin_denial = int(db_query(denial_sql))
        if request('/auth/email/admin/users', token=reader)[0] not in (401, 403):
            raise RuntimeError('Reader unexpectedly reached user administration')
        admin_denial_delta = int(db_query(denial_sql)) - before_admin_denial
        if admin_denial_delta != 1:
            raise RuntimeError('Expected one attributed denial for the direct user-administration refusal')
        print('PASS: direct user-administration refusal adds one attributed RBAC denial.')

        upstream = api('/gateways', {'name': 'smoke-fixture', 'url': 'http://smoke-upstream:9080/mcp',
                                     'transport': 'STREAMABLEHTTP', 'team_id': team_id,
                                     'visibility': 'team'}, admin)
        intended = {'get_system_time', 'get_stats'}  # Harmless diagnostic tools from the vendor fixture.
        source_ids = {upstream['id']}
        if args.resilience:
            slow = api('/gateways', {'name': 'smoke-slow', 'url': 'http://smoke-slow:8081/mcp',
                                     'transport': 'STREAMABLEHTTP', 'team_id': team_id,
                                     'visibility': 'team'}, admin)
            source_ids.add(slow['id'])
            intended.add('get_slow_time')
        if args.lifecycle:
            lifecycle = api('/gateways', {'name': 'smoke-lifecycle', 'url': 'http://smoke-lifecycle:9080/mcp',
                                         'transport': 'STREAMABLEHTTP', 'team_id': team_id,
                                         'visibility': 'team'}, admin)
            source_ids.add(lifecycle['id'])
            intended.add('lifecycle_probe')
        for _ in range(10):
            items = api('/tools', token=admin)
            if isinstance(items, dict):
                items = items['tools']
            tools = {item.get('originalName') or item.get('original_name') or item['name']: item
                     for item in items if item.get('gatewayId', item.get('gateway_id')) in source_ids}
            if intended <= tools.keys():
                break
            time.sleep(2)
        else:
            raise RuntimeError('Did not discover both expected read-only upstream tools')
        allowed, excluded = (tools[name] for name in ('get_system_time', 'get_stats'))
        extra_tools = ['get_slow_time'] if args.resilience else ['lifecycle_probe'] if args.lifecycle else []
        server = api('/servers', {'server': {'id': '00000000000000000000000000000000', 'name': 'Smoke curated',
                                             'associated_tools': [allowed['id'], *(tools[name]['id'] for name in extra_tools)]},
                                  'team_id': team_id, 'visibility': 'team'}, admin)
        path = f"/servers/{server['id']}/mcp"
        if rpc(path, 'initialize', init, base=ingress)[0] not in (401, 403):
            raise RuntimeError('Client ingress did not preserve the virtual server auth challenge')
        for blocked in ('/mcp', '/admin', '/rpc', '/tools', '/servers/not-approved/mcp'):
            status, _, _ = rpc(blocked, 'initialize', init, reader, base=ingress)
            if status != 404:
                raise RuntimeError(f'Client ingress did not block {blocked} (HTTP {status})')
        print('PASS: client ingress blocks global and management paths for the reader.')
        outsider = api('/auth/email/login', {'email': outsider_email, 'password': outsider_password})['access_token']
        outside_status, outside_init, outside_response = rpc(path, 'initialize', init, outsider, base=ingress)
        if outside_status == 200 and outside_init and 'result' in outside_init:
            # Initialization alone may succeed; catalog and invocation must not expose the team tool.
            outside_headers = {'MCP-Protocol-Version': outside_init['result']['protocolVersion']}
            if outside_response.get('Mcp-Session-Id'):
                outside_headers['Mcp-Session-Id'] = outside_response['Mcp-Session-Id']
            rpc(path, 'notifications/initialized', {}, outsider, outside_headers, notification=True, base=ingress)
            for method, params in (('tools/list', {}), ('tools/call', {'name': allowed['name'], 'arguments': {}})):
                code, data, _ = rpc(path, method, params, outsider, outside_headers, base=ingress)
                denied = code in (401, 403, 404) or (code == 200 and data and 'error' in data)
                if not denied:
                    raise RuntimeError(f'Unrelated account reached team {method} (HTTP {code})')
        elif not (outside_status in (401, 403, 404) or
                  (outside_status == 200 and outside_init and 'error' in outside_init)):
            raise RuntimeError(f'Could not verify denial for unrelated account (HTTP {outside_status})')
        print('PASS: an authenticated account outside the team cannot use its MCP service.')
        status, result, response_headers = rpc(path, 'initialize', init, reader, base=ingress)
        if status != 200 or not result or 'result' not in result:
            raise RuntimeError(f'Reader handshake failed (HTTP {status})')
        headers = {'MCP-Protocol-Version': result['result']['protocolVersion']}
        if response_headers.get('Mcp-Session-Id'):
            headers['Mcp-Session-Id'] = response_headers['Mcp-Session-Id']
        notified, _, _ = rpc(path, 'notifications/initialized', {}, reader, headers, notification=True, base=ingress)
        if notified not in (200, 202, 204):
            raise RuntimeError(f'Client ingress rejected initialization notification (HTTP {notified})')
        status, listed, _ = rpc(path, 'tools/list', {}, reader, headers, base=ingress)
        if status != 200 or not listed or 'result' not in listed:
            raise RuntimeError(f'Reader tools/list failed (HTTP {status})')
        page = listed['result']
        names = {item['name'] for item in page['tools']}
        expected_names = {allowed['name']}
        expected_names.update(tools[name]['name'] for name in extra_tools)
        if names != expected_names or page.get('nextCursor'):
            raise RuntimeError('Virtual server tool catalog did not match its allowlist')
        print('PASS: reader sees exactly the curated tool in tools/list.')

        # A virtual service and the global MCP catalog are distinct exposure surfaces.
        root_status, root_init, root_response = rpc('/mcp', 'initialize', init, reader)
        if root_status == 200 and root_init and 'result' in root_init:
            root_headers = {'MCP-Protocol-Version': root_init['result']['protocolVersion']}
            if root_response.get('Mcp-Session-Id'):
                root_headers['Mcp-Session-Id'] = root_response['Mcp-Session-Id']
            rpc('/mcp', 'notifications/initialized', {}, reader, root_headers, notification=True)
            root_status, root_list, _ = rpc('/mcp', 'tools/list', {}, reader, root_headers)
            if root_status == 200 and root_list and 'result' in root_list:
                root_tools = {item['name'] for item in root_list['result']['tools']}
                if excluded['name'] in root_tools:
                    print('GAP: global MCP catalog exposes a tool excluded from the curated virtual server.')
                else:
                    print('NOTE: excluded tool was not on the first page of the global MCP catalog.')
            else:
                print(f'NOTE: global MCP catalog did not return a tool list (HTTP {root_status}).')
        else:
            print(f'NOTE: no reader handshake on global MCP endpoint (HTTP {root_status}).')
        audit_since = datetime.now(timezone.utc).isoformat()
        status, result, _ = rpc(path, 'tools/call', {'name': allowed['name'], 'arguments': {}}, reader, headers, base=ingress)
        if status != 200 or not result or not result.get('result', {}).get('content') or result['result'].get('isError'):
            raise RuntimeError(f'Allowed tool failed (HTTP {status})')
        if args.resilience:
            started = time.monotonic()
            code, failure, _ = rpc(path, 'tools/call', {'name': tools['get_slow_time']['name'], 'arguments': {}},
                                   reader, headers, base=ingress)
            elapsed = time.monotonic() - started
            failed = code == 200 and failure and ('error' in failure or failure.get('result', {}).get('isError') is True)
            if not failed or not 1.0 <= elapsed < 6.0:
                raise RuntimeError(f'Slow call did not return a bounded MCP error (HTTP {code}, {elapsed:.2f}s)')
            retry_code, recovered, _ = rpc(path, 'tools/call', {'name': allowed['name'], 'arguments': {}},
                                            reader, headers, base=ingress)
            if retry_code != 200 or not recovered or not recovered.get('result', {}).get('content') or recovered['result'].get('isError'):
                raise RuntimeError('A healthy tool did not work after the slow upstream call')
            print(f'PASS: slow upstream returned an MCP error in {elapsed:.2f}s; healthy tool still responds.')
        if args.lifecycle:
            def lifecycle_call():
                started = time.monotonic()
                code, data, _ = rpc(path, 'tools/call', {'name': tools['lifecycle_probe']['name'], 'arguments': {}},
                                    reader, headers, base=ingress)
                payload = (data or {}).get('result', {})
                return time.monotonic() - started, code == 200 and bool(payload.get('content')) and not payload.get('isError')

            baseline, ok = lifecycle_call()
            if not ok or baseline >= 2:
                raise RuntimeError('Lifecycle baseline should return within the fixture tool timeout')
            for phase in ('init', 'delete'):
                marker = '/tmp/slow-' + phase
                docker('exec', '-T', 'smoke-lifecycle', 'touch', marker)
                try:
                    elapsed, ok = lifecycle_call()
                finally:
                    docker('exec', '-T', 'smoke-lifecycle', 'rm', marker)
                print(f'Lifecycle {phase}: baseline {baseline:.2f}s, observed {elapsed:.2f}s, tool_ok={ok}.')
                if not 1.5 <= elapsed < 5 or ok != (phase == 'delete'):
                    raise RuntimeError(f'Unexpected {phase} outcome or timeout in lifecycle fixture')
            marker = '/tmp/stack-lifecycle'
            docker('exec', '-T', 'smoke-lifecycle', 'touch', marker)
            try:
                elapsed, ok = lifecycle_call()
            finally:
                docker('exec', '-T', 'smoke-lifecycle', 'rm', marker)
            if not ok or not 3.0 <= elapsed < 7:
                raise RuntimeError('Expected a successful call with cumulative lifecycle delays above the tool timeout')
            print(f'PASS: sub-timeout initialization, call, and teardown accumulate to {elapsed:.2f}s.')
            elapsed, ok = lifecycle_call()
            if not ok or elapsed >= 2:
                raise RuntimeError('Healthy fixture did not recover after lifecycle delays')
        # Exercise the same SDK client operators will use, including the exact
        # tool-visibility denial. A generic RPC error or timeout is not a pass.
        script = (root / 'sdk-canary.py').read_text(encoding='utf-8')
        command = [*compose, 'run', '--rm', '--no-deps', '-T', '--entrypoint', 'python3',
                   'gateway', '-c', script, 'http://smoke-ingress:8080' + path,
                   '--allow-local-http', '--token-stdin', '--tool', allowed['name'], '--expect-denied', excluded['name']]
        for name in sorted(expected_names):
            command += ['--expect', name]
        audit_trace_file = None
        if args.otel_strict:
            trace_id = secrets.token_hex(16)
            audit_trace_file = audit_root / 'approved-trace.txt'
            audit_trace_file.write_text(trace_id + '\n', encoding='ascii')
            command += ['--trace-id', trace_id]
        try:
            subprocess.run(command, cwd=root, env=env, input=reader + '\n', text=True, check=True, timeout=60)
        except subprocess.SubprocessError:
            raise RuntimeError('Official SDK acceptance check failed') from None
        if args.lifecycle:
            # Exercise the actual SDK wrapper, not just a fake session. Keep the
            # strict successful control above; inject only one read-only test call.
            budget_command = [*command, '--approved-call-budget', '1']
            if '--trace-id' in budget_command:
                index = budget_command.index('--trace-id')
                del budget_command[index:index + 2]
            budget_command[budget_command.index('--tool') + 1] = tools['lifecycle_probe']['name']
            marker = '/tmp/stack-lifecycle'
            docker('exec', '-T', 'smoke-lifecycle', 'touch', marker)
            try:
                result = subprocess.run(budget_command, cwd=root, env=env, input=reader + '\n',
                                        text=True, capture_output=True, timeout=30)
            finally:
                docker('exec', '-T', 'smoke-lifecycle', 'rm', marker)
            if (result.returncode != 1 or 'PASS: exact tool list' not in result.stdout
                    or 'MCP canary failed: Approved call exceeded the client wall-clock budget' not in result.stderr.splitlines()
                    or 'PASS: approved read-only call' in result.stdout):
                raise RuntimeError('SDK did not distinguish client budget from gateway or catalog failure')
            print('PASS: official SDK reports the client call deadline after a valid handshake and catalog.')
            marker = '/tmp/observe-cancel'
            docker('exec', '-T', 'smoke-lifecycle', 'touch', marker)
            try:
                result = subprocess.run(budget_command, cwd=root, env=env, input=reader + '\n',
                                        text=True, capture_output=True, timeout=30)
                if (result.returncode != 1 or 'PASS: exact tool list' not in result.stdout
                        or 'MCP canary failed: Approved call exceeded the client wall-clock budget' not in result.stderr.splitlines()):
                    raise RuntimeError('Expected client deadline during the held fixture call')
                docker('exec', '-T', 'smoke-lifecycle', 'test', '-f', '/tmp/call-started')
                docker('exec', '-T', 'smoke-lifecycle', 'test', '!', '-e', '/tmp/call-finished')
                # Release only after the client has returned. A marker is written
                # by the fixture's handler even if delivery to the client fails.
                docker('exec', '-T', 'smoke-lifecycle', 'touch', '/tmp/release-call')
                docker('exec', '-T', 'smoke-lifecycle', 'python3', '-c',
                       'import time; from pathlib import Path\n'
                       'for _ in range(40):\n'
                       ' if Path("/tmp/call-finished").exists(): break\n'
                       ' time.sleep(.05)\n'
                       'else: raise SystemExit(1)')
                print('PASS: the synthetic upstream handler finished after the SDK had already stopped waiting.')
                attempts = subprocess.check_output([*compose, 'exec', '-T', 'smoke-lifecycle', 'wc', '-l',
                                                   '/tmp/call-attempts'], cwd=root, env=env, text=True, timeout=5)
                if attempts.split()[0] != '1':
                    raise RuntimeError('The held call reached the upstream more than once')
                print('PASS: the single SDK call reached the upstream exactly once; no retry occurred.')
            finally:
                docker('exec', '-T', 'smoke-lifecycle', 'rm', '-f', marker, '/tmp/call-started',
                       '/tmp/call-finished', '/tmp/release-call', '/tmp/call-attempts')
        if args.otel_strict:
            denials_before_tool = db_query(denial_sql)
            denied_trace = secrets.token_hex(16)
            denied_trace_file = audit_root / 'denied-trace.txt'
            denied_trace_file.write_text(denied_trace + '\n', encoding='ascii')
            # Same authenticated reader and virtual server, different trace and harmless tool.
            deny_headers = {**headers, 'traceparent': f'00-{denied_trace}-{secrets.token_hex(8)}-01'}
            denied_code, denied_result, _ = rpc(path, 'tools/call', {'name': excluded['name'], 'arguments': {}},
                                                reader, deny_headers, base=ingress)
            denied_payload = (denied_result or {}).get('result', {})
            if (denied_code != 200 or denied_payload.get('isError') is not True
                    or denied_payload.get('content') != [{'type': 'text', 'text': f"Unknown tool: {excluded['name']}"}]):
                raise RuntimeError('Audit trace control did not receive an explicit visibility denial')
            if db_query(denial_sql) != denials_before_tool:
                raise RuntimeError('Visibility denial changed the Reader RBAC denial count; review vendor behavior')
            print('PASS: traced tool visibility denial did not increment the Reader permission audit count.')
            unknown_trace = secrets.token_hex(16)
            unknown_name = 'unregistered-fixture-readonly-' + secrets.token_hex(8)
            unknown_headers = {**headers, 'traceparent': f'00-{unknown_trace}-{secrets.token_hex(8)}-01'}
            code, result, _ = rpc(path, 'tools/call', {'name': unknown_name, 'arguments': {}},
                                  reader, unknown_headers, base=ingress)
            payload = (result or {}).get('result', {})
            if (code != 200 or payload.get('isError') is not True
                    or payload.get('content') != [{'type': 'text', 'text': f'Unknown tool: {unknown_name}'}]):
                raise RuntimeError('Unregistered fixture tool did not return the same visibility denial shape')
            if db_query(denial_sql) != denials_before_tool:
                raise RuntimeError('Unregistered tool changed the Reader RBAC denial count; review vendor behavior')
            print('PASS: unregistered and registered-but-excluded tools share the denial shape and neither increments RBAC audit.')
        rotation = verify_reader_rotation(reader, team_id, path, allowed['name'], headers) if args.rotate_reader else None
        removal_path = f'/teams/{team_id}/members/{quote(email, safe="")}'
        before_removal = (rotation[0] if rotation else dump_database()) if args.restore else None
        # Measure both operation deltas separately; an aggregate denial count
        # is not evidence that team removal or the following call was audited.
        before_removal_denials = int(db_query(denial_sql))
        removal_trace = secrets.token_hex(16)
        removed, _, _ = request(removal_path, token=admin, http_method='DELETE')
        if not 200 <= removed < 300:
            raise RuntimeError(f'Team removal failed (HTTP {removed})')
        after_removal_denials = int(db_query(denial_sql))
        revoked_headers = {**headers, 'traceparent': f'00-{removal_trace}-{secrets.token_hex(8)}-01'}
        code, data, _ = rpc(path, 'tools/call', {'name': allowed['name'], 'arguments': {}}, reader, revoked_headers, base=ingress)
        if code in (401, 403, 404) or (code == 200 and data and 'error' in data):
            after_denied_call = int(db_query(denial_sql))
            print(f'Revocation audit counts: removal delta={after_removal_denials - before_removal_denials}, '
                  f'blocked call delta={after_denied_call - after_removal_denials}.')
            print('PASS: team removal blocks the existing reader session on its next call.')
        elif code == 200 and data and data.get('result', {}).get('content') and not data['result'].get('isError'):
            print('GAP: an existing reader session still invokes the tool after team removal.')
            if args.require_revocation:
                raise RuntimeError('Immediate membership revocation is required for this acceptance run')
        else:
            raise RuntimeError(f'Could not verify access after team removal (HTTP {code})')
        # Query the disposable DB only; report counts, never audit payloads.
        counts = db_query("SELECT COUNT(*) FILTER (WHERE user_email = 'readonly-smoke@example.com' "
                          "AND granted), COUNT(*) FILTER (WHERE user_email = 'readonly-smoke@example.com' "
                          "AND NOT granted) FROM permission_audit_log")
        grants, denials = (int(value) for value in counts.split('|'))
        if not grants or not denials:
            raise RuntimeError(f'RBAC audit is missing reader decisions: grants={grants}, denials={denials}')
        print(f'PASS: RBAC audit attributes decisions to the reader (grants={grants}, denials={denials}).')
        rows = db_query("SELECT COALESCE(t.user_email, '[unattributed]'), s.status, COUNT(*) "
                        "FROM observability_spans s JOIN observability_traces t USING (trace_id) "
                        "WHERE s.name = 'tool.invoke' AND s.resource_name LIKE '%get_system_time' "
                        "GROUP BY 1, 2")
        trace_rows = [line.split('|') for line in rows.splitlines()]
        if not any(status == 'ok' and int(count) > 0 for _, status, count in trace_rows):
            raise RuntimeError('No successful tool invocation span was persisted')
        print('PASS: internal observability persisted the successful tool invocation span.')
        attributed = any(actor == email and status == 'ok' for actor, status, _ in trace_rows)
        if attributed:
            print('PASS: tool invocation span is attributable to the reader.')
        else:
            print('GAP: tool invocation span does not carry the authenticated reader identity.')
        if args.otel:
            for _ in range(10):
                logs = subprocess.check_output([*compose, 'logs', '--no-color', '--no-log-prefix', 'smoke-collector'],
                                               cwd=root, env=env, text=True, encoding='utf-8', errors='replace')
                spans = [span for span in re.split(r'(?m)^\s*(?:Span #\d+|ScopeSpans #\d+|ResourceSpans #\d+)', logs)
                         if re.search(r'(?m)^\s*(?:->\s*)?Name\s*:\s*(?:tool\.invoke|Tool: [^\r\n]+)\s*$', span)
                         and any(name in span for name in (allowed['name'], allowed['id'], 'get_system_time'))]
                if spans:
                    break
                time.sleep(1)
            else:
                gateway_logs = subprocess.check_output([*compose, 'logs', '--no-color', '--no-log-prefix', 'gateway'],
                                                       cwd=root, env=env, text=True, encoding='utf-8', errors='replace')
                labels = sorted(set(re.findall(r'(?im)^\s*(?:->\s*)?Name\s*:\s*([\w. -]+)$', logs)))
                print('Collector span labels:', ', '.join(labels[:25]))
                raise RuntimeError('No matching tool span received (collector span headers: '
                                   f'{logs.count("Span #")}; gateway OTLP error hints: '
                                   f'{len(re.findall(r"(?im)^.*(?:export.*(?:fail|error)|telemetry.*not available)", gateway_logs))})')
            if any(reader in span or password in span or re.search(r'(?im)^\s*->\s*(?:[\w.]+\.)?(?:input|output):', span) for span in spans):
                raise RuntimeError('Unexpected credential or payload attribute in the tool trace')
            export_attributed = any('user.email: Str(' + email + ')' in span for span in spans)
            if export_attributed:
                print('PASS: vendor OTLP tool span carries the authenticated reader identity.')
            else:
                print('GAP: vendor OTLP tool span has no verified reader attribution.')
            attributed |= export_attributed
        if args.otel_strict:
            audit_until = datetime.now(timezone.utc).isoformat()
            audit_dir = audit_root / 'strict'
            storage_checks = ['--owner-only', '--reject-extended-acl'] if sys.platform.startswith('linux') else []
            check = [sys.executable, str(root / 'check-audit.py'), str(audit_dir), *storage_checks,
                     '--strict-fields', '--require-success', '--expect-single', '--actor-stdin',
                     '--since', audit_since, '--until', audit_until, '--trace-file', str(audit_trace_file),
                     '--expect-route', f"{allowed['name']}={server['id']}"]
            for _ in range(12):
                outcome = subprocess.run(check, input=email + '\n', cwd=root, text=True, capture_output=True, timeout=10)
                if outcome.returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError('Strict sink did not retain an allowed attributed success with approved metadata')
            denied_check = check.copy()
            denied_check[denied_check.index('--trace-file') + 1] = str(denied_trace_file)
            cross = subprocess.run(denied_check, input=email + '\n', cwd=root, text=True, capture_output=True, timeout=10)
            if cross.returncode != 1 or 'missing_expected_tools=1' not in cross.stdout:
                raise RuntimeError('A traced denial unexpectedly satisfied the approved success evidence')
            # The strict success sink is not an attribution source for denials.
            # Alert if a vendor upgrade changes its span behavior rather than silently claiming coverage.
            for log in audit_dir.iterdir():
                for line in log.read_text(encoding='utf-8').splitlines():
                    for resource in json.loads(line)['resourceSpans']:
                        for scope in resource['scopeSpans']:
                            if any(span.get('traceId') in {denied_trace, unknown_trace} for span in scope['spans']):
                                raise RuntimeError('Denied tool now produces a retained span; review the vendor audit boundary')
            print('PASS: denied trace cannot substitute for approved success; strict sink retains no denial span.')
            if any((audit_root / 'legacy').iterdir()):
                raise RuntimeError('Strict audit output contaminated the legacy directory')
            print(outcome.stdout.strip())
            print('PASS: gateway exported attributed success to strict storage, leaving the legacy directory untouched.')
            # Recreate only the sink with its prior overlay. Keep the gateway and
            # both data directories in place; do not send old files to the new sink.
            legacy_compose = compose.copy()
            index = legacy_compose.index('compose.audit-minimal.yaml')
            del legacy_compose[index - 1:index + 1]
            subprocess.run([*legacy_compose, 'up', '-d', '--no-deps', '--force-recreate', 'contextforge-audit'],
                           cwd=root, env=env, check=True, timeout=120)
            before = {file.name: file.read_bytes() for file in audit_dir.iterdir()}
            rollback_since = datetime.now(timezone.utc).isoformat()
            code, record, _ = rpc(path, 'tools/call', {'name': allowed['name'], 'arguments': {}},
                                  admin, {'MCP-Protocol-Version': init['protocolVersion']}, base=ingress)
            rollback_until = datetime.now(timezone.utc).isoformat()
            payload = (record or {}).get('result', {})
            if code != 200 or payload.get('isError') or not payload.get('content'):
                raise RuntimeError('Approved tool did not work after the collector rollback')
            legacy_check = [sys.executable, str(root / 'check-audit.py'), str(audit_root / 'legacy'), *storage_checks,
                            '--require-success', '--actor-stdin', '--since', rollback_since, '--until', rollback_until,
                            '--expect-route', f"{allowed['name']}={server['id']}"]
            for _ in range(15):
                rollback = subprocess.run(legacy_check, input=env['PLATFORM_ADMIN_EMAIL'] + '\n', cwd=root,
                                          text=True, capture_output=True, timeout=10)
                if rollback.returncode == 0:
                    break
                time.sleep(1)
            else:
                raise RuntimeError('Rolled-back Collector did not retain a newly attributed success')
            if {file.name: file.read_bytes() for file in audit_dir.iterdir()} != before:
                raise RuntimeError('Collector rollback modified strict audit files')
            print('PASS: Collector rollback received new legacy records without modifying strict audit files.')
            attributed = True
        if args.require_attribution and not attributed:
            raise RuntimeError('Tool invocation attribution is required for this acceptance run')
        if args.restore:
            verify_restore(path, allowed['name'], expected_names, team_id, email, password, reader,
                           outsider_email, outsider_password, before_removal, removal_path, rotation)

    def verify_reader_rotation(session_token, team_id, path, tool, headers):
        def issue(name):
            created = api('/tokens', {'name': name, 'team_id': team_id, 'expires_in_days': 7}, session_token)
            if not created.get('access_token') or not created.get('token', {}).get('id'):
                raise RuntimeError('Reader token issuance returned incomplete metadata')
            return created['token']['id'], created['access_token']

        def call(token):
            return rpc(path, 'tools/call', {'name': tool, 'arguments': {}}, token, headers, base=ingress)

        def successful(token):
            status, result, _ = call(token)
            result = (result or {}).get('result', {})
            return status == 200 and not result.get('isError') and bool(result.get('content'))

        old_id, old = issue('Disposable reader previous')
        new_id, new = issue('Disposable reader replacement')
        if old_id == new_id or old == new or not successful(old) or not successful(new):
            raise RuntimeError('Reader credentials did not both work during overlap')
        token_path = '/tokens/' + quote(str(old_id), safe='')
        archive = dump_database() if args.restore else None
        revoked, _, _ = request(token_path, token=session_token, http_method='DELETE')
        if revoked != 204:
            raise RuntimeError(f'Expected old Reader token revocation HTTP 204, received {revoked}')
        status, payload, _ = call(old)
        if status not in (401, 403) and not (status == 200 and isinstance((payload or {}).get('error'), dict)):
            raise RuntimeError(f'Old Reader credential was not explicitly rejected (HTTP {status})')
        if not successful(new):
            raise RuntimeError('Replacement Reader credential failed after old token revocation')
        print('PASS: Reader rotation preserved overlap, rejected the revoked token, and kept its replacement working.')
        return archive, token_path, old, new

    def dump_database():
        archive = subprocess.check_output([*compose, 'exec', '-T', 'smoke-db', 'pg_dump', '-Fc',
                                           '-U', 'contextforge', '-d', 'contextforge'],
                                          cwd=root, env=env, timeout=45)
        if not archive.startswith(b'PGDMP'):
            raise RuntimeError('PostgreSQL did not produce the requested archive format')
        return archive

    def verify_restore(path, tool, expected_names, team_id, removed_email, removed_password, old_token,
                       outsider_email, outsider_password, before_removal, removal_path, rotation):
        # All commands run inside the disposable smoke database container. The archive
        # stays in process memory and neither database URL nor SQL results are printed.
        db = [*compose, 'exec', '-T', 'smoke-db']
        def sql(database, query):
            return subprocess.check_output([*db, 'psql', '-X', '-v', 'ON_ERROR_STOP=1',
                                            '-U', 'contextforge', '-d', database, '-Atc', query],
                                           cwd=root, env=env, text=True, timeout=25).strip()
        def snapshot(database):
            return sql(database, 'SELECT (SELECT count(*) FROM email_users), '
                       '(SELECT count(*) FROM servers), (SELECT count(*) FROM tools), '
                       '(SELECT count(*) FROM server_tool_association), '
                       '(SELECT count(*) FROM permission_audit_log)')
        docker('stop', 'gateway')
        expected = snapshot('contextforge')
        if not expected or any(int(count) < 1 for count in expected.split('|')):
            raise RuntimeError('Backup fixture is missing identity, server, tool, or audit data')
        sql('postgres', 'CREATE ROLE contextforge_restore_outsider NOLOGIN')

        def restore(database, archive, expect_failure=False):
            sql('postgres', f'CREATE DATABASE {database} OWNER contextforge_app')
            # --no-privileges intentionally excludes archived ACLs. Reapply and verify
            # the deployment boundary before the gateway can use this database.
            sql('postgres', f'REVOKE CONNECT ON DATABASE {database} FROM PUBLIC')
            privileges = sql('postgres', f"SELECT has_database_privilege('contextforge_app', '{database}', 'CONNECT'), "
                             f"has_database_privilege('contextforge_restore_outsider', '{database}', 'CONNECT')")
            if privileges != 't|f':
                raise RuntimeError('Restore database must allow the gateway owner and reject unrelated roles')
            result = subprocess.run([*db, 'pg_restore', '--exit-on-error', '--single-transaction', '--role=contextforge_app',
                                     '--no-owner', '--no-privileges', '-U', 'contextforge', '-d', database],
                                    cwd=root, env=env, input=archive, capture_output=True, timeout=50)
            if not expect_failure:
                if result.returncode != 0:
                    raise RuntimeError(f'pg_restore failed (exit {result.returncode})')
                isolation = sql(database, """
                    SELECT has_schema_privilege('contextforge_app', 'public', 'CREATE'),
                           NOT EXISTS (SELECT 1 FROM pg_namespace n
                                       CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n', n.nspowner))) a
                                       WHERE n.nspname = 'public' AND a.grantee = 0 AND a.privilege_type = 'CREATE'),
                           NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                                       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'S')
                                             AND c.relowner <> 'contextforge_app'::regrole)
                """)
                if isolation != 't|t|t':
                    raise RuntimeError('Restored schema creation rights or relation ownership differ from the pilot policy')
            return result.returncode

        def check_archive_catalog(archive):
            # Listing requires no target database and does not inspect row contents.
            # A readable table of contents is not proof that the payload restores.
            result = subprocess.run([*db, 'pg_restore', '--list'], cwd=root, env=env,
                                    input=archive, capture_output=True, timeout=15)
            entries = {tuple(line.split()[3:7]) for line in result.stdout.decode('utf-8', errors='replace').splitlines()
                       if line and not line.startswith(';')}
            required = {'alembic_version', 'email_users', 'servers', 'tools', 'server_tool_association',
                        'permission_audit_log', 'email_api_tokens'}
            return result.returncode == 0 and all(('TABLE', 'DATA', 'public', name) in entries for name in required)

        archive = dump_database()
        if not check_archive_catalog(archive):
            raise RuntimeError('Archive catalog is missing required gateway data entries')
        unrelated = subprocess.check_output([*db, 'pg_dump', '-Fc', '-U', 'contextforge', '-d', 'postgres'],
                                            cwd=root, env=env, timeout=45)
        if check_archive_catalog(unrelated):
            raise RuntimeError('An unrelated valid database archive passed the catalog check')
        print('PASS: offline archive catalog includes required recovery data and rejects an unrelated valid archive.')
        if restore('contextforge_damaged', archive[:len(archive) // 2], expect_failure=True) == 0:
            raise RuntimeError('pg_restore accepted a truncated archive')
        if sql('contextforge_damaged', "SELECT count(*) FROM pg_tables WHERE schemaname = 'public'") != '0':
            raise RuntimeError('Failed restore left partially restored application tables')
        print('PASS: truncated archive failed closed and left no application tables; damaged database was not started.')
        started = time.monotonic()
        restore('contextforge_restore', archive)
        archive_restored_at = time.monotonic()
        print(f'Fixture target setup and pg_restore completed in {archive_restored_at - started:.2f}s (not a production RTO).')
        print('PASS: restored database denies unrelated roles and PUBLIC schema creation; the gateway owns application tables and sequences.')
        actual = snapshot('contextforge_restore')
        if actual != expected:
            raise RuntimeError('Restored identity, virtual service, tool, or audit counts do not match fixture')
        migrations = sql('contextforge_restore', 'SELECT version_num FROM alembic_version ORDER BY version_num')
        if not migrations or migrations != sql('contextforge', 'SELECT version_num FROM alembic_version ORDER BY version_num'):
            raise RuntimeError('Restored database migration revision differs from original')
        print('PASS: pg_dump/pg_restore preserved identities, virtual tools, permission audit, and schema revision in a fresh database.')

        # Recreate only the isolated gateway against the restored database. The revision
        # and selected data were compared before the normal startup path runs.
        def start_from(database):
            restored_env = dict(env, DATABASE_URL=env['DATABASE_URL'].rsplit('/', 1)[0] + '/' + database)
            subprocess.run([*compose, 'up', '-d', '--wait', '--wait-timeout', '150', '--force-recreate', 'gateway'],
                           cwd=root, env=restored_env, check=True, timeout=180)

        def verify_authorized_member(admin):
            # Use a new fixture account, never re-add the removed Reader. The
            # exact list plus a real call distinguishes policy denials from outages.
            verifier = 'restore-verifier@example.com'
            password = fixture_password()
            api('/auth/email/admin/users', {'email': verifier, 'password': password, 'is_admin': False}, admin)
            api(f'/teams/{team_id}/members', {'email': verifier, 'role': 'member'}, admin)
            token = login(verifier, password)
            status, hello, response_headers = rpc(path, 'initialize', init, token, base=ingress)
            if status != 200 or not hello or 'result' not in hello:
                raise RuntimeError('Authorized verifier did not reach restored MCP service')
            headers = {'MCP-Protocol-Version': hello['result']['protocolVersion']}
            if response_headers.get('Mcp-Session-Id'):
                headers['Mcp-Session-Id'] = response_headers['Mcp-Session-Id']
            rpc(path, 'notifications/initialized', {}, token, headers, notification=True, base=ingress)
            code, result, _ = rpc(path, 'tools/list', {}, token, headers, base=ingress)
            page = (result or {}).get('result', {})
            names = [entry['name'] for entry in page.get('tools', [])]
            if code != 200 or set(names) != expected_names or len(names) != len(expected_names) or page.get('nextCursor'):
                raise RuntimeError('Restored virtual service tool allowlist differs from the approved fixture')
            code, result, _ = rpc(path, 'tools/call', {'name': tool, 'arguments': {}}, token, headers, base=ingress)
            payload = (result or {}).get('result', {})
            if code != 200 or payload.get('isError') or not payload.get('content'):
                raise RuntimeError('Restored authorized tool did not return content')
            return token

        start_from('contextforge_restore')
        gateway_ready_at = time.monotonic()
        print(f'Fixture gateway healthy {gateway_ready_at - started:.2f}s after target setup began (not a production RTO).')

        def login(email, password):
            return api('/auth/email/login', {'email': email, 'password': password})['access_token']
        restored_admin = login(env['PLATFORM_ADMIN_EMAIL'], env['PLATFORM_ADMIN_PASSWORD'])
        if not restored_admin:
            raise RuntimeError('Restored admin identity could not authenticate')
        if rpc(path, 'initialize', init, base=ingress)[0] not in (401, 403):
            raise RuntimeError('Restored gateway failed to enforce anonymous auth on the virtual route')

        def denies_invoke(token):
            status, data, response_headers = rpc(path, 'initialize', init, token, base=ingress)
            if status in (401, 403, 404) or (status == 200 and data and 'error' in data):
                return True
            if status != 200 or not data or 'result' not in data:
                raise RuntimeError(f'Restored access check had unexpected initialize response (HTTP {status})')
            headers = {'MCP-Protocol-Version': data['result']['protocolVersion']}
            if response_headers.get('Mcp-Session-Id'):
                headers['Mcp-Session-Id'] = response_headers['Mcp-Session-Id']
            rpc(path, 'notifications/initialized', {}, token, headers, notification=True, base=ingress)
            code, result, _ = rpc(path, 'tools/call', {'name': tool, 'arguments': {}}, token, headers, base=ingress)
            return code in (401, 403, 404) or (code == 200 and result and 'error' in result)

        if not all(denies_invoke(token) for token in (
                old_token, login(removed_email, removed_password), login(outsider_email, outsider_password))):
            raise RuntimeError('Restored gateway allowed a removed or unrelated reader to invoke the tool')
        print('PASS: restored gateway rejected anonymous access and denied old/fresh credentials of the removed reader and the outsider.')
        if rotation:
            _, _, revoked_token, replacement = rotation
            if rpc(path, 'initialize', init, revoked_token, base=ingress)[0] not in (401, 403):
                raise RuntimeError('Post-revocation archive did not preserve rejection of the explicitly revoked token')
            if not denies_invoke(replacement):
                raise RuntimeError('Post-revocation archive allowed replacement token access after team removal')
            print('PASS: post-revocation archive rejected the revoked API token and blocked the replacement after team removal.')
        verify_authorized_member(restored_admin)
        print(f'PASS: post-revocation archive verified through an authorized read-only call in '
              f'{time.monotonic() - started:.2f}s from target setup (not a production RTO).')
        # Recover an older snapshot independently. Its membership is stale: demonstrate
        # that solely inside the fixture before replaying the removal through the admin API.
        replay_started = time.monotonic()
        restore('contextforge_before_removal', before_removal)
        start_from('contextforge_before_removal')
        restored_admin = login(env['PLATFORM_ADMIN_EMAIL'], env['PLATFORM_ADMIN_PASSWORD'])
        def can_invoke(token):
            code, result, _ = rpc(path, 'tools/call', {'name': tool, 'arguments': {}}, token,
                                  {'MCP-Protocol-Version': init['protocolVersion']}, base=ingress)
            payload = (result or {}).get('result', {})
            return code == 200 and bool(payload.get('content')) and not payload.get('isError')

        if not can_invoke(old_token):
            raise RuntimeError('Pre-removal snapshot did not demonstrate stale reader access')
        if rotation:
            _, token_path, revoked_token, replacement = rotation
            if not can_invoke(revoked_token) or not can_invoke(replacement):
                raise RuntimeError('Pre-revocation snapshot did not recreate both Reader credentials')
            owner_session = login(removed_email, removed_password)
            revoked, _, _ = request(token_path, token=owner_session, http_method='DELETE')
            if revoked != 204 or rpc(path, 'initialize', init, revoked_token, base=ingress)[0] not in (401, 403):
                raise RuntimeError('Restored Reader token was not explicitly rejected after revocation replay')
            if not can_invoke(replacement):
                raise RuntimeError('Replayed token revocation unexpectedly blocked the replacement')
            print('PASS: restoring before token revocation revived the old token; replay blocked it without affecting the replacement.')
        replay, _, _ = request(removal_path, token=restored_admin, http_method='DELETE')
        if not 200 <= replay < 300:
            raise RuntimeError(f'Restored membership removal failed (HTTP {replay})')
        after_replay = [old_token, login(removed_email, removed_password)]
        if rotation:
            after_replay.append(replacement)
        if not all(denies_invoke(token) for token in after_replay):
            raise RuntimeError('Older archive still grants removed reader access after revocation replay')
        print('PASS: replaying team removal on the pre-removal snapshot blocks both old and freshly issued Reader credentials.')
        verifier_token = verify_authorized_member(restored_admin)
        print('PASS: a newly authorized member can list exactly the restored allowlist and call its read-only tool.')
        print(f'Fixture older-snapshot recovery through replay and successful read-only call: '
              f'{time.monotonic() - replay_started:.2f}s (not a production RTO).')
        # Recreate only the isolated gateway to discard in-memory auth state.
        start_from('contextforge_before_removal')
        if rotation and rpc(path, 'initialize', init, revoked_token, base=ingress)[0] not in (401, 403):
            raise RuntimeError('Replayed token revocation did not survive gateway recreation')
        if not all(denies_invoke(token) for token in after_replay):
            raise RuntimeError('Replayed team removal did not survive gateway recreation')
        if not can_invoke(verifier_token):
            raise RuntimeError('Authorized verifier could not call after gateway recreation')
        print('PASS: replayed revocations and authorized access survived isolated gateway recreation.')

    docker('config', '-q')
    try:
        deps = ['smoke-db'] + (['smoke-redis'] if args.redis else [])
        docker('up', '-d', '--wait', '--wait-timeout', '90', *deps)
        if args.redis:
            if redis_cli('smoke-operator', 'SET', 'foreign:fixture', 'untouched') != 'OK':
                raise RuntimeError('Could not create disposable foreign namespace fixture')
            for operation in (('GET', 'foreign:fixture'), ('SET', 'foreign:fixture', 'changed'),
                              ('PUBLISH', 'foreign:fixture', 'message'), ('FLUSHDB',)):
                if not redis_cli('smoke-gateway', *operation).startswith('NOPERM'):
                    raise RuntimeError(f'Redis fixture should reject {operation[0]} outside its ACL')
            if redis_cli('smoke-operator', 'ACL', 'LOG', 'RESET') != 'OK':
                raise RuntimeError('Could not reset the disposable ACL log before runtime verification')
            print('PASS: disposable ACL denies access to foreign keys/channels and wide deletes.')
        # Use vendor psql and a non-admin role owned by this disposable database only.
        subprocess.run([*compose, 'exec', '-T', 'smoke-db', 'psql', '-v', 'ON_ERROR_STOP=1',
                        '-U', 'contextforge', '-d', 'contextforge'], cwd=root, env=env, check=True, text=True,
                       input="CREATE ROLE contextforge_app LOGIN PASSWORD 'smoke-app-only';\n"
                             "ALTER DATABASE contextforge OWNER TO contextforge_app;\n")
        if probe(compose, env) != 1:
            raise RuntimeError('Preflight should reject the fixture bootstrap superuser')
        env['DATABASE_URL'] = 'postgresql+psycopg://contextforge_app:smoke-app-only@smoke-db:5432/contextforge'
        if probe(compose, env) != 1:
            raise RuntimeError('Preflight should reject default PUBLIC CONNECT even with a dedicated role')
        subprocess.run([*compose, 'exec', '-T', 'smoke-db', 'psql', '-v', 'ON_ERROR_STOP=1',
                        '-U', 'contextforge', '-d', 'contextforge', '-c',
                        'REVOKE CONNECT ON DATABASE contextforge FROM PUBLIC'], cwd=root, env=env, check=True)
        for briefly_grant, undo in (('GRANT pg_read_all_data TO contextforge_app', 'REVOKE pg_read_all_data FROM contextforge_app'),
                                    ('ALTER ROLE contextforge_app REPLICATION', 'ALTER ROLE contextforge_app NOREPLICATION'),
                                    ('CREATE TABLE public.foreign_fixture (id integer)', 'DROP TABLE public.foreign_fixture'),
                                    ('CREATE SEQUENCE public.foreign_fixture', 'DROP SEQUENCE public.foreign_fixture'),
                                    ('GRANT CREATE ON SCHEMA public TO PUBLIC', 'REVOKE CREATE ON SCHEMA public FROM PUBLIC')):
            # Isolated synthetic cluster only: elevated role capabilities and
            # wrong ownership must be rejected before the gateway starts.
            role_sql = [*compose, 'exec', '-T', 'smoke-db', 'psql', '-v', 'ON_ERROR_STOP=1',
                        '-U', 'contextforge', '-d', 'contextforge', '-c']
            subprocess.run([*role_sql, briefly_grant], cwd=root, env=env, check=True, timeout=15)
            try:
                if probe(compose, env) != 1:
                    raise RuntimeError('Preflight should reject elevated fixture role capabilities')
            finally:
                subprocess.run([*role_sql, undo], cwd=root, env=env, check=True, timeout=15)
        if probe(compose, env) != 0:
            raise RuntimeError('Preflight rejected the dedicated fixture role')
        if probe(compose, env, require_postgres_tls=True) != 1:
            raise RuntimeError('Strict TLS preflight should reject the plaintext PostgreSQL fixture')
        if probe(compose, env, require_postgres_verify_full=True) != 1:
            raise RuntimeError('Verify-full preflight should reject a URL without explicit certificate validation')
        try:
            docker('up', '-d', '--wait', '--wait-timeout', '150')
        except subprocess.CalledProcessError:
            if args.redis:
                acl_rows = redis_cli('smoke-operator', 'ACL', 'LOG').splitlines()
                hints = [(row, acl_rows[index + 1]) for index, row in enumerate(acl_rows[:-1])
                         if row in ('reason', 'object')]
                print('Disposable Redis ACL diagnostics:', hints[-20:])
            raise
        with urllib.request.urlopen('http://127.0.0.1:14444/health', timeout=5) as response:
            if json.load(response).get('status') != 'healthy':
                raise RuntimeError('Gateway health is not healthy')
        status, _, _ = rpc('/mcp', 'initialize', init)
        if status not in (401, 403):
            raise RuntimeError(f'Anonymous initialization should require authentication; HTTP {status}')
        print(f'PASS: isolated PostgreSQL startup and authentication rejection (HTTP {status}).')
        if args.policy:
            verify_policy()
        if args.redis:
            keys = redis_cli('smoke-operator', '--scan').splitlines()
            known_fixed = {'gateway_service_leader', 'plugin:global:enabled'}
            foreign = [key for key in keys if key not in known_fixed | {'foreign:fixture'} and not key.startswith('cf:smoke:')]
            if foreign or not any(key.startswith('cf:smoke:') for key in keys):
                raise RuntimeError(f'Unexpected Redis key distribution (out_of_scope={len(foreign)}, '
                                   f'namespaced={sum(key.startswith("cf:smoke:") for key in keys)})')
            if redis_cli('smoke-operator', 'GET', 'foreign:fixture') != 'untouched':
                raise RuntimeError('Foreign cache fixture was modified')
            denied = redis_cli('smoke-operator', 'ACL', 'LOG').splitlines()
            if any(line == 'smoke-gateway' for line in denied):
                # Print only the categories, never key names, ACL payloads or user metadata.
                reasons = {denied[index + 1] for index, line in enumerate(denied[:-1])
                           if line == 'reason' and denied[index + 1] in {'key', 'channel', 'command', 'auth'}}
                objects = sorted({denied[index + 1] for index, line in enumerate(denied[:-1]) if line == 'object'})
                print('Redis runtime ACL diagnostics (disposable data only):', objects[:20])
                raise RuntimeError(f'Redis ACL refused a gateway runtime operation ({sorted(reasons)})')
            print('PASS: gateway populated the test namespace without a runtime ACL refusal.')
    finally:
        try:
            docker('down', '--volumes')
        finally:
            if audit_tmp is not None:
                audit_tmp.cleanup()


if __name__ == '__main__':
    main()
