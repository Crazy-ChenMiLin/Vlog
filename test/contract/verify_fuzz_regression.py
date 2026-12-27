"""Run a candidate in isolated containers, then read fresh Surefire evidence.

This trusted script is never taken from the candidate tree. Dependency setup
uses only the trusted base; generated sources run offline with no host secrets.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

IMAGE = "maven:3.9.9-eclipse-temurin-21"
SELECTOR = re.compile(r"(com\.tongji\.[a-z0-9.]+\.[A-Z][A-Za-z0-9]*RegressionTest)#([a-z][A-Za-z0-9]*)\Z")
ASSERTIONS = {"java.lang.AssertionError", "org.opentest4j.AssertionFailedError"}


def assertion_outcome(report, selector, exit_code):
    match = SELECTOR.fullmatch(selector)
    if not match:
        raise ValueError("invalid test selector")
    name, method = match.groups()
    if not report.is_file() or report.is_symlink() or report.stat().st_size > 4 * 1024 * 1024:
        return "unverified"
    try:
        suite = ET.parse(report).getroot()
    except (ET.ParseError, ValueError):
        return "unverified"
    tests = suite.findall("testcase")
    if suite.tag != "testsuite" or len(tests) != 1 or suite.get("tests") != "1":
        return "unverified"
    case = tests[0]
    if case.get("classname") != name or case.get("name") != method or case.find("error") is not None or case.find("skipped") is not None:
        return "unverified"
    failures = case.findall("failure")
    if not failures:
        return "pass" if exit_code == 0 and suite.get("failures") == "0" else "unverified"
    if exit_code != 1 or len(failures) != 1 or suite.get("failures") != "1":
        return "unverified"
    failure = failures[0]
    if failure.get("type") not in ASSERTIONS or not re.search(
        rf"\bat {re.escape(name)}\.{re.escape(method)}\([^\r\n]+\.java:\d+\)", failure.text or ""
    ):
        return "unverified"
    return "assertion_failure"


def snapshot(destination, base_sha):
    # Verify independently of the Node planner; archive the pinned tree, not the working directory.
    import tarfile
    if not isinstance(base_sha, str) or not re.fullmatch(r"[0-9a-f]{40}", base_sha):
        raise ValueError("missing or invalid regression baseline")
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if head != base_sha:
        raise ValueError("regression baseline does not match verifier checkout")
    with tempfile.TemporaryFile() as stream:
        subprocess.run(["git", "archive", "--format=tar", base_sha, "zhiguang_be", "test"], stdout=stream, check=True)
        stream.seek(0)
        with tarfile.open(fileobj=stream) as archive:
            archive.extractall(destination, filter="data")


def maven(work, dependencies, flags=(), *, offline=False):
    parts = ["docker", "run", "--rm", "--cap-drop=ALL", "--security-opt=no-new-privileges",
             "--memory", "4g", "--cpus", "2", "--pids-limit", "256", "--user", f"{os.getuid()}:{os.getgid()}",
             "--tmpfs", "/tmp:rw,nosuid,nodev,size=512m", "-e", "HOME=/tmp", "-e", "MAVEN_CONFIG=/tmp",
             "-e", "JAVA_TOOL_OPTIONS=-Duser.home=/tmp",
             "-v", f"{work}:/workspace", "-v", f"{dependencies}:/dependencies:{'ro' if offline else 'rw'}",
             "-w", "/workspace/zhiguang_be"]
    if offline:
        # Each invocation sees just its own snapshot and the read-only dependency
        # mount; neither sibling snapshots nor the Actions workspace are mounted.
        parts += ["--network", "none", "--read-only"]
    command = [*parts, "--entrypoint", "mvn", IMAGE, "-B", "-ntp", "-Dmaven.repo.local=/dependencies",
               "-Dtest.excludedGroups=pipeline,integration", "-DfailIfNoTests=true",
               *(["-o"] if offline else []), *flags, "test"]
    # Candidate stdout can contain Actions workflow commands; do not forward it to the runner.
    return subprocess.run(command, timeout=600, check=False,
                          stdout=subprocess.DEVNULL if offline else None,
                          stderr=subprocess.DEVNULL if offline else None).returncode


def apply(work, edit, *, new):
    target = work / edit["path"]
    if (not target.is_relative_to(work) or not target.resolve().is_relative_to(work) or
            any(component.is_symlink() for component in (target, *target.parents) if component != work and component.is_relative_to(work))):
        raise ValueError("path escaped source snapshot")
    if new == target.exists():
        raise ValueError("expected a new test or an existing production file")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(edit["content"], encoding="utf-8", newline="\n")


def verify(plan, *, checkout_snapshot=snapshot):
    selector = plan["selector"]
    match = SELECTOR.fullmatch(selector)
    if not match:
        raise ValueError("invalid test selector")
    report = Path("zhiguang_be/target/surefire-reports") / f"TEST-{match[1]}.xml"
    flags = [f"-Dtest={selector}", "-Dsurefire.failIfNoSpecifiedTests=true", "-DfailIfNoTests=true"]
    with tempfile.TemporaryDirectory(prefix="contract-regression-", dir=os.environ.get("RUNNER_TEMP")) as temporary:
        root = Path(temporary).resolve()
        dependencies = root / "maven"
        dependencies.mkdir()
        baseline, red, green, suite = (root / name for name in ("baseline", "red", "green", "suite"))
        baseline.mkdir()
        checkout_snapshot(baseline, plan["base"])
        for copy in (red, green, suite):
            shutil.copytree(baseline, copy)
        if maven(baseline, dependencies) != 0:
            raise ValueError("trusted baseline did not pass; no application diagnosis from this run")
        for work in (red, green, suite):
            apply(work, plan["test"], new=True)
        red_code = maven(red, dependencies, flags, offline=True)
        red_outcome = assertion_outcome(red / report, selector, red_code)
        if red_outcome != "assertion_failure":
            raise ValueError(f"test-only baseline: {red_outcome}; expected a real assertion failure")
        for work in (green, suite):
            for edit in plan["fixes"]:
                apply(work, edit, new=False)
        if assertion_outcome(green / report, selector, maven(green, dependencies, flags, offline=True)) != "pass":
            raise ValueError("same test did not pass with the fix")
        if maven(suite, dependencies, offline=True) != 0:
            raise ValueError("ordinary backend suite failed with the fix")
    print(f"Verified {selector}: RED assertion failure, GREEN pass, ordinary backend suite passed.")


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument("plan", type=Path)
    args = cli.parse_args()
    verify(json.loads(args.plan.read_text(encoding="utf-8")))


if __name__ == "__main__":
    main()
