"""Stage a locked React consumer. Run only fixed tools, never npm or YAML scripts."""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import shutil
import subprocess
import tarfile
import xml.etree.ElementTree as ET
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


def web_ignore(directory, names):
    # A host or component can import checked-in assets from these directories.
    return checks.IGNORE(directory, names) - {"build", "dist"}


def original_packlist(base: Path, env: dict) -> set[str]:
    # Ask npm before applying the copy filters. Keep the checkout read-only and
    # do not run lifecycle scripts or access the network during file selection.
    result = subprocess.run(
        [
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
            "--tmpfs",
            env["TMPDIR"],
            "--chdir",
            base,
            *NPM,
            "--cache",
            env["TMPDIR"],
            "pack",
            "--offline",
            "--dry-run",
            "--json",
        ],
        env=env,
        check=True,
        text=True,
        stdout=subprocess.PIPE,
    )
    (package,) = json.loads(result.stdout)
    return {entry["path"] for entry in package["files"]}


def pack(base: Path, staging: Path, web: Path, manifest: dict, env: dict) -> dict:
    # Pack the component root, including the same README and ignore rules as a user.
    expected = original_packlist(base, env)
    source = staging / base.name
    destination = web / "archives" / base.name
    destination.mkdir(parents=True)
    checks.copy_tree(base, source, ignore=web_ignore)
    subprocess.run(
        [*NPM, "pack", "--offline", "--silent", "--pack-destination", destination],
        cwd=source,
        env=env,
        check=True,
    )
    (archive,) = destination.glob("*.tgz")
    with tarfile.open(archive, "r:gz") as tar:
        seen = set()
        for member in tar:
            path = Path(member.name).relative_to("package")
            if not member.isfile() or path in seen or ".." in path.parts:
                raise ValueError(f"invalid npm archive member: {path}")
            seen.add(path)
            if path.parts[0] == "src":
                checks.check_payload([path])
            elif path.as_posix().lower() not in {
                "package.json",
                "readme.md",
                "license",
                "license.md",
                "license.txt",
                "copying",
            }:
                raise ValueError(f"unexpected npm archive member: {path}")
            if tar.extractfile(member).read() != (base / path).read_bytes():
                raise ValueError(f"npm archive differs from {path}")
        if difference := expected ^ {path.as_posix() for path in seen}:
            raise ValueError(
                f"npm pack file list differs from component root: {sorted(difference)}"
            )
        required = {p.relative_to(base) for p in (base / "src").rglob("*") if p.is_file()}
        if missing := (required | {Path("package.json")}) - seen:
            raise ValueError(f"missing npm archive inputs: {sorted(map(str, missing))}")
    digest = base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode()
    return dict(
        version=manifest["version"],
        resolved=f"file:{archive.relative_to(web).as_posix()}",
        integrity=f"sha512-{digest}",
        peerDependencies=manifest["peerDependencies"],
        dependencies=manifest.get("dependencies", {}),
    )


def test_files(base: Path) -> set[str]:
    return {
        p.relative_to(base).as_posix()
        for p in (base / "tests").rglob("*")
        if p.is_file() and re.search(r"\.(?:test|spec)\.tsx?$", p.name)
    }


def verify_results(web: Path, expected: set[str]) -> None:
    report = web / "results.xml"
    try:
        suites = ET.parse(report).findall(".//testsuite")
    except (ET.ParseError, OSError) as exc:
        raise ValueError("Vitest did not produce a readable JUnit report") from exc
    executed = set()
    for suite in suites:
        file = suite.get("name")
        for index, case in enumerate(suite.findall("testcase"), 1):
            executed.add(file)
            for status in ("failure", "error", "skipped"):
                if case.find(status) is not None:
                    # Dynamic test names and assertion messages can contain input values.
                    raise ValueError(f"Vitest {status}: {file}, case {index}")
    if missing := expected - executed:
        raise ValueError(f"Vitest missing tests: {sorted(missing)}")
    checks.check_results(report)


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
    stage, web, tools = work / "build", work / "web", work / "tools"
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
            "api": {entry["name"]: entry["signature"] for entry in item["public_api"]},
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
            checks.copy_tree(base / "src", web / "copies" / key, ignore=web_ignore)
            aliases[name] = [f"./copies/{key}/index.ts"]
        checks.copy_tree(base / "examples", web / "examples" / key, ignore=web_ignore)
        entries[key] = (
            Path("examples") / key / Path(item["paths"]["example"]).relative_to("examples")
        ).as_posix()
        if tests:
            expected = test_files(base)
            # build/ and dist/ below tests/ can contain legitimate suites.
            shutil.copytree(
                base / "tests",
                web / "tests",
                symlinks=True,
                ignore=shutil.ignore_patterns(".git", ".env*", "node_modules"),
            )
            if any(p.is_symlink() for p in (web / "tests").rglob("*")):
                raise ValueError("symlink in React tests")
            if not expected or test_files(web) != expected:
                raise ValueError("React tests missing or not copied")

    if host is not None:
        checks.copy_tree(host, web / "consumer", ignore=web_ignore)
        entries["@host"] = "consumer/verify.tsx"
    consumer = dict(name="consumer", private=True, type="module", dependencies=dependencies)
    if tests:
        consumer["devDependencies"] = {
            k: v for k, v in manifest["devDependencies"].items() if k not in dependencies
        }
    # Project only the selected runtime and build types from the supplied lock.
    packages[""] = consumer
    write_json(web / "package.json", consumer)
    write_json(web / "package-lock.json", lock)
    install = [*namespace, "--bind", web, web, "--chdir", web]
    # Node and TypeScript normally walk up the tree looking for node_modules.
    for parent in web.parents:
        modules = parent / "node_modules"
        if modules.exists():
            install.extend(["--tmpfs", modules])
    subprocess.run(
        [*install, *NPM, "ci", "--offline", *([] if tests else ["--omit=dev"])], env=env, check=True
    )
    for dep in dependencies:
        installed_manifest = web / "node_modules" / dep / "package.json"
        actual = json.loads(installed_manifest.read_text(encoding="utf-8"))
        expected_version = packages[f"node_modules/{dep}"]["version"]
        if actual["name"] != dep or actual["version"] != expected_version:
            raise ValueError(f"{dep}: expected installed version {expected_version}")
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
    if (web / "archives").exists():
        shutil.rmtree(web / "archives")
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
    # The private /dev mount is fresh in each namespace. Keep Chrome's Unix
    # socket path short even when the user's temporary directory is deeply nested.
    scratch = Path("/dev") / work.name
    try:
        subprocess.run(
            [
                *runtime,
                "--dir",
                scratch,
                "--setenv",
                "TMPDIR",
                scratch,
                "node",
                tools / "browser.mjs",
            ],
            env=env,
            check=True,
            timeout=180 + 15 * len(entries),
        )
    except subprocess.CalledProcessError:
        if tests and (web / "results.xml").is_file():
            verify_results(web, expected)
        raise
    except subprocess.TimeoutExpired as exc:
        raise ValueError("React validation process timed out") from exc
    if host is not None:
        checks.copy_tree(web / "dist/host", work / "host/web/dist/host")
        (web / "node_modules").rename(work / "host/web/node_modules")
    if tests:
        verify_results(web, expected)
        print("Vitest passed", flush=True)
