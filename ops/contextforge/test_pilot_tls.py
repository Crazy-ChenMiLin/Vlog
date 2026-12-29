"""Test certificate warning boundaries with no network or credentials."""
from datetime import datetime, timedelta, timezone
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('pilot_tls', Path(__file__).with_name('check-pilot-tls.py'))
tls = importlib.util.module_from_spec(spec)
spec.loader.exec_module(tls)


class PilotTlsTests(unittest.TestCase):
    def test_leaf_window_boundaries(self):
        date = 'Jan 27 16:48:39 2027 GMT'
        end = datetime(2027, 1, 27, 16, 48, 39, tzinfo=timezone.utc)
        for lead, expected in ((timedelta(0), 'EXPIRED'), (timedelta(days=14), 'ROTATE'),
                               (timedelta(days=14, seconds=1), 'OK')):
            with self.subTest(expected=expected):
                status, expiry, days = tls.leaf_window(date, end - lead, 14)
                self.assertEqual((status, expiry, days), (expected, end, lead.total_seconds() / 86400))

    def test_malformed_leaf_expiry_is_rejected(self):
        with self.assertRaises(ValueError):
            tls.leaf_window('not a certificate time', datetime.now(timezone.utc), 14)
