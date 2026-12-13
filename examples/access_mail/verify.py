"""Check an installed consumer and reject unexpected service output without echoing it."""

import base64
import hashlib
import subprocess
import sys
from importlib import import_module, metadata
from pathlib import Path

HERE = Path(__file__).resolve().parent


def packages():
    ids = (HERE / "components.txt").read_text().splitlines()
    assert ids == ["authentication", "authorization", "notification_email"]
    pins = {line.split()[0] for line in (HERE / "runtime.lock").read_text().splitlines()}
    requirements = (HERE / "requirements.txt").read_text().splitlines()
    assert {line for line in requirements if line and not line.startswith("#")} == {
        pin for pin in pins if not pin.startswith("shared-components-")
    }
    for pin in sorted(pins):
        name, version = pin.split("==")
        assert metadata.version(name) == version, name
    for component in ids:
        module = import_module(f"shared_{component}")
        assert Path(module.__file__).resolve().is_relative_to(Path(sys.prefix))
        name = "shared-components-" + component.replace("_", "-")
        pin = f"{name}=={metadata.version(name)}"
        assert pin in pins
        # Compare the installed package payload with its wheel RECORD.
        payload = [
            item
            for item in metadata.files(name)
            if item.parts[0] == module.__name__ and item.suffix != ".pyc"
        ]
        assert Path(module.__file__) in {item.locate() for item in payload}
        for item in payload:
            digest = hashlib.sha256(item.read_binary()).digest()
            assert item.hash.mode == "sha256"
            assert base64.urlsafe_b64encode(digest).decode().rstrip("=") == item.hash.value
        print(pin, "wheel", len(payload), "files")


if __name__ == "__main__":
    if not __debug__ or sys.prefix == sys.base_prefix:
        raise RuntimeError("Run in a fresh venv with assertions enabled")
    packages()
    result = subprocess.run(
        [sys.executable, "-B", HERE / "exercise.py"], capture_output=True, timeout=90
    )
    if result.returncode or result.stdout or result.stderr:
        raise RuntimeError("HTTPS/SMTP checks failed or emitted unexpected output")
    print(
        "HTTPS approvals 2 | session races 4 | parallel 2 | replacement 2 | "
        "TLS 6 | STARTTLS 6 | no service output"
    )
