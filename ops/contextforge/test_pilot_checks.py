import importlib.util
import io
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

spec = importlib.util.spec_from_file_location('pilot_checks', Path(__file__).with_name('run-pilot-checks.py'))
pilot = importlib.util.module_from_spec(spec)
spec.loader.exec_module(pilot)


class ManifestPolicyTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.origin = 'https://gateway.example.invalid:9444'
        self.entry = pilot.PILOTS[1]
        self.manifest = {'serverId': 'a' * 32, 'origin': self.origin, 'allowed': sorted(self.entry[2]), 'tool': self.entry[3]}

    def check(self):
        (self.root / self.entry[1]).write_text(json.dumps(self.manifest), encoding='utf-8')
        return pilot.checked_manifest(self.root, self.entry, self.origin)

    def test_correct_manifest_resolves_exact_virtual_url(self):
        self.assertEqual(self.check()[1], self.origin + '/servers/' + 'a' * 32 + '/mcp')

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
        for value in ('', 'a b', 'a\nb', 'a' * 8193):
            with self.assertRaises(ValueError):
                pilot.validated_token(io.StringIO(value))

    def test_process_report_extracts_only_fixed_metrics_and_outcome(self):
        result = subprocess.CompletedProcess(['docker'], 1,
            stdout='PASS: initialize in 1.23s.\nPASS: exact tool list (7) in 2.34s.\nprivate response\n',
            stderr='private credential example')
        report = pilot.summarize_process(result, 8.765)
        self.assertEqual(report, {'ok': False, 'elapsed_seconds': 8.77,
                                  'phases_seconds': {'initialize': 1.23, 'tools_list': 2.34}})
