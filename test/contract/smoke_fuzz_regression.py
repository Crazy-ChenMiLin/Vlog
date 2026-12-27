"""Smoke-test the real offline Docker validator with a synthetic Java app.

No live HTTP target, credentials, AI, GitHub mutations or project code changes.
"""
from pathlib import Path

from verify_fuzz_regression import verify

PRODUCTION = "zhiguang_be/src/main/java/com/tongji/search/Calculator.java"
TEST = "zhiguang_be/src/test/java/com/tongji/search/CalculatorRegressionTest.java"
BASE = "package com.tongji.search; public class Calculator { public int result() { return 1; } }\n"
FIXED = BASE.replace("return 1;", "return 2;")
TEST_SOURCE = """package com.tongji.search;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;
class CalculatorRegressionTest {
    @Test void returnsExpectedCount() {
        assertEquals(2, new Calculator().result());
    }
}
"""
POM = """<project>
  <modelVersion>4.0.0</modelVersion>
  <groupId>com.tongji.fixture</groupId><artifactId>verify-fuzz-regression</artifactId><version>1</version>
  <properties><maven.compiler.source>21</maven.compiler.source><maven.compiler.target>21</maven.compiler.target></properties>
  <dependencies><dependency><groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId><version>5.10.2</version><scope>test</scope></dependency></dependencies>
  <build><plugins><plugin><groupId>org.apache.maven.plugins</groupId><artifactId>maven-surefire-plugin</artifactId><version>3.1.2</version></plugin></plugins></build>
</project>
"""


def add(directory: Path, name, source):
    file = directory / name
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(source, encoding="utf-8")


def fixture(directory, _base_sha):
    add(directory, "zhiguang_be/pom.xml", POM)
    add(directory, PRODUCTION, BASE)
    add(directory, "zhiguang_be/src/test/java/com/tongji/search/SanityTest.java", """package com.tongji.search;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertTrue;
class SanityTest { @Test void stillReturnsAValue() { assertTrue(new Calculator().result() > 0); } }
""")


if __name__ == "__main__":
    verify({"base": "0" * 40, "selector": "com.tongji.search.CalculatorRegressionTest#returnsExpectedCount",
            "test": {"path": TEST, "content": TEST_SOURCE},
            "fixes": [{"path": PRODUCTION, "content": FIXED}]}, checkout_snapshot=fixture)
