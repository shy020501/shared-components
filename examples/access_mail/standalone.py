"""Build only the three selected wheels and run a fresh offline consumer."""

import argparse
import hashlib
import os
import secrets
import shutil
import signal
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
FILES = (
    "components.txt",
    "requirements.txt",
    "runtime.lock",
    "admin.py",
    "exercise.py",
    "loopback.py",
    "verify.py",
)


def run(*args, **options):
    # Reap the in-flight command before cleaning its inputs, even on SIGTERM.
    with subprocess.Popen(args, **options) as process:
        if process.wait():
            raise subprocess.CalledProcessError(process.returncode, args)


def terminate(signum, frame):
    raise SystemExit(128 + signum)


def prepare(work):
    context = work / "context"
    wheels = context / "wheels"
    wheels.mkdir(parents=True)
    for name in FILES:
        shutil.copyfile(HERE / name, context / name)
    for component in (context / "components.txt").read_text().splitlines():
        run(
            sys.executable,
            "-m",
            "build",
            "--wheel",
            "--no-isolation",
            "-o",
            wheels,
            ROOT / "components/services" / component,
        )
    lock = (context / "runtime.lock").read_text().splitlines()
    external = work / "external.txt"
    external.write_text("\n".join(s for s in lock if not s.startswith("shared-components-")))
    run(
        sys.executable,
        "-m",
        "pip",
        "download",
        "--disable-pip-version-check",
        "-q",
        "--only-binary=:all:",
        "--no-deps",
        "--require-hashes",
        "-r",
        external,
        "-d",
        wheels,
    )
    expected = {line.split()[0]: line.split()[1:] for line in lock}
    for path in wheels.iterdir():
        name, version, *_ = path.name.split("-")
        pin = name.replace("_", "-").lower() + "==" + version
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if path.suffix != ".whl" or "--hash=sha256:" + digest not in expected.pop(pin, []):
            raise RuntimeError(f"Unexpected build input: {path.name}")
        if pin.startswith("shared-components-"):
            print(pin, digest, flush=True)
    if expected:
        raise RuntimeError("Missing locked wheels")
    return context


def isolated(work, context):
    host = work / "host"
    host.mkdir()
    for name in FILES:
        shutil.copyfile(context / name, host / name)
    run(Path(sys.executable).resolve(), "-m", "venv", host / "env")
    # Only the OS, base Python and new consumer are visible at runtime.
    sandbox = [
        "bwrap",
        "--die-with-parent",
        "--unshare-net",
        "--unshare-pid",
        "--dev",
        "/dev",
        "--proc",
        "/proc",
        "--tmpfs",
        "/tmp",
    ]
    for path in dict.fromkeys(("/usr", "/lib", "/lib64", sys.base_prefix)):
        sandbox.extend(["--ro-bind", path, path])
    sandbox.extend(["--bind", host, host, "--chdir", host])
    env = {"HOME": str(host), "PATH": os.defpath, "TMPDIR": "/tmp"}
    python = host / "env/bin/python"
    run(
        *sandbox,
        "--ro-bind",
        context / "wheels",
        "/wheels",
        python,
        "-m",
        "pip",
        "install",
        "--quiet",
        "--no-index",
        "--no-cache-dir",
        "--only-binary=:all:",
        "--require-hashes",
        "--find-links=/wheels",
        "-r",
        "runtime.lock",
        env=env,
    )
    run(*sandbox, python, "-m", "pip", "check", env=env)
    for _ in range(2):
        run(*sandbox, python, "-B", "verify.py", env=env)


def docker(work, context):
    project = "sc15-admin-" + secrets.token_hex(8)
    print(project, flush=True)
    shutil.copyfile(HERE / "Dockerfile", context / "Dockerfile")
    shutil.copyfile(HERE / "compose.yaml", work / "compose.yaml")
    compose = ["docker", "compose", "-p", project, "-f", work / "compose.yaml"]
    try:
        run(*compose, "build")
        for _ in range(2):
            run(*compose, "run", "--rm", "-T", "consumer")
    finally:
        run(*compose, "down", "--volumes", "--rmi", "all")


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, terminate)
    parser = argparse.ArgumentParser()
    parser.add_argument("--docker", action="store_true")
    args = parser.parse_args()
    if args.docker and sys.version_info[:2] != (3, 13):
        parser.error("Prepare the Docker wheels with CPython 3.13")
    with TemporaryDirectory() as folder:
        work = Path(folder).resolve()
        if work.is_relative_to(ROOT):
            raise RuntimeError("Choose TMPDIR outside the repository")
        context = prepare(work)
        if args.docker:
            docker(work, context)
        else:
            isolated(work, context)
