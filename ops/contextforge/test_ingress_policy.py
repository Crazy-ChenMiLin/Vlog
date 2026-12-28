import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('ingress_policy', Path(__file__).with_name('check-ingress-policy.py'))
policy = importlib.util.module_from_spec(spec)
spec.loader.exec_module(policy)


class IngressPolicyTests(unittest.TestCase):
    source = '100.64.1.2'
    server = 'a' * 32

    def config(self):
        return (f'server {{\n  allow {self.source}; deny all;\n'
                f'  # location /admin {{ ignored example }}\n  location = /servers/{self.server}/mcp {{\n'
                '    proxy_pass http://gateway:4444$uri;\n  }\n  location / { return 404; }\n}')

    def test_accepts_inline_denial_and_ignores_comment_examples(self):
        self.assertEqual(policy.verify(self.config(), self.source, [self.server]), [])

    def test_rejects_extra_route_source_override_and_raw_forwarding(self):
        extra = self.config().replace('  location / {', '  location = /admin { return 200; }\n  location / {')
        self.assertIn('exact_route_allowlist', policy.verify(extra, self.source, [self.server]))
        altered = self.config().replace('deny all;', 'real_ip_header X-Forwarded-For;').replace('$uri', '$request_uri')
        self.assertEqual(policy.verify(altered, self.source, [self.server]),
                         ['unexpected_indirection_or_ip_override', 'source_allowlist', 'normalized_proxy_route'])
