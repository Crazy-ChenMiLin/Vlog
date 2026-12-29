import unittest

from archive_catalog import REQUIRED_TABLES, matches_catalog


class ArchiveCatalogTests(unittest.TestCase):
    catalog = '\n'.join(f'{i}; 0 {i} TABLE DATA public {name} fixture' for i, name in enumerate(sorted(REQUIRED_TABLES), 1))

    def test_complete_data_catalog(self):
        self.assertTrue(matches_catalog(('; fixture header\n' + self.catalog).encode()))

    def test_schema_only_archive_does_not_pass(self):
        self.assertFalse(matches_catalog(self.catalog.replace('TABLE DATA', 'TABLE').encode()))

    def test_missing_data_in_public_schema_does_not_pass(self):
        self.assertFalse(matches_catalog(self.catalog.replace('public email_api_tokens', 'other email_api_tokens').encode()))
        self.assertFalse(matches_catalog(self.catalog.replace('TABLE DATA public tools', 'TABLE DATA public tools_extra').encode()))
