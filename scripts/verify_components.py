"""Run fixed component checks in clean consumers. Metadata command strings are never run."""

from __future__ import annotations

import argparse
import os
import platform
import shutil
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import TYPE_CHECKING
from zipfile import ZipFile

from packaging.requirements import InvalidRequirement, Requirement
from packaging.specifiers import SpecifierSet
from packaging.utils import canonicalize_name, parse_wheel_filename

if TYPE_CHECKING or __package__:
    from scripts.validate_registry import (
        ROOT,
        load_catalog,
        python_requirements,
        react_web,
        registry_entry,
    )
else:
    from validate_registry import ROOT, load_catalog, python_requirements, react_web, registry_entry

IGNORE = shutil.ignore_patterns(
    "__pycache__",
    "*.pyc",
    ".*cache",
    ".git",
    ".gitkeep",
    ".venv",
    ".env*",
    "*.egg-info",
    "dist",
    "build",
    "node_modules",
)
DEV_FILES = {
    "AGENTS.md",
    "component.yaml",
    "registry.yaml",
    "pyproject.toml",
    "requirements-dev.txt",
    "requirements-dev.in",
    "pytest.ini",
    "ruff.toml",
    ".gitignore",
    "tests",
    "tox.ini",
}


def checked_catalog(root: Path, selected: str | None) -> dict:
    catalog, errors = load_catalog(root, selected)
    if errors:
        raise ValueError("\n".join(errors))
    return catalog


def installation_modes(catalog: dict, targets: dict[str, str]) -> dict[str, str]:
    """Only install the requested components and their required local dependencies."""
    modes = targets.copy()
    pending = list(modes)
    while pending:
        name = pending.pop()
        item = catalog[name]
        if react_web(item):
            if item["dependencies"]["components"]:
                raise ValueError(f"{name}: unsupported React component dependencies")
            continue
        if item["languages"] != ["Python"] or "python" not in item["runtime"]:
            raise ValueError(f"{name}: unsupported stack {item['languages']}")
        if not SpecifierSet(item["runtime"]["python"]).contains(platform.python_version()):
            raise ValueError(f"{name}: unsupported Python {platform.python_version()}")
        if any(d["ecosystem"] != "pypi" for d in item["dependencies"]["external"]):
            raise ValueError(f"{name}: unsupported non-PyPI dependency")
        for dependency in item["dependencies"]["components"]:
            child = dependency["id"]
            if react_web(catalog[child]):
                raise ValueError(f"{name}: unsupported cross-stack dependency")
            options = catalog[child]["integration"]
            # Use local wheels for package dependencies.
            mode = (
                "package"
                if modes[name] == "package" and "package" in options
                else options["default"]
            )
            if child not in modes:
                modes[child] = mode
                pending.append(child)
            elif mode == "package" and modes[child] != mode:
                raise ValueError(f"{child}: incompatible source copy and package requirements")
    return modes


def copy_tree(source: Path, target: Path, *, ignore=IGNORE) -> None:
    if source.is_symlink() or not source.is_dir():
        raise ValueError(f"expected a directory, not a link: {source}")
    shutil.copytree(source, target, ignore=ignore, symlinks=True)
    if any(p.is_symlink() for p in target.rglob("*")):
        raise ValueError(f"symlink in {source}")


def check_payload(paths) -> None:
    for path in paths:
        parts = Path(path).parts
        if (
            DEV_FILES.intersection(parts)
            or ("development" in parts and "docs" in parts)
            or any(part == ".env" or part.startswith(".env.") for part in parts)
        ):
            raise ValueError(f"development file in runtime payload: {path}")


def copy_sources(base: Path, include: list[str], project: Path) -> None:
    for relative in include:
        source = base / relative
        prefix = base / "src" if source.is_relative_to(base / "src") else base
        target = project / source.relative_to(prefix)
        if target == project:
            copy_sources(
                base,
                [
                    str(p.relative_to(base))
                    for p in source.iterdir()
                    if not IGNORE(str(source), [p.name])
                ],
                project,
            )
            continue
        if target.exists() or target.is_symlink():
            raise ValueError(f"source copy collision: {target}")
        target.parent.mkdir(parents=True, exist_ok=True)
        if source.is_dir():
            copy_tree(source, target)
        else:
            shutil.copyfile(source, target)
        check_payload(
            [target.relative_to(project), *(p.relative_to(project) for p in target.rglob("*"))]
        )


def build_wheel(base: Path, staging: Path) -> Path:
    copy_tree(base, staging)
    subprocess.run(
        [sys.executable, "-m", "build", "--wheel", "--no-isolation"], cwd=staging, check=True
    )
    (wheel,) = (staging / "dist").glob("*.whl")
    with ZipFile(wheel) as archive:
        check_payload(archive.namelist())
    return wheel


def check_lock(lock: Path, wheels: Path, local: set[str]) -> None:
    """pip -c constrains listed packages, but does not reject a missing pin."""
    pins = set()
    for line in lock.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.lstrip().startswith("#"):
            req = Requirement(line)
            if req.marker is None or req.marker.evaluate():
                pins.add((canonicalize_name(req.name), str(req.specifier)))
    for path in wheels.glob("*.whl"):
        name, version, _, _ = parse_wheel_filename(path.name)
        if name not in local and (name, f"=={version}") not in pins:
            raise ValueError(f"{lock.name}: missing pin for {name}=={version}")


def package_requirements(path: Path) -> list[str]:
    """Read optional PEP 508 lines without passing file contents to pip's -r parser."""
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError(f"{path}: expected a regular requirements file")
    if not path.exists():
        return []
    result = []
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        try:
            requirement = Requirement(line)
        except InvalidRequirement:
            raise ValueError(f"{path}:{number}: invalid package specification") from None
        # A bare archive filename can also parse as a distribution name.
        archives = (
            ".whl",
            ".zip",
            ".tar",
            ".tar.gz",
            ".tgz",
            ".tar.bz2",
            ".tbz",
            ".tar.xz",
            ".txz",
            ".tlz",
            ".tar.lz",
            ".tar.lzma",
        )
        if requirement.url or requirement.name.lower().endswith(archives):
            raise ValueError(f"{path}:{number}: only package specifications are supported")
        result.append(str(requirement))
    return result


def prepare(
    root: Path,
    catalog: dict,
    targets: dict,
    work: Path,
    *,
    tests: bool = False,
    locked: bool = False,
    host_requirements: list[str] | None = None,
) -> tuple[list[str], dict[str, str]]:
    """Collect runtime wheels separately from the consumer. Never install the checkout."""
    if work.resolve().is_relative_to(root.resolve()):
        raise ValueError("Set TMPDIR outside the repository.")
    project, staging = work / "host", work / "build"
    project.mkdir()
    wheels = staging / "wheels"
    wheels.mkdir(parents=True)
    modules: dict[str, str] = {}
    local: set[str] = set()
    downloads, install = [], []
    for name, mode in installation_modes(catalog, targets).items():
        item = catalog[name]
        if react_web(item):
            continue
        base = root / registry_entry(item)["path"]
        if mode == "package":
            package = item["integration"]["package"]
            if package["manifest"] != "pyproject.toml":
                raise ValueError(f"{name}: unsupported package manifest")
            downloads.append(str(build_wheel(base, staging / "packages" / name)))
            local.add(canonicalize_name(package["name"]))
            install.append(f"{package['name']}=={item['version']}")
            source = base / "src"
        else:
            source = project
            copy_sources(base, item["integration"]["source_copy"]["include"], project)
            external = sorted(map(str, python_requirements(item, {})))
            downloads.extend(external)
            install.extend(external)
        # Import real top-level modules, including single-file packages.
        names = {
            p.stem if p.is_file() else p.name
            for p in source.iterdir()
            if (p.is_file() and p.suffix == ".py") or (p / "__init__.py").is_file()
        }
        if mode == "source_copy":
            names -= {key for key, value in modules.items() if value == mode}
        if not names or not all(n.isidentifier() for n in names) or modules.keys() & names:
            raise ValueError(f"{name}: missing, ambiguous or duplicate Python module")
        modules.update(dict.fromkeys(names, mode))

    if not modules:
        if host_requirements:
            raise ValueError("host requirements need a Python component")
        return [], {}
    extras = host_requirements or []
    if tests:
        (target,) = targets
        copy_tree(root / registry_entry(catalog[target])["path"] / "tests", project / "tests")
        extras = ["pytest>=8,<10", *package_requirements(project / "tests/requirements.txt")]
    downloads.extend(extras)
    install.extend(extras)

    if downloads:
        constraints = ["-c", str(root / "requirements-dev.txt")] if locked else []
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
                wheels,
                *constraints,
                *downloads,
            ],
            check=True,
        )
    if locked:
        check_lock(root / "requirements-dev.txt", wheels, local)
    # Python 3.10 nested venv symlinks can otherwise point into the original checkout.
    base_python = (
        Path(sys.base_prefix) / "bin" / f"python{sys.version_info.major}.{sys.version_info.minor}"
    )
    subprocess.run([base_python, "-m", "venv", project / ".venv"], check=True)
    return install, modules


def install_runtime(work: Path, command: list, requirements: list[str], env: dict) -> None:
    if requirements:
        subprocess.run(
            [
                *command,
                "-m",
                "pip",
                "install",
                "--quiet",
                "--no-index",
                "--find-links",
                work / "build/wheels",
                *requirements,
            ],
            cwd=work / "host",
            env=env,
            check=True,
        )


def run_example(root: Path, item: dict, project: Path, command: list, env: dict) -> None:
    base = root / registry_entry(item)["path"]
    relative = Path(item["paths"]["example"]).relative_to("examples")
    if relative.suffix != ".py":
        raise ValueError(f"{item['id']}: unsupported example {relative}")
    examples = project / "examples" / item["id"]
    copy_tree(base / "examples", examples)
    subprocess.run(
        [
            *command,
            "-c",
            "import runpy, sys; runpy.run_path(sys.argv.pop(1), run_name='__main__')",
            examples / relative,
        ],
        cwd=project,
        env=env,
        check=True,
    )


def run_tests(python: Path, cwd: Path, report: Path, env: dict) -> None:
    subprocess.run(
        [python, "-m", "pytest", "-q", "tests", "--junitxml", report], cwd=cwd, env=env, check=True
    )
    check_results(report)


def check_results(report: Path) -> None:
    cases = ET.parse(report).findall(".//testcase")
    if not cases or any(test.find("skipped") is not None for test in cases):
        raise ValueError("tests not run or skipped; validation is incomplete")


def verify_component(root: Path, catalog: dict, name: str) -> None:
    if react_web(catalog[name]):
        # Share the portability consumer and its isolation with the React test runner.
        if __package__:
            from scripts.verify_portability import verify
        else:
            from verify_portability import verify

        verify(root, catalog, {name: "source_copy"}, tests=True)
        return
    with tempfile.TemporaryDirectory(prefix="component-") as directory:
        work = Path(directory)
        item = catalog[name]
        targets = {name: item["integration"]["default"]}
        requirements, _ = prepare(root, catalog, targets, work, tests=True)
        project = work / "host"
        python = project / ".venv/bin/python"
        env = {"PATH": os.defpath, "HOME": str(project)}
        install_runtime(work, [python], requirements, env)
        subprocess.run([python, "-m", "pip", "check"], cwd=project, env=env, check=True)
        run_tests(python, project, work / "results.xml", env)
        run_example(root, item, project, [python], env)
        print(f"{name}: tests and example passed", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=ROOT)
    target = parser.add_mutually_exclusive_group()
    target.add_argument("--component", help="one ID, including an unlisted candidate")
    target.add_argument(
        "--repository", action="store_true", help="also run the repository contracts"
    )
    args = parser.parse_args()
    root = args.root.resolve()
    try:
        catalog = checked_catalog(root, args.component)
        if args.repository:
            with tempfile.TemporaryDirectory() as directory:
                run_tests(
                    Path(sys.executable), root, Path(directory) / "results.xml", dict(os.environ)
                )
        for name in [args.component] if args.component else sorted(catalog):
            print(f"Checking {name}", flush=True)
            verify_component(root, catalog, name)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(f"Component validation incomplete: {exc}")


if __name__ == "__main__":
    main()
