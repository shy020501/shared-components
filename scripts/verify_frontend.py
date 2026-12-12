"""Stage a locked React consumer. Run only fixed tools, never npm or YAML scripts."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import TYPE_CHECKING

if TYPE_CHECKING or __package__:
    from scripts import verify_components as checks
    from scripts.validate_registry import ROOT, npm_inputs, registry_entry
else:
    import verify_components as checks
    from validate_registry import ROOT, npm_inputs, registry_entry

HOST = ("react", "react-dom", "@types/react", "@types/react-dom")
NPM = [
    "npm",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--strict-peer-deps",
    "--engine-strict",
    "--logs-max=0",
]


def write_json(path: Path, value: dict) -> None:
    path.write_text(json.dumps(value), encoding="utf-8")


def stage_inputs(source: Path, directory: Path, env: dict, *, production=False) -> tuple:
    manifest, lock = npm_inputs(source)
    directory.mkdir()
    write_json(directory / "package.json", manifest)
    write_json(directory / "package-lock.json", lock)
    # Only fetch the locked inputs here, before exposing any source files.
    subprocess.run(
        [*NPM, "ci", "--prefer-offline", *(["--omit=dev"] if production else [])],
        cwd=directory,
        env=env,
        check=True,
    )
    return manifest, lock


def pack(base: Path, staging: Path, web: Path, manifest: dict, env: dict) -> dict:
    staging.mkdir()
    write_json(staging / "package.json", manifest)
    checks.copy_tree(base / "src", staging / "src")
    subprocess.run([*NPM, "pack", "--offline", "--silent"], cwd=staging, env=env, check=True)
    (archive,) = staging.glob("*.tgz")
    archive = archive.rename(web / archive.name)
    digest = base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()
    return dict(
        version=manifest["version"],
        resolved=f"file:{archive.name}",
        integrity=f"sha512-{digest}",
        peerDependencies=manifest["peerDependencies"],
        dependencies=manifest.get("dependencies", {}),
    )


def verify(
    root: Path,
    catalog: dict,
    targets: dict,
    work: Path,
    namespace: list,
    *,
    tests: bool,
    locked: bool,
    host: Path | None,
) -> None:
    stage, web, tools = work / "build", work / "host/web", work / "tools"
    web.mkdir()
    browser = os.environ.get("CHROMIUM_PATH") or next(
        (
            p
            for name in ("chromium", "chromium-browser", "google-chrome")
            if (p := shutil.which(name))
        ),
        None,
    )
    if not browser:
        raise ValueError("Chromium required (set CHROMIUM_PATH)")
    env = {
        "PATH": os.environ.get("PATH", os.defpath),
        "HOME": str(web),
        "TMPDIR": str(web),
        "npm_config_cache": os.environ.get("SC_NPM_CACHE", str(stage / "cache")),
        "npm_config_userconfig": os.devnull,
        "npm_config_globalconfig": str(stage / "empty.npmrc"),
        "GOMAXPROCS": "2",
        "RAYON_NUM_THREADS": "2",
    }
    bases = {key: root / registry_entry(catalog[key])["path"] for key in targets}
    shared = locked or host is not None and (host / "components.txt").is_file()
    source = root if shared else next(iter(bases.values()))
    manifest, lock = stage_inputs(source, stage / "inputs", env, production=shared)
    stage_inputs(ROOT, tools, env)
    shutil.copyfile(ROOT / "scripts/browser.mjs", tools / "browser.mjs")
    packages = lock["packages"]
    dependencies = {}
    entries = {}
    aliases = {}
    contracts = {}
    for key in HOST:
        if key not in manifest.get("dependencies" if shared else "devDependencies", {}):
            raise ValueError(f"{source}: missing host dependency {key}")
        dependencies[key] = packages[f"node_modules/{key}"]["version"]

    for key, base in bases.items():
        item = catalog[key]
        package, _ = npm_inputs(base)
        name = package["name"]
        if name in contracts:
            raise ValueError(f"duplicate npm package {name}")
        contracts[name] = {
            "id": key,
            "node": item["runtime"]["node"],
            "api": [entry["name"] for entry in item["public_api"]],
            "dependencies": {**package["peerDependencies"], **package.get("dependencies", {})},
        }
        for dep in package.get("dependencies", {}):
            if dep not in manifest.get("dependencies", {}):
                raise ValueError(f"{source}: missing shared npm dependency {dep} for {name}")
            dependencies[dep] = packages[f"node_modules/{dep}"]["version"]
        payload = [p.relative_to(base) for p in (base / "src").rglob("*")]
        checks.check_payload(payload)
        if any(
            p.name in {".npmrc", "package.json", "package-lock.json", ".npmignore"}
            or p.suffix in {".key", ".pem"}
            or "node_modules" in p.parts
            for p in payload
        ):
            raise ValueError(f"{key}: private or development file in src")
        if targets[key] == "package":
            local = pack(base, stage / "package", web, package, env)
            packages[f"node_modules/{name}"] = local
            dependencies[name] = local["resolved"]
        else:
            checks.copy_tree(base / "src", web / "copies" / key)
            aliases[name] = [f"./copies/{key}/index.ts"]
        checks.copy_tree(base / "examples", web / "examples" / key)
        entries[key] = (
            Path("examples") / key / Path(item["paths"]["example"]).relative_to("examples")
        ).as_posix()
        if tests:
            checks.copy_tree(base / "tests", web / "tests")

    if host is not None:
        shutil.copyfile(work / "host/verify.tsx", web / "verify.tsx")
        entries["@host"] = "verify.tsx"
    consumer = dict(name="consumer", private=True, type="module", dependencies=dependencies)
    if tests:
        consumer["devDependencies"] = {
            k: v for k, v in manifest["devDependencies"].items() if k not in dependencies
        }
    # Project only the selected runtime and build types from the supplied lock.
    packages[""] = consumer
    write_json(web / "package.json", consumer)
    write_json(web / "package-lock.json", lock)
    install = [*namespace, "--chdir", web]
    # Node and TypeScript normally walk up the tree looking for node_modules.
    for parent in web.parents:
        modules = parent / "node_modules"
        if modules.exists():
            install.extend(["--tmpfs", modules])
    subprocess.run(
        [*install, *NPM, "ci", "--offline", *([] if tests else ["--omit=dev"])], env=env, check=True
    )
    for name, contract in contracts.items():
        if name not in aliases:
            original = bases[contract["id"]] / "src"
            installed = web / "node_modules" / name / "src"
            for file in original.rglob("*"):
                if (
                    file.is_file()
                    and (installed / file.relative_to(original)).read_bytes() != file.read_bytes()
                ):
                    raise ValueError(f"{name}: packed source differs from {file}")
    for archive in web.glob("*.tgz"):
        archive.unlink()
    runtime = [*install, "--tmpfs", stage]
    subprocess.run(
        [*runtime, *NPM, "ls", "--offline", "--all", "--silent"],
        env=env,
        stdout=subprocess.DEVNULL,
        check=True,
    )
    write_json(
        web / "contract.json",
        dict(
            aliases=aliases,
            entries=entries,
            contracts=contracts,
            root=str(root),
            build=str(stage),
            network=os.readlink("/proc/self/ns/net"),
            browser=browser,
            tests=tests,
        ),
    )
    subprocess.run([*runtime, "node", tools / "browser.mjs"], env=env, check=True)
    if tests:
        checks.check_results(web / "results.xml")
        print("Vitest passed", flush=True)
