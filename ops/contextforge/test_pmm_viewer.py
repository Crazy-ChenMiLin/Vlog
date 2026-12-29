"""Exercise the Viewer identity check independently of the gateway SDK."""
import ast
import json
from pathlib import Path
from types import SimpleNamespace
import unittest


class ViewerPolicyTests(unittest.TestCase):
    def setUp(self):
        tree = ast.parse(Path(__file__).with_name('upstream-network-probe.py').read_text(encoding='utf-8'))
        node = next(node for node in tree.body if getattr(node, 'name', None) == 'viewer_identity')
        namespace = {'json': json}
        exec(compile(ast.Module(body=[node], type_ignores=[]), 'viewer_identity fixture', 'exec'), namespace)
        self.check = namespace['viewer_identity']
        self.viewer = {'role': 'Viewer', 'write_tools_enabled': False, 'can_write_silences': False, 'can_write_annotations': False}

    def response(self, text, *, error=False):
        return SimpleNamespace(is_error=error, content=[SimpleNamespace(type='text', text=text)])

    def test_rejects_admin_and_each_missing_or_enabled_write_control(self):
        self.assertTrue(self.check(self.response(json.dumps(self.viewer))))
        self.assertFalse(self.check(self.response(json.dumps({**self.viewer, 'role': 'Admin'}))))
        for key in self.viewer.keys() - {'role'}:
            for value in (True, 'false', None, 0):
                self.assertFalse(self.check(self.response(json.dumps({**self.viewer, key: value}))))
            self.assertFalse(self.check(self.response(json.dumps({k: v for k, v in self.viewer.items() if k != key}))))

    def test_rejects_duplicate_fields_errors_and_oversize(self):
        valid = json.dumps(self.viewer)
        for text in ('{"role":"Admin",' + valid[1:], valid + ' ' * 8192, 'not JSON', '[]'):
            self.assertFalse(self.check(self.response(text)))
        self.assertFalse(self.check(self.response(valid, error=True)))
