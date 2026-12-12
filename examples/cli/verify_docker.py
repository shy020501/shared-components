"""Build and test a disposable CLI image using only locked wheels and consumer files."""

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from uuid import uuid4

HERE = Path(__file__).resolve().parent


def prepare(context: Path) -> None:
    for name in (
        "Dockerfile",
        "compose.yaml",
        "main.py",
        "verify.py",
        "verify_stream.py",
        "components.lock",
        "runtime.lock",
    ):
        shutil.copyfile(HERE / name, context / name)
    wheels = context / "wheels"
    for name in (HERE / "components.txt").read_text(encoding="utf-8").split():
        source = HERE.parents[1] / "components" / "core" / name
        subprocess.run(
            [sys.executable, "-m", "build", "--wheel", "--no-isolation", "-o", wheels, source],
            check=True,
        )
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "download",
            "--only-binary=:all:",
            "--require-hashes",
            "-r",
            "runtime.lock",
            "-d",
            wheels,
        ],
        cwd=context,
        check=True,
    )


def verify(context: Path) -> None:
    project = f"sc14-cli-{uuid4().hex}"
    compose = ["docker", "compose", "-f", "compose.yaml", "-p", project]
    try:
        subprocess.run([*compose, "build", "--no-cache"], cwd=context, check=True)
        subprocess.run([*compose, "up", "--exit-code-from", "cli"], cwd=context, check=True)
        container = subprocess.check_output(
            [*compose, "ps", "-aq", "cli"], cwd=context, text=True
        ).strip()
        info = json.loads(subprocess.check_output(["docker", "inspect", container]))[0]
        if (
            info["Mounts"]
            or info["Config"]["User"] != "10001:10001"
            or info["HostConfig"]["NetworkMode"] != "none"
            or not info["HostConfig"]["ReadonlyRootfs"]
            or info["State"]["Status"] != "exited"
            or info["State"]["ExitCode"] != 0
        ):
            raise RuntimeError("CLI container failed isolation or execution checks")
        print("CLI image passed: UID/GID 10001, no mounts, network none, read-only root")
    finally:
        subprocess.run([*compose, "down", "--rmi", "all", "--volumes"], cwd=context, check=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="sc14-cli-") as directory:
        context = Path(directory)
        prepare(context)
        verify(context)
