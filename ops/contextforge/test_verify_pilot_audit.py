import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('verify_pilot_audit', Path(__file__).with_name('verify-pilot-audit.py'))
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


class PilotAuditVerificationTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.state = Path(tmp.name).resolve()
        if os.name == 'posix':
            saved_umask = os.umask(0o077)
            self.addCleanup(os.umask, saved_umask)
        self.path = self.state / 'pilot-report-fixture.json'
        self.origin = 'https://pilot.example.invalid'
        self.report = {'ok': True, 'checked_at': self.instant(0), 'finished_at': self.instant(9), 'services': {}}
        self.spans = []
        for index, (label, filename, allowed, tool, _) in enumerate(verifier.pilot.PILOTS):
            server, trace, actor = str(index + 1) * 32, str(index + 3) * 32, 'reader@example.invalid'
            manifest = {'origin': self.origin, 'serverId': server, 'allowed': sorted(allowed), 'tool': tool}
            if index == 0:
                manifest['email'] = actor
            (self.state / filename).write_text(json.dumps(manifest), encoding='utf-8')
            start = index * 4 + 1
            self.report['services'][label] = {'ok': True, 'started_at': self.instant(start), 'finished_at': self.instant(start+3),
                                             'trace_id': trace}
            self.spans.append({'name': 'tool.invoke', 'traceId': trace, 'startTimeUnixNano': str(verifier.audit.after_ns(self.instant(start+1))),
                               'status': {'code': 1}, 'attributes': [{'key': key, 'value': {'stringValue': value}}
                           for key, value in {'tool.name': tool, 'server_id': server, 'user.email': actor}.items()]})

    @staticmethod
    def instant(seconds):
        return f'2026-12-29T00:00:{seconds:02d}+00:00'

    def verify(self):
        self.path.write_text(json.dumps(self.report), encoding='utf-8')
        data = {'resourceSpans': [{'scopeSpans': [{'scope': {'name': 'contextforge-audit'}, 'spans': self.spans}]}]}
        return verifier.verify(self.state, self.path, self.origin, json.dumps(data).encode())

    def test_exact_sdk_report_matches_two_service_records(self):
        self.assertEqual(self.verify(), {'Zhiguang': True, 'PMM': True})
        self.spans[1]['traceId'] = 'f' * 32
        self.assertEqual(self.verify(), {'Zhiguang': True, 'PMM': False})

    def test_conflicting_optional_reader_identity_is_rejected(self):
        file = self.state / 'pmm-pilot.json'
        manifest = json.loads(file.read_text(encoding='utf-8'))
        manifest['email'] = 'different@example.invalid'
        file.write_text(json.dumps(manifest), encoding='utf-8')
        with self.assertRaises(ValueError):
            self.verify()

    def test_active_and_rotated_files_can_supply_separate_matches(self):
        self.path.write_text(json.dumps(self.report), encoding='utf-8')
        directory = self.state / 'audit'
        directory.mkdir()
        for name, span in zip(('tool-invocations.jsonl', 'tool-invocations-2026-12-29T00-00-10.000.jsonl'), self.spans):
            data = {'resourceSpans': [{'scopeSpans': [{'scope': {'name': 'contextforge-audit'}, 'spans': [span]}]}]}
            (directory / name).write_text(json.dumps(data) + '\n', encoding='utf-8')
        with patch.object(verifier.audit, 'load_audit_file', wraps=verifier.audit.load_audit_file) as load:
            self.assertEqual(verifier.verify(self.state, self.path, self.origin, audit_directory=directory),
                             {'Zhiguang': True, 'PMM': True})
            self.assertEqual(load.call_count, 2)
        (directory / 'tool-invocations-2026-12-29T00-00-10.000.jsonl').write_bytes(
            (directory / 'tool-invocations.jsonl').read_bytes())
        self.assertEqual(verifier.verify(self.state, self.path, self.origin, audit_directory=directory),
                         {'Zhiguang': False, 'PMM': False})

    def test_duplicate_report_or_manifest_fields_are_rejected(self):
        self.path.write_text('{"ok":false,' + json.dumps(self.report)[1:], encoding='utf-8')
        with self.assertRaises(ValueError):
            verifier.verify(self.state, self.path, self.origin, b'')
        manifest = self.state / 'pilot.json'
        text = manifest.read_text(encoding='utf-8')
        manifest.write_text('{"email":"other@example.invalid",' + text[1:], encoding='utf-8')
        with self.assertRaises(ValueError):
            self.verify()

    def test_duplicate_success_is_not_a_match(self):
        self.spans.append(self.spans[0])
        self.assertEqual(self.verify(), {'Zhiguang': False, 'PMM': True})

    def test_duplicate_trace_or_overlapping_windows_are_rejected(self):
        pmm = self.report['services']['PMM']
        original = dict(pmm)
        pmm['trace_id'] = self.report['services']['Zhiguang']['trace_id']
        with self.assertRaises(ValueError):
            self.verify()
        pmm.update(original, started_at=self.instant(2))
        with self.assertRaises(ValueError):
            self.verify()
