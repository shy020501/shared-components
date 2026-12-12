"""Prepare a minimal offline build and disposable Compose services."""

import os
import secrets
import shutil
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def prepare(context):
    wheels = context / "wheels"
    wheels.mkdir(parents=True)
    (context / "empty").mkdir()
    for name in (
        "api.py",
        "backend.py",
        "boundaries.py",
        "checks.py",
        "failures.py",
        "exercise.py",
        "postgres.py",
        "streams.py",
        "Dockerfile",
        "runtime.lock",
        "SHA256SUMS",
    ):
        shutil.copyfile(HERE / name, context / name)
    for component in ("core/database", "core/http_client", "core/storage", "services/task_manager"):
        subprocess.run(
            [
                sys.executable,
                "-m",
                "build",
                "--no-isolation",
                "--wheel",
                "--outdir",
                wheels,
                ROOT / "components" / component,
            ],
            check=True,
        )
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "download",
            "--only-binary=:all:",
            "--no-deps",
            "--quiet",
            "--dest",
            wheels,
            "-r",
            HERE / "requirements.txt",
        ],
        check=True,
    )
    artifacts = {line.split()[1] for line in (context / "SHA256SUMS").read_text().splitlines()}
    if {item.name for item in wheels.iterdir()} != artifacts:
        raise RuntimeError("unexpected wheel set for Linux x86-64 CPython 3.13")
    subprocess.run(["sha256sum", "-c", "../SHA256SUMS"], cwd=wheels, check=True)


def exercise(work):
    project = "sc14-backend-" + secrets.token_hex(8)
    print(project, flush=True)
    shutil.copyfile(HERE / "compose.yaml", work / "compose.yaml")
    secret = work / "password"
    secret.write_text(secrets.token_hex(32), encoding="ascii")
    # The parent directory is private. The secret is outside the build context.
    secret.chmod(0o444)

    def compose(*args, expected=0):
        run = subprocess.run(
            ["docker", "compose", "-p", project, "-f", "compose.yaml", *args],
            cwd=work,
            env={**os.environ, "COMPOSE_PARALLEL_LIMIT": "1"},
        )
        if expected:
            print("interruption", args[-1], "exit", run.returncode, flush=True)
        if run.returncode != expected:
            raise RuntimeError(f"{args} returned {run.returncode}, expected {expected}")

    def database():
        compose("up", "--force-recreate", "--wait", "--wait-timeout", "90", "db")
        compose("exec", "-T", "db", "sh", "-ec", 'test "$(id -u)" != 0')

    def run(action, expected=0):
        compose("run", "-T", "--rm", "--no-deps", "backend", action, expected=expected)

    try:
        compose("build", "db")
        compose("build", "backend")
        database()
        run("start")
        for name in ("partial", "saved", "durable"):
            run(name, 137)
            database()
            run("restart-" + name)
        run("64")
        run("1024")
    finally:
        compose("down", "--volumes", "--rmi", "all")


if __name__ == "__main__":
    if not __debug__ or os.geteuid() == 0:
        raise RuntimeError("run as non-root with assertions")
    with TemporaryDirectory() as folder:
        work = Path(folder)
        prepare(work / "context")
        exercise(work)
