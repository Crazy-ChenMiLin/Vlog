import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('audit_timing', Path(__file__).with_name('summarize-audit-timing.py'))
timing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(timing)


def spans(*items):
    return json.dumps({'resourceSpans': [{'scopeSpans': [{'spans': items}]}]}).encode()


def span(tool, start=5, duration=10**9, code=1):
    return {'name': 'tool.invoke', 'status': {'code': code}, 'startTimeUnixNano': str(start),
            'endTimeUnixNano': str(start + duration), 'attributes': [
                {'key': 'tool.name', 'value': {'stringValue': tool}},
                {'key': 'user.email', 'value': {'stringValue': 'secret-fixture@example.invalid'}},
            ]}


class AuditTimingTests(unittest.TestCase):
    def test_counts_only_successful_expected_tools_in_window(self):
        zg, pmm = timing.TOOLS
        report = timing.summarize(spans(span(zg), span(zg, start=4), span(zg, code=True), span(pmm, code=2),
                                        span(pmm, duration=2*10**9, code='STATUS_CODE_OK'), span('other')), 5)
        self.assertEqual(report, {'Zhiguang': {'count': 1, 'min_s': 1, 'median_s': 1, 'max_s': 1},
                                  'PMM': {'count': 1, 'min_s': 2, 'median_s': 2, 'max_s': 2}})

    def test_outcomes_separate_errors_from_success_and_unset(self):
        zg, pmm = timing.TOOLS
        data = spans(span(zg), span(zg, start=4, code=2), span(zg, code='STATUS_CODE_ERROR', duration=3*10**9),
                     span(zg, code=True), span(pmm, code=0), span(pmm, code=2, duration=2*10**9))
        report = timing.summarize(data, 5, include_outcomes=True)
        self.assertEqual(report['Zhiguang']['ok']['count'], 1)
        self.assertEqual(report['Zhiguang']['error'], {'count': 1, 'min_s': 3, 'median_s': 3, 'max_s': 3})
        self.assertEqual(report['Zhiguang']['unset']['count'], 1)
        self.assertEqual(report['PMM']['ok'], {'count': 0})
        self.assertEqual(report['PMM']['error']['median_s'], 2)
        self.assertEqual(report['PMM']['unset']['count'], 1)
        self.assertNotIn('@', json.dumps(report))

    def test_invalid_duration_and_oversize_fail_closed(self):
        with self.assertRaises(ValueError):
            timing.summarize(spans(span(next(iter(timing.TOOLS)), duration=-1)))
        with self.assertRaises(ValueError):
            timing.summarize(b' ' * (timing.MAX_BYTES + 1))
