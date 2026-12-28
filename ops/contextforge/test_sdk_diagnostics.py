"""Test the SDK-independent reporting helpers without requiring the gateway image."""
import ast
from pathlib import Path
import re
from types import SimpleNamespace
import unittest


def reporting_helpers():
    tree = ast.parse(Path(__file__).with_name('sdk-canary.py').read_text(encoding='utf-8'))
    names = {'CanaryError', 'classify_tool_failure', 'failure_label'}
    module = ast.Module(body=[node for node in tree.body if getattr(node, 'name', None) in names], type_ignores=[])
    scope = {'re': re}
    exec(compile(module, 'sdk-canary reporting helpers', 'exec'), scope)
    return scope


@unittest.skipUnless('BaseExceptionGroup' in vars(__import__('builtins')), 'pinned SDK uses Python 3.11+')
class SdkDiagnosticsTests(unittest.TestCase):
    def setUp(self):
        self.helpers = reporting_helpers()

    def test_classification_returns_only_fixed_labels(self):
        for message, expected in [('Unknown tool: fixture', 'tool_lookup'), ('deadline exceeded', 'timeout'),
                                  ('HTTP 403 token fixture', 'authorization'), ('unrecognized text', 'tool_error')]:
            result = SimpleNamespace(content=[SimpleNamespace(text=message)], structured_content=None)
            self.assertEqual(self.helpers['classify_tool_failure'](result), expected)
        self.assertEqual(self.helpers['classify_tool_failure'](SimpleNamespace(content=[])), 'empty_result')

    def test_nested_errors_do_not_expose_exception_messages(self):
        group = ExceptionGroup('secret envelope', [ValueError('private URL'), ExceptionGroup('inner', [
            TimeoutError('secret payload'), self.helpers['CanaryError']('Known safe failure'),
        ])])
        self.assertEqual(self.helpers['failure_label'](group), 'Known safe failure,TimeoutError,ValueError')
