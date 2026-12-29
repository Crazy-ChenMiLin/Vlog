import importlib.util
import io
import json
import os
import stat
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('pilot_checks', Path(__file__).with_name('run-pilot-checks.py'))
pilot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pilot)


class ManifestPolicyTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        # Fixture metadata must match the production owner-only policy.
        if os.name == 'posix':
            saved_umask = os.umask(0o077)
            self.addCleanup(os.umask, saved_umask)
        self.origin = 'https://gateway.example.invalid:9444'
        self.entry = pilot.PILOTS[1]
        self.manifest = {'serverId': 'a' * 32, 'origin': self.origin, 'allowed': sorted(self.entry[2]), 'tool': self.entry[3]}

    def check(self):
        (self.root / self.entry[1]).write_text(json.dumps(self.manifest), encoding='utf-8')
        return pilot.checked_manifest(self.root, self.entry, self.origin)

    @unittest.skipUnless(os.name == 'posix', 'POSIX mode and hard-link semantics')
    def test_protected_state_rejects_broad_mode_or_extra_link(self):
        state = self.root.resolve()
        path = state / 'reader-fixture.token'
        path.write_bytes(b'fixture')
        self.assertEqual(pilot.read_protected(path, state, 8), b'fixture')
        path.chmod(0o644)
        with self.assertRaises(ValueError):
            pilot.read_protected(path, state, 8)
        path.chmod(0o600)
        os.link(path, state / 'extra-link')
        with self.assertRaises(ValueError):
            pilot.read_protected(path, state, 8)

    def test_correct_manifest_resolves_exact_virtual_url(self):
        self.assertEqual(self.check()[1], self.origin + '/servers/' + 'a' * 32 + '/mcp')

    def test_manifest_rejects_duplicate_keys_and_oversize_before_network(self):
        path = self.root / self.entry[1]
        path.write_text('{"origin":"https://wrong.example.invalid",' + json.dumps(self.manifest)[1:], encoding='utf-8')
        with self.assertRaises(ValueError):
            pilot.checked_manifest(self.root, self.entry, self.origin)
        path.write_bytes(b' ' * 65537)
        with self.assertRaises(ValueError):
            pilot.checked_manifest(self.root, self.entry, self.origin)

    def test_origin_drift_rejected(self):
        self.manifest['origin'] = 'https://other.example.invalid'
        with self.assertRaises(ValueError):
            self.check()

    def test_extra_tool_and_duplicates_rejected(self):
        for name in ('unexpected-tool', self.entry[3]):
            self.manifest['allowed'] = [self.entry[3], name]
            with self.assertRaises(ValueError):
                self.check()

    def test_pathlike_server_id_rejected(self):
        self.manifest['serverId'] = '../admin'
        with self.assertRaises(ValueError):
            self.check()

    def test_excluded_tool_cannot_become_representative(self):
        self.manifest['tool'] = self.entry[4]
        with self.assertRaises(ValueError):
            self.check()

    def test_report_path_requires_new_file_under_state_dir(self):
        destination = self.root / 'pilot-report-fixture.json'
        self.assertEqual(pilot.report_path(self.root.resolve(), destination), destination)
        destination.touch()
        with self.assertRaises(FileExistsError):
            pilot.report_path(self.root.resolve(), destination)
        with self.assertRaises(ValueError):
            pilot.report_path(self.root.resolve(), self.root.parent / 'pilot-report-fixture.json')
        with self.assertRaises(ValueError):
            pilot.report_path(self.root.resolve(), self.root / 'credential-expiry.json')

    def test_candidate_trust_requires_a_separate_bounded_pem_in_state(self):
        state = self.root.resolve()
        active = state / 'pilot-ca.pem'
        active.write_text('active fixture', encoding='utf-8')
        candidate = state / 'candidate.pem'
        candidate.write_text('candidate fixture', encoding='utf-8')
        self.assertEqual(pilot.trust_file(state), active)
        self.assertEqual(pilot.trust_file(state, candidate), candidate)
        for path in (active, state.parent / 'external.pem', state / 'missing.pem', state / 'fixture.key'):
            with self.subTest(path=path.name), self.assertRaises(ValueError):
                pilot.trust_file(state, path)
        candidate.write_bytes(b'a' * (64 * 1024 + 1))
        with self.assertRaises(ValueError):
            pilot.trust_file(state, candidate)
        self.assertEqual(active.read_text(encoding='utf-8'), 'active fixture')

    def test_replacement_token_input_is_bounded(self):
        self.assertEqual(pilot.validated_token(io.StringIO('synthetic-token\r\n')), 'synthetic-token')
        for value in ('', 'a b', 'a\nb', 'a\n\n', 'a\x00', 'aé', 'a' * 8193):
            with self.assertRaises(ValueError):
                pilot.validated_token(io.StringIO(value))

    def run_with_tls(self, tls_result, verify, expiry_result=0):
        state = self.root.resolve()
        for label, file, names, called, _ in pilot.PILOTS:
            payload = {'serverId': ('b' if label == 'PMM' else 'a') * 32,
                       'origin': self.origin, 'allowed': sorted(names), 'tool': called}
            (state / file).write_text(json.dumps(payload), encoding='utf-8')
        (state / 'pilot-ca.pem').write_text('synthetic certificate', encoding='utf-8')
        expiry_data = b'{"reader":"2027-01-04T00:00:00Z","pmm_viewer":"2027-01-27T00:00:00Z"}'
        (state / 'credential-expiry.json').write_bytes(expiry_data)
        destination = state / 'pilot-report-fixture.json'
        commands = []

        def process(command, **kwargs):
            if any(Path(part).name == 'check-pilot-tls.py' for part in command):
                commands.append('tls')
                if isinstance(tls_result, Exception):
                    raise tls_result
                return subprocess.CompletedProcess(command, tls_result)
            if any(Path(part).name == 'check-expiry.py' for part in command):
                commands.append('expiry')
                self.assertIn('--metadata-stdin', command)
                self.assertEqual(kwargs['input'], expiry_data)
                self.assertNotIn(str(state / 'credential-expiry.json'), command)
                if isinstance(expiry_result, Exception):
                    raise expiry_result
                return subprocess.CompletedProcess(command, expiry_result)
            if command[0] == 'docker':
                commands.append('canary')
                self.assertEqual(kwargs['input'], 'fixture-token\n')
                self.assertNotIn('fixture-token', command)
                return subprocess.CompletedProcess(command, 0)
            self.fail('Unexpected subprocess')

        argv = ['run-pilot-checks.py', '--origin', self.origin, '--state-dir', str(state),
                '--reader-token-stdin', '--report', str(destination)]
        with patch.object(sys, 'argv', argv), patch.object(pilot.subprocess, 'run', side_effect=process), \
                patch.object(pilot, 'validated_token', return_value='fixture-token') as validate:
            self.assertEqual(pilot.run(), 1)
            if verify and expiry_result in (0, 1):
                validate.assert_called_once()
            else:
                validate.assert_not_called()
        if os.name == 'posix':
            self.assertEqual(stat.S_IMODE(destination.stat().st_mode), 0o600)
        report = json.loads(destination.read_text(encoding='utf-8'))
        self.assertEqual(report['tls_verified'], verify)
        self.assertFalse(report['tls_window_ok'])
        self.assertFalse(report['ok'])
        return report['services'], commands

    def test_unverified_tls_and_timeout_do_not_read_token_or_start_canary(self):
        for result in (3, subprocess.TimeoutExpired('TLS probe', 25)):
            with self.subTest(result=result):
                services, commands = self.run_with_tls(result, verify=False)
                self.assertEqual(commands, ['tls', 'expiry'])
                self.assertEqual(services, dict.fromkeys(('Zhiguang', 'PMM'),
                                                        {'ok': False, 'skip_reason': 'tls_not_verified'}))
                (self.root / 'pilot-report-fixture.json').unlink()

    def test_invalid_expiry_metadata_never_consumes_token_and_saves_report(self):
        for outcome in (3, subprocess.TimeoutExpired('expiry fixture', 10)):
            with self.subTest(outcome=outcome):
                services, commands = self.run_with_tls(1, verify=True, expiry_result=outcome)
                self.assertEqual(commands, ['tls', 'expiry'])
                self.assertEqual(services, dict.fromkeys(('Zhiguang', 'PMM'),
                                                        {'ok': False, 'skip_reason': 'credential_metadata_invalid'}))
                (self.root / 'pilot-report-fixture.json').unlink()

    def test_verified_tls_warning_still_runs_both_canaries(self):
        services, commands = self.run_with_tls(1, verify=True)
        self.assertEqual(commands, ['tls', 'expiry', 'canary', 'canary'])
        self.assertEqual(set(services), {'Zhiguang', 'PMM'})
        self.assertTrue(all(service['ok'] for service in services.values()))
        for result in services.values():
            self.assertTrue(result['started_at'].endswith('+00:00'))
            self.assertLessEqual(result['started_at'], result['finished_at'])

    def test_process_report_extracts_only_fixed_metrics_and_outcome(self):
        result = subprocess.CompletedProcess(['docker'], 1,
            stdout='PASS: initialize in 1.23s.\nPASS: exact tool list (7) in 2.34s.\nprivate response\n',
            stderr='private credential example')
        report = pilot.summarize_process(result, 8.765)
        self.assertEqual(report, {'ok': False, 'elapsed_seconds': 8.77, 'failure_category': 'unclassified',
                                  'phases_seconds': {'initialize': 1.23, 'tools_list': 2.34}})

    def test_failure_category_only_persists_fixed_labels(self):
        for message, expected in (
                ('MCPError,ReadTimeout', 'read_timeout'), ('ConnectTimeout', 'connect_timeout'),
                ('Expected ingress to reach the authentication layer (HTTP 403)', 'auth_layer_not_reached'),
                ('Read-only call failed: tool_lookup (2.10s)', 'tool_lookup'),
                ('Advertised tool set differs from the approved set', 'catalog_mismatch'),
                ('An excluded diagnostic tool did not return the expected visibility denial', 'visibility_denial_missing'),
                ('ReadTimeout: https://private.example.invalid/?token=synthetic', 'unclassified'),
                ('ArbitraryVendorError', 'unclassified')):
            with self.subTest(expected=expected):
                self.assertEqual(pilot.canary_failure_category('MCP canary failed: ' + message), expected)
