import json
import tempfile
import unittest
from pathlib import Path
from urllib.parse import urlencode

from fuzz_followup import ROUTES, candidates, confirm, safe_spec
from verify_fuzz_regression import assertion_outcome, snapshot

BASE = "http://127.0.0.1:18080"
PATH = "/api/v1/search"
SPEC = {"paths": {PATH: {"get": {"parameters": [
    {"name": "q", "in": "query", "schema": {"type": "string"}},
    {"name": "size", "in": "query", "schema": {"type": "integer"}},
]}}}}


def entry(q="sample", size="-1", status=500, method="GET", base=BASE, headers=(), extra=()):
    url = base + PATH + "?" + urlencode([("q", q), ("size", size), *extra])
    return {"request": {"method": method, "url": url, "headers": [{"name": h} for h in headers]},
            "response": {"status": status}}


def har(*entries):
    return {"log": {"entries": list(entries)}}


class ReplayTest(unittest.TestCase):
    def test_configured_paths_are_present_in_the_real_contract(self):
        root = Path(__file__).resolve().parents[2]
        published = json.loads((root / 'zhiguang_be/docs/API interface/openapi.json').read_text(encoding='utf-8-sig'))
        script = (root / 'test/contract/fuzz.sh').read_text(encoding='utf-8')
        path_filter = next(line.split("'", 2)[1] for line in script.splitlines() if line.startswith('DEFAULT_PATHS='))
        actual = safe_spec(published, path_filter)
        self.assertEqual(set(actual['paths']), set(ROUTES))
        self.assertTrue(all(item['get']['security'] == [] for item in actual['paths'].values()))

    def test_physically_removes_write_methods_and_nonallowlisted_paths(self):
        spec = {"paths": {PATH: {"get": {"security": [{"bearerAuth": []}]}, "post": {}, "put": {}, "$ref": "ignored"},
                          "/api/v1/unlisted": {"get": {}}}, "webhooks": {"write": {"post": {}}},
                "security": [{"bearerAuth": []}]}
        self.assertEqual(safe_spec(spec, ".*"), {"paths": {PATH: {"get": {"security": []}}}})
        with self.assertRaises(ValueError):
            safe_spec({"paths": {PATH: {"get": {}}}}, "unlisted")
        with self.assertRaisesRegex(ValueError, "nonlocal schema reference"):
            safe_spec({"paths": {PATH: {"get": {"parameters": [{"$ref": "https://example.invalid/schema"}]}}}}, ".*")
        local = {"paths": {PATH: {"get": {"responses": {"200": {"$ref": "#/components/responses/Valid"}}}}}}
        self.assertIn(PATH, safe_spec(local, ".*")["paths"])

    def test_confirmation_bounds_real_http_requests(self):
        from unittest.mock import patch
        calls = []

        def app(_base, path, pairs=()):
            calls.append(path)
            if path == "/v3/api-docs":
                return 200, {"openapi": "3.1.0"}
            return (200, {}) if dict(pairs)["size"] == "1" else (500, {"code": "INTERNAL_ERROR"})

        with patch("fuzz_followup.MAX_HTTP_REQUESTS", 3):
            self.assertEqual(confirm(har(entry(), entry(size="1", status=200)), BASE, SPEC, app, lambda _: None), [])
        self.assertEqual(len(calls), 3)

    def test_replays_exact_synthetic_query_and_healthy_control_twice(self):
        calls = []

        def app(_base, path, pairs=()):
            calls.append((path, pairs))
            if path == "/v3/api-docs":
                return 200, {"openapi": "3.1.0"}
            if dict(pairs)["size"] == "1":
                return 200, {}
            return 500, {"code": "INTERNAL_ERROR", "message": "not forwarded"}

        [a] = confirm(har(entry(), entry(size="1", status=200)), BASE, SPEC, app, lambda _: None)
        self.assertEqual(a["query"], [("q", "sample"), ("size", "-1")])
        self.assertEqual(a["confirmations"], 2)
        self.assertEqual(a["module"], "search")
        self.assertNotIn("message", a)
        self.assertEqual(calls.count((PATH, tuple(a["query"]))), 2)
        self.assertEqual(calls.count((PATH, (("q", "sample"), ("size", "1")))), 2)
        [b] = confirm(har(entry(q="another"), entry(size="1", status=200)), BASE, SPEC, app, lambda _: None)
        self.assertEqual(a["key"], b["key"])

    def test_does_not_replay_infra_unsafe_or_unconfirmed_records(self):
        skip = [entry(status=s) for s in (0, 401, 429, 502, 503, 504)] + [
            entry(headers=("Authorization",)), entry(headers=("cookie",)), entry(method="POST"),
            entry(base="http://other.test"), entry(q="person@example.test"), entry(q="<tag>"),
            entry(extra=(("token", "secret"),)), entry(extra=(("size", "2"),)),
        ]
        self.assertEqual(candidates(har(entry(size="1", status=200), *skip), BASE, SPEC), [])
        self.assertEqual(candidates(har(entry()), BASE, SPEC), [])
        self.assertEqual(candidates(har(entry(), entry(status=200)), BASE, SPEC), [])

    def test_down_flaky_gateway_and_global_route_failure_are_not_findings(self):
        for first, second, control, health in [
            ((500, {"code": "INTERNAL_ERROR"}), (500, {"code": "INTERNAL_ERROR"}), 200, 503),
            ((502, None), (502, None), 200, 200),
            ((500, {"code": "INTERNAL_ERROR"}), (200, {}), 200, 200),
            ((500, None), (500, None), 200, 200),
            ((500, {"code": "INTERNAL_ERROR"}), (500, {"code": "INTERNAL_ERROR"}), 500, 200),
            ((0, None), (0, None), 200, 200),
        ]:
            stream = iter([first, second])

            def app(_base, path, pairs=()):
                if path == "/v3/api-docs":
                    return health, {"openapi": "3.1.0"}
                return (control, {}) if dict(pairs)["size"] == "1" else next(stream)

            self.assertEqual(confirm(har(entry(), entry(size="1", status=200)), BASE, SPEC, app, lambda _: None), [])


class ReportTest(unittest.TestCase):
    def test_snapshot_refuses_a_different_checkout_before_archiving(self):
        from unittest.mock import patch
        with patch("verify_fuzz_regression.subprocess.check_output", return_value="1" * 40 + "\n"), \
             patch("verify_fuzz_regression.subprocess.run") as archive:
            with self.assertRaisesRegex(ValueError, "does not match"):
                snapshot(Path("not-written"), "2" * 40)
            archive.assert_not_called()

    selector = "com.tongji.search.SearchRegressionTest#allowsEmptyResults"
    cls, method = selector.split("#")

    def report(self, element, *, failures=0, exit_code=0, method=None):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "report.xml"
            path.write_text(f'<testsuite tests="1" failures="{failures}"><testcase classname="{self.cls}" '
                            f'name="{method or self.method}">{element}</testcase></testsuite>', encoding="utf-8")
            return assertion_outcome(path, self.selector, exit_code)

    def test_accepts_only_the_expected_assertion_failure_and_success(self):
        assertion = (f'<failure type="java.lang.AssertionError">expected 200 but got 500\n'
                     f' at {self.cls}.{self.method}(SearchRegressionTest.java:25)</failure>')
        self.assertEqual(self.report(assertion, failures=1, exit_code=1), "assertion_failure")
        self.assertEqual(self.report(""), "pass")
        self.assertEqual(self.report("", exit_code=1), "unverified")
        self.assertEqual(self.report(assertion, failures=1), "unverified")
        self.assertEqual(self.report(assertion, failures=1, exit_code=1, method="someOtherTest"), "unverified")
        self.assertEqual(self.report('<failure type="java.lang.AssertionError">setup broke</failure>', failures=1, exit_code=1), "unverified")
        self.assertEqual(self.report('<error type="java.lang.IllegalStateException"/>', exit_code=1), "unverified")
        self.assertEqual(self.report('<skipped/>'), "unverified")


if __name__ == "__main__":
    unittest.main()
