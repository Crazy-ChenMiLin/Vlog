import importlib.util
import io
from contextlib import redirect_stdout
from datetime import datetime, timezone
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('expiry', Path(__file__).with_name('check-expiry.py'))
expiry = importlib.util.module_from_spec(spec)
spec.loader.exec_module(expiry)


class ExpirationTests(unittest.TestCase):
    now = datetime(2027, 1, 1, tzinfo=timezone.utc)

    def test_warning_boundary_is_inclusive_and_timezones_are_normalized(self):
        report = {'reader': '2027-01-04T08:00:00+08:00', 'pmm_viewer': '2027-01-04T00:00:01Z'}
        with redirect_stdout(io.StringIO()) as output:
            self.assertFalse(expiry.check(report, self.now, 3))
        self.assertIn('reader: ROTATE', output.getvalue())
        self.assertIn('pmm_viewer: OK', output.getvalue())

    def test_invalid_report_never_prints_partial_results(self):
        report = {'pmm_viewer': '2027-01-10T00:00:00Z', 'reader': '2027-01-10T00:00:00'}
        with redirect_stdout(io.StringIO()) as output, self.assertRaises(ValueError):
            expiry.check(report, self.now, 3)
        self.assertEqual(output.getvalue(), '')

    def test_duplicate_or_oversize_metadata_is_rejected(self):
        with self.assertRaises(ValueError):
            expiry.load_metadata(io.BytesIO(b'{"reader":"a","reader":"b","pmm_viewer":"c"}'))
        with self.assertRaises(ValueError):
            expiry.load_metadata(io.BytesIO(b' ' * (expiry.MAX_METADATA_BYTES + 1)))
