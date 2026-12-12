"""Consumer-specific assertions shared by the isolated host and its Docker image."""

import os
import subprocess
import sys


def check_cases(execute):
    for variables, status, stdout, stderr in [
        ({}, 0, "Preview | rows=5 | header=True", ""),
        ({"REPORT_PAGE__ROWS": "17"}, 0, "Preview | rows=17 | header=True", ""),
        ({"REPORT_PAGE__ROWS": "invalid-private-input"}, 2, "", "invalid_settings (page)"),
    ]:
        result = execute(variables)
        actual = result.returncode, result.stdout.strip(), result.stderr.strip()
        if actual != (status, stdout, stderr):
            raise RuntimeError(f"Unexpected consumer result: {actual}")
    print("Configuration consumer: profile, override and validation passed")


def run_local(variables):
    return subprocess.run(
        [sys.executable, "main.py"],
        env=dict(os.environ) | variables,
        capture_output=True,
        text=True,
    )


if __name__ == "__main__":
    check_cases(run_local)
