"""Compile the tool lock with each component's external runtime requirements."""

from __future__ import annotations

import subprocess
from typing import TYPE_CHECKING

from packaging.markers import Marker
from packaging.specifiers import SpecifierSet

if TYPE_CHECKING or __package__:
    from scripts.validate_registry import ROOT, python_requirements
    from scripts.verify_components import checked_catalog
else:
    from validate_registry import ROOT, python_requirements
    from verify_components import checked_catalog


def runtime_inputs(catalog: dict) -> list[str]:
    lines = set()
    for item in catalog.values():
        if item["languages"] != ["Python"]:
            continue
        # Registry validation already matched runtime.python to requires-python.
        runtime = SpecifierSet(item["runtime"]["python"])
        conditions = sorted(f'python_full_version {s.operator} "{s.version}"' for s in runtime)
        # Use only external requirements. Each local component contributes its own.
        for requirement in list(python_requirements(item, {})):
            markers = conditions.copy()
            if requirement.marker:
                markers.append(f"({requirement.marker})")
            if markers:
                requirement.marker = Marker(" and ".join(markers))
            lines.add(str(requirement))
    return sorted(lines)


def main() -> None:
    lines = runtime_inputs(checked_catalog(ROOT, None))
    subprocess.run(
        [
            "uv",
            "pip",
            "compile",
            "--universal",
            "--python-version",
            "3.10",
            "--no-header",
            "requirements-dev.in",
            "-",
            "-o",
            "requirements-dev.txt",
        ],
        input="\n".join(lines) + "\n",
        text=True,
        cwd=ROOT,
        check=True,
    )


if __name__ == "__main__":
    main()
