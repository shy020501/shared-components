"""Exercise the standalone shell harness with local stubs, never the Docker daemon."""

import os
import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize(
    ("build", "down", "remove", "expected"),
    [(11, 12, 13, 11), (0, 12, 0, 1), (0, 0, 13, 1), (0, 0, 0, 0)],
)
def test_cleanup_after_each_failure(tmp_path, build, down, remove, expected):
    scripts = Path(__file__).parent
    work = tmp_path / "work"
    work.mkdir()
    # The harness runs from a component root, even in an isolated test install.
    python = tmp_path / "python"
    python.write_text('#!/bin/sh\nif [ "$1" = "-m" ]; then exit 0; fi\nexec "$INTERPRETER" "$@"\n')
    docker = tmp_path / "docker"
    docker.write_text(
        """#!/bin/sh
echo "$@" >> "$LOG"
case "$*" in
  *" build") exit "$BUILD" ;;
  *" interrupt") exit 73 ;;
  *" down "*) exit "$DOWN" ;;
  "image ls "*) echo "test-image" ;;
  "image rm "*) exit "$REMOVE" ;;
esac
"""
    )
    for script in (python, docker):
        script.chmod(0o700)
    log = tmp_path / "log"
    result = subprocess.run(
        ["sh", scripts / "verify_docker.sh"],
        cwd=scripts.parent,
        env={
            "PATH": f"{tmp_path}{os.pathsep}{os.defpath}",
            "INTERPRETER": sys.executable,
            "LOG": str(log),
            "TMPDIR": str(work),
            "BUILD": str(build),
            "DOWN": str(down),
            "REMOVE": str(remove),
        },
        capture_output=True,
        text=True,
        timeout=15,
    )
    assert result.returncode == expected, result.stderr
    assert ("probe failed" in result.stderr) == bool(build)
    assert ("cleanup failed" in result.stderr) == bool(down or remove)
    assert " down " in log.read_text() and "image rm " in log.read_text()
    assert not list(work.iterdir())
