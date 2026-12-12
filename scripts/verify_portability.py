"""Exercise a wheel and a source copy in two offline Linux namespaces."""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "components/core/configuration"
EXAMPLE = ROOT / "examples/configuration_consumer"
IGNORE = shutil.ignore_patterns("__pycache__", ".pytest_cache", "*.pyc", "dist", "build", ".venv")


def prepare(staging: Path) -> Path:
    """Build from a copy, then fetch only the wheel's locked runtime dependencies."""
    source = shutil.copytree(CONFIG, staging / "configuration", ignore=IGNORE)
    subprocess.run(
        [sys.executable, "-m", "build", "--wheel", "--no-isolation"],
        cwd=source,
        check=True,
    )
    (wheel,) = (source / "dist").glob("*.whl")
    wheelhouse = staging / "wheels"
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "download",
            "--disable-pip-version-check",
            "--quiet",
            "--only-binary=:all:",
            "--dest",
            wheelhouse,
            "-c",
            ROOT / "requirements-dev.txt",
            wheel,
        ],
        check=True,
    )
    return wheelhouse


def verify(work: Path, mode: str, wheelhouse: Path, metadata: dict) -> None:
    project = shutil.copytree(EXAMPLE, work / mode, ignore=IGNORE)
    # A nested venv can point back at the checkout on Python 3.10.
    base = (
        Path(sys.base_prefix) / "bin" / f"python{sys.version_info.major}.{sys.version_info.minor}"
    )
    subprocess.run([base, "-m", "venv", project / ".venv"], check=True)
    python = str(project / ".venv/bin/python")
    integration = metadata["integration"]
    if mode == "package":
        requirements = [f"{integration['package']['name']}=={metadata['version']}"]
    else:
        for relative in integration["source_copy"]["include"]:
            source = CONFIG / relative
            shutil.copytree(source, project / source.name, ignore=IGNORE)
        requirements = ["-r", "requirements-source.txt"]

    # Mount an empty directory over the checkout, including its development venv.
    # Only the current consumer is writable. Runtime also loses the build inputs.
    namespace = [
        "bwrap",
        "--die-with-parent",
        "--unshare-net",
        "--unshare-pid",
        "--ro-bind",
        "/",
        "/",
        "--dev",
        "/dev",
        "--proc",
        "/proc",
        "--bind",
        str(project),
        str(project),
        "--tmpfs",
        str(ROOT),
        "--chdir",
        str(project),
    ]
    env = {"PATH": os.defpath, "HOME": str(project), "TMPDIR": str(project)}
    subprocess.run(
        [
            *namespace,
            python,
            "-m",
            "pip",
            "install",
            "--quiet",
            "--no-index",
            "--find-links",
            wheelhouse,
            *requirements,
        ],
        env=env,
        check=True,
    )
    runtime = [*namespace, "--tmpfs", str(wheelhouse.parent), python]
    subprocess.run([*runtime, "-m", "pip", "check"], env=env, check=True)
    subprocess.run(
        [
            *runtime,
            "-c",
            """
import sys
from pathlib import Path
import shared_configuration

root, staging, mode = sys.argv[1:]
assert not (Path(root) / "registry.yaml").exists()
assert not (Path(staging) / "configuration").exists()
module = Path(shared_configuration.__file__).resolve()
assert module.is_relative_to(Path.cwd())
assert module.is_relative_to(Path(sys.prefix)) == (mode == "package")
""",
            str(ROOT),
            str(wheelhouse.parent),
            mode,
        ],
        env=env,
        check=True,
    )
    for variables, status, stdout, stderr in [
        ({}, 0, "Preview | rows=5 | header=True", ""),
        ({"REPORT_PAGE__ROWS": "17"}, 0, "Preview | rows=17 | header=True", ""),
        ({"REPORT_PAGE__ROWS": "invalid-private-input"}, 2, "", "invalid_settings (page)"),
    ]:
        result = subprocess.run(
            [*runtime, "main.py"], env=env | variables, capture_output=True, text=True
        )
        actual = result.returncode, result.stdout.strip(), result.stderr.strip()
        if actual != (status, stdout, stderr):
            raise RuntimeError(f"{mode}: unexpected output {actual}")
    print(f"{mode}: isolated import, profile, override and validation passed", flush=True)


def main() -> None:
    if not shutil.which("bwrap"):
        sys.exit("This verification requires Linux and bubblewrap (bwrap).")
    metadata = yaml.safe_load((CONFIG / "component.yaml").read_text(encoding="utf-8"))
    with tempfile.TemporaryDirectory(prefix="shared-components-") as directory:
        work = Path(directory).resolve()
        if work.is_relative_to(ROOT):
            sys.exit("Set TMPDIR to a directory outside this repository.")
        wheels = prepare(work / "build")
        for mode in ("package", "source_copy"):
            verify(work, mode, wheels, metadata)


if __name__ == "__main__":
    main()
