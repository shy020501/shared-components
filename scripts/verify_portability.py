"""Install and run standalone consumers with the checkout and network masked."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING or __package__:
    from scripts import verify_components as checks
    from scripts import verify_frontend
else:
    import verify_components as checks
    import verify_frontend

# Executed by the consumer's interpreter, after both install inputs have been hidden.
PROBE = """
import importlib, json, os, sys
from pathlib import Path

checkout, staging, net, modules = sys.argv[1:]
assert not (Path(checkout) / "registry.yaml").exists()
assert not (Path(staging) / "wheels").exists()
assert os.readlink("/proc/self/ns/net") != net
for name, mode in json.loads(modules).items():
    path = Path(importlib.import_module(name).__file__).resolve()
    assert path.is_relative_to(Path.cwd()), path
    assert path.is_relative_to(Path(sys.prefix)) == (mode == "package"), path
"""


def verify(
    root: Path,
    catalog: dict,
    targets: dict,
    *,
    host: Path | None = None,
    host_requirements: list[str] | None = None,
    locked: bool = False,
    tests: bool = False,
) -> None:
    with tempfile.TemporaryDirectory(prefix="shared-components-") as directory:
        work = Path(directory).resolve()
        requirements, modules = checks.prepare(
            root, catalog, targets, work, locked=locked, host_requirements=host_requirements
        )
        project = work / "host"
        web = {name: mode for name, mode in targets.items() if checks.react_web(catalog[name])}
        if host is not None:
            if host.parent.is_symlink() or host.is_symlink():
                raise ValueError("host links are not supported")
            for file in host.iterdir():
                if checks.IGNORE(str(host), [file.name]):
                    continue
                target = project / file.name
                if file.is_symlink() or target.exists():
                    raise ValueError(f"linked or conflicting host file: {file}")
                if file.is_dir():
                    checks.copy_tree(file, target)
                else:
                    shutil.copyfile(file, target)
            if modules and not (project / "verify.py").read_text(encoding="utf-8").strip():
                raise ValueError("missing consumer checks")

        python = str(project / ".venv/bin/python")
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
            str(root),
        ]
        env = {"PATH": os.defpath, "HOME": str(project), "TMPDIR": str(project)}
        if web:
            verify_frontend.verify(
                root, catalog, web, work, namespace, tests=tests, locked=locked, host=host
            )
        if not modules:
            print(f"Isolated checks passed: {targets}", flush=True)
            return
        namespace.extend(["--chdir", str(project)])
        checks.install_runtime(work, [*namespace, python], requirements, env)
        runtime = [*namespace, "--tmpfs", str(work / "build"), python]
        subprocess.run([*runtime, "-m", "pip", "check"], env=env, check=True)
        subprocess.run(
            [
                *runtime,
                "-c",
                PROBE,
                root,
                work / "build",
                os.readlink("/proc/self/ns/net"),
                json.dumps(modules),
            ],
            env=env,
            check=True,
        )
        for name in targets:
            if name not in web:
                checks.run_example(root, catalog[name], project, runtime, env)
        if host is not None:
            subprocess.run([*runtime, "verify.py"], env=env, check=True)
        print(f"Isolated checks passed: {targets}", flush=True)


def integration_host(root: Path, name: str, catalog: dict) -> tuple[Path, list[str]]:
    if not name.isidentifier():
        raise ValueError("expected a name under examples/")
    host = root / "examples" / name
    manifest = host / "components.txt"
    if host.parent.is_symlink() or host.is_symlink() or manifest.is_symlink():
        raise ValueError("integration host links are not supported")
    names = manifest.read_text(encoding="utf-8").split()
    if len(set(names)) < 2 or len(names) != len(set(names)):
        raise ValueError("integration requires at least two distinct components and no duplicates")
    if missing := set(names) - catalog.keys():
        raise ValueError(f"missing integration components: {sorted(missing)}")
    return host, names


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=checks.ROOT)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--component", help="all advertised methods for one ID")
    group.add_argument("--compatibility", action="store_true", help="one shared locked environment")
    group.add_argument("--integration", metavar="HOST", help="multi-component host in examples/")
    args = parser.parse_args()
    root = args.root.resolve()
    try:
        catalog = checks.checked_catalog(root, args.component)
        if not shutil.which("bwrap"):
            raise ValueError("Linux with bubblewrap (bwrap) is required")
        if args.compatibility or args.integration is not None:
            if args.compatibility:
                host, names = None, sorted(catalog)
                print(f"Shared constraints and default installs ({len(names)} components)")
            else:
                host, names = integration_host(root, args.integration, catalog)
            targets = {name: catalog[name]["integration"]["default"] for name in names}
            extras = checks.package_requirements(host / "requirements.txt") if host else None
            verify(
                root,
                catalog,
                targets,
                host=host,
                host_requirements=extras,
                locked=args.compatibility,
            )
            if args.compatibility:
                packages = {name: "package" for name in names if checks.react_web(catalog[name])}
                if packages:
                    verify(root, catalog, packages, locked=True)
            return

        for name in [args.component] if args.component else sorted(catalog):
            host = root / "examples" / f"{name}_consumer"
            for mode in ("package", "source_copy"):
                if mode in catalog[name]["integration"]:
                    print(f"Checking {name} ({mode})", flush=True)
                    verify(root, catalog, {name: mode}, host=host if host.exists() else None)
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        sys.exit(f"Portability or integration validation incomplete: {exc}")


if __name__ == "__main__":
    main()
