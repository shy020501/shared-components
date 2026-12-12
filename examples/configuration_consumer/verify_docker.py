"""Build a disposable consumer image from a wheel and an explicit, minimal context."""

import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from uuid import uuid4

from verify import check_cases

HERE = Path(__file__).resolve().parent
COMPONENT = HERE.parents[1] / "components/core/configuration"
OPTIONS = ["--network=none", "--read-only", "--cap-drop=ALL", "--security-opt=no-new-privileges"]

PROBE = """
import os, sys
from importlib.metadata import version
from pathlib import Path
import shared_configuration

assert os.getuid() == os.getgid() == 10001
assert {p.name for p in Path('/app').iterdir()} == {'main.py', 'report.toml'}
assert sys.prefix != sys.base_prefix
assert Path(shared_configuration.__file__).is_relative_to(Path(sys.prefix))
assert version('shared-components-configuration') == '0.1.0'
print('Python', sys.version.split()[0], 'uid', os.getuid(), shared_configuration.__file__)
"""


def verify(image):
    container = subprocess.check_output(
        [
            "docker",
            "create",
            *OPTIONS,
            "--entrypoint=/opt/venv/bin/python",
            image,
            "-I",
            "-B",
            "-c",
            PROBE,
        ],
        text=True,
    ).strip()
    try:
        info = json.loads(subprocess.check_output(["docker", "inspect", container]))[0]
        if (
            info["Mounts"]
            or info["HostConfig"]["NetworkMode"] != "none"
            or not info["HostConfig"]["ReadonlyRootfs"]
        ):
            raise RuntimeError("Expected no mounts, no network and a read-only root")
        subprocess.run(["docker", "start", "-a", container], check=True)
        exit_code = subprocess.check_output(["docker", "wait", container], text=True).strip()
        if exit_code != "0":
            raise RuntimeError(f"Consumer environment check failed with exit code {exit_code}")
        print("Mounts: [], network: none, read-only root")
    finally:
        subprocess.run(["docker", "rm", container], check=True, stdout=subprocess.DEVNULL)

    def execute(variables):
        args = [f"--env={key}={value}" for key, value in variables.items()]
        return subprocess.run(
            ["docker", "run", "--rm", *OPTIONS, *args, image], text=True, capture_output=True
        )

    check_cases(execute)


def main():
    image = f"shared-components-check:{uuid4().hex}"
    with tempfile.TemporaryDirectory(prefix="configuration-image-") as directory:
        context = Path(directory)
        for file in ("Dockerfile", "main.py", "report.toml", "requirements-docker.txt"):
            shutil.copyfile(HERE / file, context / file)
        subprocess.run(
            [
                sys.executable,
                "-m",
                "build",
                "--wheel",
                "--no-isolation",
                "--outdir",
                context,
                COMPONENT,
            ],
            check=True,
        )
        subprocess.run(["docker", "build", "--tag", image, context], check=True)
    try:
        verify(image)
    finally:
        subprocess.run(["docker", "image", "rm", "--no-prune", image], check=True)


if __name__ == "__main__":
    main()
