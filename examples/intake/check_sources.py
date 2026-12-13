"""Reject mismatched archived sources before exporting a standalone host."""

import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from prepare import prepare


def check(repo: Path):
    original = Path(__file__).resolve().parents[2]
    with TemporaryDirectory() as tmp:
        root = Path(tmp) / "archive"
        root.mkdir()
        shutil.copyfile(original / "registry.yaml", root / "registry.yaml")
        host = root / "examples/intake"
        shutil.copytree(original / "examples/intake", host)
        for name in (host / "components.txt").read_text().splitlines():
            component = Path("components/frontend") / name
            shutil.copytree(original / component, root / component)
        dest = Path(tmp) / "host"
        src = root / "components/frontend/file_upload/src"
        entry = src / "index.ts"

        for case in ("extra", "missing", "link", "modified", "directory", "executable"):
            if case == "extra":
                (src / "extra.txt").touch()
            elif case == "missing":
                entry.unlink()
            elif case == "link":
                entry.unlink()
                entry.symlink_to(original / entry.relative_to(root))
            elif case == "modified":
                entry.write_bytes(entry.read_bytes() + b"\n")
            elif case == "directory":
                (src / "directory").mkdir()
            else:
                entry.chmod(0o755)
            try:
                prepare(repo, dest, host)
            except ValueError:
                if dest.exists():
                    raise AssertionError(f"Partial output for {case}") from None
            else:
                raise AssertionError(f"Invalid source accepted: {case}")
            shutil.rmtree(src)
            shutil.copytree(original / src.relative_to(root), src)
        prepare(repo, dest, host)
        print("Source preflight passed, six invalid archives rejected without output")


if __name__ == "__main__":
    check(Path(sys.argv[1]).resolve())
