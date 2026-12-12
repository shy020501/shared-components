"""Exercise the actual React starter in disposable, mixed catalogs."""

import json
import os
import shutil
import subprocess
import sys

import pytest
import yaml

from scripts.validate_registry import ROOT, load_catalog, registry_entry
from scripts.verify_components import IGNORE
from tests.test_validation import dump, fixture_component, index, invoke, write


@pytest.fixture(scope="module")
def npm_cache(tmp_path_factory):
    return os.environ.get("SC_NPM_CACHE") or str(tmp_path_factory.mktemp("npm-cache"))


@pytest.fixture
def candidate(tmp_path, npm_cache, monkeypatch):
    monkeypatch.setenv("SC_NPM_CACHE", npm_cache)
    base = tmp_path / "components/frontend/sample"
    shutil.copytree(ROOT / "templates/component/react", base, ignore=IGNORE)
    meta = yaml.safe_load((base / "component.yaml").read_text())
    poison = f"touch {tmp_path}/not-allowed"
    meta["verification"] = meta["usage"] = poison
    for mode in ["package", "source_copy"]:
        meta["integration"][mode]["install"] = poison
    dump(base / "component.yaml", meta)
    manifest = json.loads((base / "package.json").read_text())
    manifest["scripts"] = {"preinstall": "exit 55", "prepare": "exit 56", "test": "exit 57"}
    write(base / "package.json", json.dumps(manifest))
    index(tmp_path)
    return base, meta


def test_react_before_registration(tmp_path, candidate):
    base, item = candidate
    command = [
        sys.executable,
        ROOT / "scripts/validate_registry.py",
        tmp_path,
        "--component",
        "sample",
    ]
    entry = subprocess.check_output(command, text=True).split("\n", 1)[1]
    assert yaml.safe_load(entry) == [registry_entry(item)]
    for script in ["verify_components.py", "verify_portability.py"]:
        assert "missing from registry" in invoke(tmp_path, script, success=False)
        result = invoke(tmp_path, script, "--component", "sample")
        count = 2 if script == "verify_portability.py" else 1
        assert result.count("TypeScript passed") == result.count("bundle and Chromium") == count
        if count == 2:
            assert "sample (package)" in result and "sample (source_copy)" in result
        else:
            assert "Vitest passed" in result
    assert not (base / "node_modules").exists()


def test_mixed_repository_and_consumers(tmp_path, candidate):
    base, web = candidate
    python = fixture_component(tmp_path, "integer")
    index(tmp_path, web, python)
    for name in ("package.json", "package-lock.json"):
        shutil.copyfile(ROOT / name, tmp_path / name)
    write(tmp_path / "requirements-dev.txt", "")
    write(tmp_path / "tests/test_repo.py", "def test_root(): pass")
    write(
        base / "tests/test_never_collect.py", "raise AssertionError('unexpected root collection')"
    )
    result = invoke(tmp_path, "verify_components.py", "--repository")
    assert result.count("1 passed") == 2 and "Vitest passed" in result
    for flags in [(), ("--compatibility",)]:
        output = invoke(tmp_path, "verify_portability.py", *flags)
        assert "integer example 17" in output and "bundle and Chromium" in output
    host = tmp_path / "examples/pair"
    write(host / "components.txt", "integer\nsample\n")
    shutil.copyfile(base / "examples/basic.tsx", host / "verify.tsx")
    write(
        host / "verify.py",
        f"""from pathlib import Path
import integer
assert integer.value == 17
assert Path("web/dist/host/index.html").exists()
assert not Path({str(base)!r}).exists()
assert not Path("web/node_modules/vitest").exists()
print("mixed host passed")
""",
    )
    output = invoke(tmp_path, "verify_portability.py", "--integration", "pair")
    assert "verify.tsx: bundle and Chromium" in output and "mixed host passed" in output
    write(tmp_path / "tests/test_repo.py", "import pytest\ndef test_skip(): pytest.skip()")
    assert "skipped" in invoke(tmp_path, "verify_components.py", "--repository", success=False)


@pytest.mark.parametrize(
    ("path", "content", "diagnostic"),
    [
        ("src/dot.svg", None, "dot.svg"),
        (
            "examples/basic.tsx",
            'import {Counter} from "@shared-components/sample";'
            "export async function verify() { throw Error(Counter.name); }",
            "Chromium verify",
        ),
        (
            "tests/extra.test.tsx",
            'import {test} from "vitest"; test.skip("missing", () => {});',
            "skipped",
        ),
        ("src/index.ts", 'export { Counter } from "./Counter";', "CounterProps"),
        (
            "examples/basic.tsx",
            'export async function verify() { throw Error("bad") }',
            "public import",
        ),
    ],
)
def test_broken_consumer(tmp_path, candidate, path, content, diagnostic):
    base, _ = candidate
    if content is None:
        (base / path).unlink()
    else:
        write(base / path, content)
    output = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert diagnostic in output and "Isolated checks passed" not in output


def test_incompatible_host_peer(tmp_path, candidate):
    base, meta = candidate
    meta["dependencies"]["external"][0]["version"] = "^18.0.0"
    dump(base / "component.yaml", meta)
    for name in ("package.json", "package-lock.json"):
        data = json.loads((base / name).read_text())
        node = data if name == "package.json" else data["packages"][""]
        node["peerDependencies"]["react"] = "^18.0.0"
        write(base / name, json.dumps(data))
    result = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert "needs react ^18" in result or "ERESOLVE" in result


def test_registry_rejects_unsafe_or_stale_lock(tmp_path, candidate):
    base, _ = candidate
    lock = base / "package-lock.json"
    data = json.loads(lock.read_text())
    packages = data["packages"]
    packages["node_modules/other/node_modules/react"] = packages["node_modules/react"]
    write(lock, json.dumps(data))
    assert "duplicate React" in str(load_catalog(tmp_path, "sample")[1])
    assert "duplicate React" in invoke(
        tmp_path, "verify_portability.py", "--component", "sample", success=False
    )
    del packages["node_modules/other/node_modules/react"]
    packages["node_modules/react"]["resolved"] = "file:../local"
    write(lock, json.dumps(data))
    assert "invalid npm lock" in str(load_catalog(tmp_path, "sample")[1])
    packages[""]["version"] = "0.2.0"
    write(lock, json.dumps(data))
    assert "version mismatch" in str(load_catalog(tmp_path, "sample")[1])
    packages[""]["version"] = data["version"]
    data["name"] = "stale"
    write(lock, json.dumps(data))
    assert "name mismatch" in str(load_catalog(tmp_path, "sample")[1])
    lock.unlink()
    assert "package-lock.json" in str(load_catalog(tmp_path, "sample")[1])


def test_source_contract_and_peers(tmp_path, candidate):
    base, meta = candidate
    meta["dependencies"]["external"].pop()
    dump(base / "component.yaml", meta)
    assert "peerDependencies mismatch" in str(load_catalog(tmp_path, "sample")[1])
    meta["integration"]["source_copy"]["include"] = ["src/index.ts"]
    dump(base / "component.yaml", meta)
    assert "source_copy.include" in str(load_catalog(tmp_path, "sample")[1])


def test_root_collection_does_not_require_components(tmp_path):
    shutil.copyfile(ROOT / "pytest.ini", tmp_path / "pytest.ini")
    write(tmp_path / "tests/test_root.py", "def test_contract(): pass")
    write(tmp_path / "components/any/tests/test_component.py", "raise RuntimeError()")
    result = subprocess.check_output(
        [sys.executable, "-m", "pytest", "-q"], cwd=tmp_path, text=True
    )
    assert "1 passed" in result
