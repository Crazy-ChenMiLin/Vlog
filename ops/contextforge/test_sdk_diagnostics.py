"""Test the SDK-independent reporting helpers without requiring the gateway image."""
import ast
import asyncio
from pathlib import Path
import re
from types import SimpleNamespace
import unittest


def reporting_helpers():
    tree = ast.parse(Path(__file__).with_name('sdk-canary.py').read_text(encoding='utf-8'))
    names = {'CanaryError', 'classify_tool_failure', 'failure_label', 'is_visibility_denial', 'approved_call'}
    module = ast.Module(body=[node for node in tree.body if getattr(node, 'name', None) in names], type_ignores=[])
    scope = {'re': re, 'asyncio': asyncio}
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

    def test_only_exact_visibility_denial_counts(self):
        check = self.helpers['is_visibility_denial']
        for error, text, expected in (
                (True, 'Unknown tool: excluded', True), (False, 'Unknown tool: excluded', False),
                (True, 'Unknown tool: different', False), (True, 'Upstream timed out', False),
                (True, 'Unauthorized', False), (True, '', False)):
            with self.subTest(error=error, text=text):
                result = SimpleNamespace(is_error=error, content=[SimpleNamespace(type='text', text=text)])
                self.assertEqual(check(result, 'excluded'), expected)
        self.assertFalse(check(SimpleNamespace(is_error=True, content=[]), 'excluded'))

    def test_call_budget_distinguishes_own_deadline_from_transport_timeout(self):
        async def slow(*args):
            await asyncio.sleep(3)

        async def transport_timeout(*args):
            raise TimeoutError('synthetic transport timeout')

        async def quick(*args):
            return 'fixture success'

        call = self.helpers['approved_call']
        self.assertEqual(asyncio.run(call(SimpleNamespace(call_tool=quick), 'fixture', {}, 1)), 'fixture success')
        with self.assertRaisesRegex(self.helpers['CanaryError'], 'client wall-clock budget'):
            asyncio.run(call(SimpleNamespace(call_tool=slow), 'fixture', {}, 0.01))
        with self.assertRaises(TimeoutError):
            asyncio.run(call(SimpleNamespace(call_tool=transport_timeout), 'fixture', {}, 1))

    def test_nested_errors_do_not_expose_exception_messages(self):
        group = ExceptionGroup('secret envelope', [ValueError('private URL'), ExceptionGroup('inner', [
            TimeoutError('secret payload'), self.helpers['CanaryError']('Known safe failure'),
        ])])
        self.assertEqual(self.helpers['failure_label'](group), 'Known safe failure,TimeoutError,ValueError')
