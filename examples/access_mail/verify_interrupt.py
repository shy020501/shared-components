"""Send SIGTERM to our own standalone driver while its consumer is running."""

import os
import re
import subprocess
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory


def docker(*args):
    return subprocess.check_output(["docker", *args], text=True).strip()


def wait_for_consumer(process, log):
    deadline = time.monotonic() + 180
    while process.poll() is None and time.monotonic() < deadline:
        match = re.search(r"^sc15-admin-[a-f0-9]{16}$", log.read_text(), re.MULTILINE)
        if match:
            project = match.group()
            label = "label=com.docker.compose.project=" + project
            if docker("ps", "-q", "--filter", label):
                return project, label
        time.sleep(0.1)
    raise RuntimeError("Consumer did not start")


def verify():
    with TemporaryDirectory() as folder:
        work = Path(folder) / "work"
        work.mkdir()
        log = Path(folder) / "driver.log"
        driver = Path(__file__).with_name("standalone.py")
        with (
            log.open("w") as output,
            subprocess.Popen(
                [sys.executable, driver, "--docker"],
                env={**os.environ, "TMPDIR": str(work)},
                stdout=output,
            ) as process,
        ):
            project, label = wait_for_consumer(process, log)
            process.terminate()
            if process.wait(timeout=120) != 143:
                raise RuntimeError("Expected a controlled SIGTERM exit")
        if any(work.iterdir()):
            raise RuntimeError("Build inputs remain")
        for kind in ("container", "network", "volume"):
            flags = ["-a"] if kind == "container" else []
            if docker(kind, "ls", "-q", *flags, "--filter", label):
                raise RuntimeError(f"Project {kind} remains")
        if docker("image", "ls", "-q", project + ":consumer"):
            raise RuntimeError("Consumer image remains")
        print(project, "SIGTERM 143, no residual resources")


if __name__ == "__main__":
    verify()
