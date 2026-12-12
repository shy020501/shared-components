"""Export the pinned component inputs into a new standalone host."""

import io
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

SOURCE = "00b08435adf623c36f0c17bfb58ad78841fef79f"
TREES = {
    "app_layout": "718bdcab1748381b15e2f708ccda0a65b63bcd88",
    "data_table": "8e3137a05d0b522a4473b94d207f99d71bec8abe",
    "feedback": "c9720176a6910d591727837813b7e331c81f4853",
    "form_system": "6df9d382bc90443b5d1620e01d1565b9a1d175bc",
}


def export(repo: Path, path: str, dest: Path, tree: str | None = None):
    ref = f"{SOURCE}:components/{path}"
    git = ["git", "-C", str(repo)]
    if tree and subprocess.check_output([*git, "rev-parse", ref]).decode().strip() != tree:
        raise ValueError(f"Unexpected component tree for {path}")
    data = subprocess.check_output([*git, "archive", ref])
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        archive.extractall(dest, filter="data")


def prepare(repo: Path, dest: Path):
    if dest.is_relative_to(repo):
        raise ValueError("Choose a new destination outside the repository")
    dest.mkdir()
    files = """
        App.tsx App.test.tsx main.tsx verify.tsx style.css style.css.d.ts index.html
        check.json package.json package-lock.json vitest.config.mjs
        components.txt requirements.txt requirements.lock server.py runtime.py verify.py
        compose.yaml Dockerfile .dockerignore init.sql compose.mjs https.mjs isolation.sh
    """
    for name in files.split():
        source = Path(__file__).with_name(name)
        if source.is_symlink():
            raise ValueError(f"Unexpected link: {name}")
        shutil.copyfile(source, dest / name)
    for name, tree in TREES.items():
        export(repo, f"frontend/{name}/src", dest / "copies" / name, tree)
    wheels = dest / "wheels"
    python = sys.executable
    with tempfile.TemporaryDirectory() as work:
        for component in ("services/authentication", "core/database"):
            path = Path(work) / component
            export(repo, component, path)
            subprocess.run(
                [python, "-m", "build", "--wheel", "--no-isolation", "-o", wheels, path],
                check=True,
            )
    subprocess.run(
        [
            python,
            "-m",
            "pip",
            "download",
            "--only-binary=:all:",
            "--require-hashes",
            "--find-links",
            wheels,
            "-d",
            wheels,
            "-r",
            dest / "requirements.lock",
        ],
        check=True,
    )


if __name__ == "__main__":
    prepare(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve())
