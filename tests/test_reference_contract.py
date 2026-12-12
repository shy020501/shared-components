"""Compare a freshly installed reference wheel with its discoverable contract."""

import json
import subprocess
import sys
from importlib.metadata import distributions

import pytest
import yaml
from packaging.requirements import Requirement

from scripts.validate_registry import ROOT, python_requirements
from scripts.verify_components import build_wheel

COMPONENT = ROOT / "components/core/configuration"
METADATA = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def installed(tmp_path_factory):
    work = tmp_path_factory.mktemp("reference")
    wheel = build_wheel(COMPONENT, work / "build")
    target = work / "site"
    subprocess.run(
        [
            sys.executable,
            "-m",
            "pip",
            "install",
            "--no-index",
            "--no-deps",
            "--target",
            target,
            wheel,
        ],
        check=True,
    )
    (package,) = distributions(path=[str(target)])
    assert package.name == METADATA["integration"]["package"]["name"]
    return package


def test_public_names_are_importable_and_documented(installed):
    code = """
import json
from pathlib import Path
import shared_configuration as module

assert Path(module.__file__).resolve().is_relative_to(Path.cwd())
for name in module.__all__:
    assert callable(getattr(module, name))
print(json.dumps([f"shared_configuration.{name}" for name in module.__all__]))
"""
    exports = subprocess.check_output([sys.executable, "-c", code], cwd=installed.locate_file(""))
    assert set(json.loads(exports)) == {api["name"] for api in METADATA["public_api"]}


def test_installation_and_copy_agree_on_dependencies(installed):
    requirements = ROOT / "examples/configuration_consumer/requirements-source.txt"
    copied = {Requirement(line) for line in requirements.read_text(encoding="utf-8").splitlines()}
    expected = python_requirements(METADATA, {})
    assert installed.version == METADATA["version"]
    assert set(map(Requirement, installed.requires or [])) == expected == copied
    assert installed.metadata["Requires-Python"] == METADATA["runtime"]["python"]


def test_current_sources_are_installed(installed):
    for file in ("__init__.py", "py.typed"):
        source = COMPONENT / "src/shared_configuration" / file
        packaged = installed.locate_file("shared_configuration/" + file)
        assert packaged.read_bytes() == source.read_bytes()
