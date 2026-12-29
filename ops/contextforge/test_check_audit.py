"""Exercise the audit checker with synthetic positive and negative cases."""
import errno
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('check_audit', Path(__file__).with_name('check-audit.py'))
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)


class CheckAuditTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)

    def write(self, spans, filename='tool-invocations.jsonl'):
        path = self.root / filename
        path.write_text(json.dumps({'resourceSpans': [{'scopeSpans': [{'spans': spans}]}]}) + '\n', encoding='utf-8')
        return path

    @staticmethod
    def span(tool='approved', actor='fixture@example.invalid', **extra):
        attributes = [{'key': 'tool.name', 'value': {'stringValue': tool}}]
        if actor is not None:
            attributes.append({'key': 'user.email', 'value': {'stringValue': actor}})
        return {'name': 'tool.invoke', 'startTimeUnixNano': '1', 'attributes': attributes, **extra}

    def test_trace_evidence_cannot_be_substituted_by_an_unrelated_success(self):
        trace = 'b' * 32
        self.write([self.span(traceId='a' * 32, status={'code': 1}), self.span(traceId=trace, status={'code': 2})])
        counts, _ = audit.read_counts(self.root, require_success=True, trace_expected=trace)
        self.assertEqual(counts, {})
        counts, _ = audit.read_counts(self.root, require_success=True, trace_expected='a' * 32)
        self.assertEqual(counts, {'approved': 1})

    def test_single_matching_record_rejects_ambiguous_evidence(self):
        expected = self.span(status={'code': 1})
        failed = self.span(status={'code': 2})
        cli = [sys.executable, str(Path(audit.__file__)), '--audit-stdin', '--expect-tool', 'approved',
               '--expect-single', '--require-success']
        for spans, code, ambiguous in (([expected, failed], 0, 0), ([expected, expected], 1, 1), ([failed], 1, 0)):
            data = self.write(spans).read_bytes()
            outcome = subprocess.run(cli, input=data, capture_output=True, timeout=5)
            self.assertEqual(outcome.returncode, code)
            self.assertIn(f'ambiguous_expected_tools={ambiguous}'.encode(), outcome.stdout)

    def test_actor_input_accepts_one_bounded_line_only(self):
        self.assertEqual(audit.read_expected_actor(io.BytesIO(b'fixture@example.invalid\r\n')), 'fixture@example.invalid')
        for raw in (b'', b'fixture\n\n', b'fixture\x00', b'anonymous', b'a' * 255, b'\xff'):
            with self.subTest(raw=raw[:16]), self.assertRaises(ValueError):
                audit.read_expected_actor(io.BytesIO(raw))

    def test_route_must_match_on_the_same_successful_span(self):
        server = 'a' * 32
        wrong = self.span(status={'code': 1})
        right_failed = self.span(status={'code': 2})
        right_failed['attributes'].append({'key': 'server_id', 'value': {'stringValue': server}})
        self.write([wrong, right_failed])
        counts, _ = audit.read_counts(self.root, require_success=True, routes={'approved': server})
        self.assertEqual(counts, {})
        right_failed['status']['code'] = 1
        self.write([wrong, right_failed])
        counts, _ = audit.read_counts(self.root, require_success=True, routes={'approved': server})
        self.assertEqual(counts, {'approved': 1})

    @unittest.skipUnless(hasattr(os, 'getxattr'), 'Linux xattr API')
    def test_extended_acl_check_distinguishes_absent_from_unavailable(self):
        with patch.object(os, 'getxattr', side_effect=OSError(errno.ENODATA, 'fixture absent')):
            audit.reject_extended_acl(self.root, ('system.posix_acl_access', 'system.posix_acl_default'))
        with patch.object(os, 'getxattr', return_value=b'fixture ACL'):
            with self.assertRaises(ValueError):
                audit.reject_extended_acl(self.root, ('system.posix_acl_default',))
        with patch.object(os, 'getxattr', side_effect=OSError(errno.ENOTSUP, 'fixture unavailable')):
            with self.assertRaises(OSError):
                audit.reject_extended_acl(self.root, ('system.posix_acl_access',))

    @unittest.skipUnless(os.name == 'posix', 'POSIX permission bits')
    def test_owner_only_rejects_broad_modes_and_hard_links(self):
        file = self.write([self.span()])
        self.root.chmod(0o700)
        file.chmod(0o600)
        self.assertEqual(audit.read_counts(self.root, owner_only=True)[0], {'approved': 1})
        file.chmod(0o640)
        with self.assertRaises(ValueError):
            audit.read_counts(self.root, owner_only=True)
        file.chmod(0o600)
        os.link(file, self.root / 'alias')
        with self.assertRaises(ValueError):
            audit.read_counts(self.root, owner_only=True)

    @unittest.skipUnless(os.name == 'posix', 'POSIX no-follow file open')
    def test_open_revalidates_a_file_replaced_after_listing(self):
        entry = self.write([self.span()])
        self.root.chmod(0o700)
        entry.chmod(0o600)
        [(path, owner)] = audit.audit_files(self.root, owner_only=True)
        path.chmod(0o644)
        with self.assertRaises(ValueError):
            audit.read_protected_file(path, owner, True, False)
        other = self.write([self.span()], 'disposable-other')
        path.unlink()
        path.symlink_to(other)
        with self.assertRaises(OSError):
            audit.read_protected_file(path, owner, True, False)
        path.unlink()
        os.mkfifo(path, 0o600)
        with self.assertRaises(ValueError):
            audit.read_protected_file(path, owner, True, False)

    def test_stdin_is_equivalent_to_one_bounded_file(self):
        file = self.write([self.span(status={'code': 1})])
        data = io.BytesIO(file.read_bytes())
        self.assertEqual(audit.read_counts(None, require_success=True, stdin=data),
                         audit.read_counts(self.root, require_success=True))
        with self.assertRaises(ValueError):
            audit.read_counts(None, stdin=io.BytesIO(b' ' * (audit.MAX_SIZE + 1)))

    def test_counts_across_active_and_rotated_files(self):
        self.write([self.span()])
        self.write([self.span('older')], 'tool-invocations-2026-12-20T01-02-03.123.jsonl')
        counts, metrics = audit.read_counts(self.root)
        self.assertEqual(counts, {'approved': 1, 'older': 1})
        self.assertEqual(metrics, (2, 2, 0, 0, 0))

    def test_reports_missing_identity_and_restricted_events(self):
        self.write([self.span(actor=None), self.span(events=[{'name': 'fixture-event'}])])
        _, metrics = audit.read_counts(self.root)
        self.assertEqual(metrics, (1, 1, 1, 1, 0))

    def test_reports_restricted_attribute_and_non_tool_span(self):
        candidate = self.span(name='request')
        candidate['attributes'].append({'key': 'authorization', 'value': {'stringValue': 'fixture'}})
        self.write([candidate])
        _, metrics = audit.read_counts(self.root)
        self.assertEqual(metrics, (1, 0, 0, 1, 1))

    def test_strict_metadata_rejects_extra_resource_fields_and_links(self):
        scope = {'scope': {'name': 'contextforge-audit'}, 'spans': []}
        resource = {'resource': {'attributes': [{'key': 'service.name'}]}, 'scopeSpans': [scope]}
        span = self.span()
        self.assertTrue(audit.strict_fields(resource, scope, span))
        self.assertFalse(audit.strict_fields(resource, scope, {**span, 'links': [{'traceId': 'fixture'}]}))
        self.assertFalse(audit.strict_fields(resource, scope, {**span, 'status': {'message': 'fixture'}}))
        resource['resource']['attributes'].append({'key': 'unclassified.extra'})
        self.assertFalse(audit.strict_fields(resource, scope, span))

    def test_closed_open_acceptance_window_excludes_later_calls(self):
        start = '2026-12-20T01:02:03Z'
        end = '2026-12-20T01:02:04Z'
        self.write([self.span('hit', startTimeUnixNano=str(audit.after_ns(start))),
                    self.span('before', startTimeUnixNano=str(audit.after_ns(start) - 1)),
                    self.span('after', startTimeUnixNano=str(audit.after_ns(end)))])
        counts, _ = audit.read_counts(self.root, since=start, until=end)
        self.assertEqual(counts, {'hit': 1})
        with self.assertRaises(ValueError):
            audit.read_counts(self.root, since=end, until=start)

    def test_retention_check_counts_old_records_even_outside_acceptance_window(self):
        cutoff = '2026-12-20T01:02:03Z'
        recent = audit.after_ns(cutoff)
        self.write([self.span('old', startTimeUnixNano=str(recent - 1)),
                    self.span('fresh', startTimeUnixNano=str(recent))])
        expired = [0]
        counts, _ = audit.read_counts(self.root, since=cutoff, retention_since=recent, expired_count=expired)
        self.assertEqual(counts, {'fresh': 1})
        self.assertEqual(expired, [1])

    def test_freshness_window_does_not_accept_historical_record(self):
        cutoff = '2026-12-20T09:02:03.001234+08:00'
        ns = audit.after_ns(cutoff)
        self.assertEqual(ns, audit.after_ns('2026-12-20T01:02:03.001234Z'))
        self.write([self.span('stale', startTimeUnixNano=str(ns - 1)),
                    self.span('fresh', startTimeUnixNano=str(ns)),
                    self.span('bad-time', startTimeUnixNano='timestamp from upstream')])
        counts, metrics = audit.read_counts(self.root, cutoff)
        self.assertEqual(counts, {'fresh': 1})
        self.assertEqual(metrics, (1, 1, 0, 0, 1))

    def test_actor_filter_requires_expected_identity_without_ignoring_restricted_records(self):
        other = self.span('other-tool', actor='other@example.invalid', events=[{'name': 'fixture-event'}])
        self.write([self.span('approved'), other])
        counts, metrics = audit.read_counts(self.root, actor_expected='fixture@example.invalid')
        self.assertEqual(counts, {'approved': 1})
        self.assertEqual(metrics, (1, 1, 0, 1, 0))
        missing, _ = audit.read_counts(self.root, actor_expected='missing@example.invalid')
        self.assertEqual(missing, {})

    def test_explicit_success_only_matches_ok_spans(self):
        self.write([self.span('ok-number', status={'code': 1}),
                    self.span('ok-enum', status={'code': 'STATUS_CODE_OK'}),
                    self.span('failed', status={'code': 2}),
                    self.span('unset'), self.span('malformed', status={'code': True})])
        counts, stats = audit.read_counts(self.root, require_success=True)
        self.assertEqual(counts, {'ok-number': 1, 'ok-enum': 1})
        self.assertEqual(stats, (1, 5, 0, 0, 0))
        unfiltered, _ = audit.read_counts(self.root)
        self.assertEqual(unfiltered['failed'], 1)

    def test_cutoff_must_include_offset(self):
        self.write([self.span()])
        with self.assertRaises(ValueError):
            audit.read_counts(self.root, '2026-12-20T01:02:03')

    def test_rejects_more_than_expected_backup_count(self):
        for i in range(10):
            self.write([self.span()], f'tool-invocations-2026-12-20T01-02-{i:02d}.123.jsonl')
        with self.assertRaises(ValueError):
            audit.read_counts(self.root)

    def test_rejects_oversized_or_malformed_file(self):
        p = self.root / 'tool-invocations.jsonl'
        with p.open('wb') as file:
            file.truncate(audit.MAX_SIZE + 1)
        with self.assertRaises(ValueError):
            audit.read_counts(self.root)
        p.write_text('{bad-json', encoding='utf-8')
        with self.assertRaises(ValueError):
            audit.read_counts(self.root)


if __name__ == '__main__':
    unittest.main()
