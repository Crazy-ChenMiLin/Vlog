import importlib.util
import json
from pathlib import Path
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
