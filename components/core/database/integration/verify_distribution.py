"""Build in a clean staging directory with deliberate non-runtime files."""

import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path
from zipfile import ZipFile

import yaml

RUNTIME = {"shared_database/__init__.py", "shared_database/py.typed"}


def main() -> None:
    if not __debug__:
        raise RuntimeError("checks require assertions")
    root = Path(__file__).resolve().parents[1]
    with tempfile.TemporaryDirectory() as directory:
        stage = Path(directory)
        payload = {"src/" + path for path in RUNTIME}
        spec = yaml.safe_load((root / "component.yaml").read_text(encoding="utf-8"))
        paths = spec["integration"]["source_copy"]["include"]
        assert set(paths) == payload and len(paths) == len(payload), paths

        source = payload | {"README.md", "pyproject.toml"}
        for name in source | {"tests/requirements.txt", "component.yaml"}:
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / name, target)
        for name in (
            "examples/local.sqlite",
            "src/shared_database/generated.sqlite",
            "src/shared_database/settings.toml",
            "src/shared_database/cache.tmp",
            "tests/local.py",
        ):
            target = stage / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.touch()

        build = [sys.executable, "-m", "build", "--no-isolation"]
        subprocess.run(build, cwd=stage, check=True)
        subprocess.run([*build, "--wheel", "-o", "direct"], cwd=stage, check=True)
        (sdist,) = (stage / "dist").glob("*.tar.gz")
        with tarfile.open(sdist) as archive:
            files = {item.name.split("/", 1)[1] for item in archive if item.isfile()}
            assert files == source | {"PKG-INFO"}, files

        for folder in ("dist", "direct"):
            (wheel,) = (stage / folder).glob("*.whl")
            with ZipFile(wheel) as package:
                files = {name for name in package.namelist() if ".dist-info/" not in name}
                assert files == RUNTIME, files
                for name in RUNTIME:
                    assert package.read(name) == (root / "src" / name).read_bytes()
    print("source copy list, sdist and both wheel payloads passed")


if __name__ == "__main__":
    main()
