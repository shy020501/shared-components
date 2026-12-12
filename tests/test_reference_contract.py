"""Verify that the installed reference matches what a consumer can discover."""

from importlib.metadata import distribution

import shared_configuration
import yaml
from packaging.requirements import Requirement

from scripts.validate_registry import ROOT, python_requirements

COMPONENT = ROOT / "components/core/configuration"
METADATA = yaml.safe_load((COMPONENT / "component.yaml").read_text(encoding="utf-8"))


def test_public_names_are_importable_and_documented():
    published = {api["name"] for api in METADATA["public_api"]}
    exported = {f"shared_configuration.{name}" for name in shared_configuration.__all__}
    assert exported == published
    for name in shared_configuration.__all__:
        assert callable(getattr(shared_configuration, name))


def test_installation_and_copy_agree_on_dependencies():
    package = distribution(METADATA["integration"]["package"]["name"])
    requirements = ROOT / "examples/configuration_consumer/requirements-source.txt"
    copied = {Requirement(line) for line in requirements.read_text(encoding="utf-8").splitlines()}
    expected = python_requirements(METADATA, {})
    assert package.version == METADATA["version"]
    assert set(map(Requirement, package.requires or [])) == expected == copied
    assert package.metadata["Requires-Python"] == METADATA["runtime"]["python"]


def test_current_sources_are_installed():
    source = COMPONENT / "src/shared_configuration/__init__.py"
    installed = distribution(METADATA["integration"]["package"]["name"])
    packaged = installed.locate_file("shared_configuration/__init__.py")
    assert packaged.read_bytes() == source.read_bytes(), "Reinstall the changed reference package"
