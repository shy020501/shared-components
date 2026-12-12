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
    # Keep both the host's sibling import and its nested web assets.
    write(host / "web/build/style.css.d.ts", "export {};")
    write(host / "verify.tsx", 'export { verify } from "./verify-counter";')
    write(
        host / "web/build/style.css",
        '.sc-counter { background-image: url("../dist/test icon.svg?v=1"); }',
    )
    (host / "web/dist").mkdir()
    shutil.copyfile(base / "src/dot.svg", host / "web/dist/test icon.svg")
    write(
        host / "verify-counter.tsx",
        (base / "examples/basic.tsx").read_text() + '\nimport "./web/build/style.css";',
    )
    write(
        host / "verify.py",
        f"""from pathlib import Path
import integer
assert integer.value == 17
assert Path("web/dist/host/index.html").exists()
assert not Path({str(base)!r}).exists()
assert Path("web/node_modules/react/package.json").is_file()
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


def test_only_types_in_public_api(tmp_path, candidate):
    base, item = candidate
    item["public_api"][0]["name"] = "CounterTheme"
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(entry, entry.read_text() + 'export type CounterTheme = "plain";\n')
    result = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert "public.ts" in result and "component" in result


def test_blocked_browser_thread_cannot_pass(tmp_path, candidate):
    base, _ = candidate
    example = base / "examples/basic.tsx"
    write(
        example,
        example.read_text().replace(
            "await image.decode();",
            """
      await image.decode();
      const end = performance.now() + 11000;
      while (performance.now() < end) {}
    """,
        ),
    )
    result = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert "verify() timed out" in result and "basic.tsx" in result


@pytest.mark.parametrize("long_path", [True, False])
def test_browser_paths(tmp_path, candidate, long_path, tmp_path_factory):
    base, _ = candidate
    env = dict(os.environ)
    if long_path:
        directory = tmp_path_factory.mktemp("ordinary-long-directory-name" * 3)
        env["TMPDIR"] = str(directory)
    else:
        (base / "src/dot.svg").rename(base / "src/dot icon.svg")
        css = base / "src/counter.css"
        write(css, css.read_text().replace("dot.svg", "dot icon.svg?v=1"))
    result = invoke(tmp_path, "verify_components.py", "--component", "sample", env=env)
    assert "bundle and Chromium" in result


def test_packing_uses_component_root(tmp_path, candidate):
    base, _ = candidate
    manifest = json.loads((base / "package.json").read_text())
    manifest["main"] = "tests/counter.test.tsx"
    write(base / "package.json", json.dumps(manifest))
    result = invoke(tmp_path, "verify_portability.py", "--component", "sample", success=False)
    assert "main" in result and "src/index.ts" in result


@pytest.mark.parametrize("filename", ["npm-shrinkwrap.json", ".npmrc"])
def test_no_other_npm_install_inputs(tmp_path, candidate, filename):
    base, _ = candidate
    write(base / filename, "{}" if filename.endswith("json") else "ignore-scripts=true")
    assert filename in str(load_catalog(tmp_path, "sample")[1])


@pytest.mark.parametrize("signature", ["resetCount(): void", "() => void"])
def test_callable_export_cannot_be_type_only(tmp_path, candidate, signature):
    base, item = candidate
    item["public_api"].append(
        dict(name="resetCount", signature=signature, description="Reset counter")
    )
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(entry, entry.read_text() + "export type resetCount = () => void;\n")
    result = invoke(tmp_path, "verify_portability.py", "--component", "sample", success=False)
    assert "resetCount" in result and "public.ts" in result


def test_no_declaration_only_runtime_export(tmp_path, candidate):
    base, item = candidate
    item["public_api"].append(
        dict(name="resetCount", signature="resetCount(): void", description="Reset counter")
    )
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(entry, entry.read_text() + "export declare function resetCount(): void;\n")
    result = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert "resetCount" in result and "matching export" in result


def test_no_ambient_type_input(tmp_path, candidate, tmp_path_factory):
    base, _ = candidate
    external = tmp_path_factory.mktemp("outside") / "ambient.d.ts"
    write(external, "export type External = string;")
    entry = base / "src/index.ts"
    write(
        entry, entry.read_text() + f'export type {{ External }} from "{external.parent}/ambient";\n'
    )
    result = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert "TypeScript input outside consumer" in result


def test_no_local_npm_dependency_as_external(tmp_path, candidate):
    base, item = candidate
    other = base.parent / "second"
    shutil.copytree(base, other)
    second = yaml.safe_load((other / "component.yaml").read_text())
    second["id"] = "second"
    local = "@shared-components/second"
    second["integration"]["package"]["name"] = local
    dump(other / "component.yaml", second)
    for name in ("package.json", "package-lock.json"):
        path = other / name
        write(path, path.read_text().replace("@shared-components/sample", local))
    index(tmp_path, item, second)
    assert not load_catalog(tmp_path)[1]
    item["dependencies"]["external"].append(dict(ecosystem="npm", name=local, version="0.1.0"))
    dump(base / "component.yaml", item)
    for name in ("package.json", "package-lock.json"):
        path = base / name
        data = json.loads(path.read_text())
        node = data if name == "package.json" else data["packages"][""]
        node["dependencies"] = {local: "0.1.0"}
        if "packages" in data:
            data["packages"]["node_modules/" + local] = dict(
                data["packages"]["node_modules/react"], version="0.1.0"
            )
        write(path, json.dumps(data))
    for selection in (None, "sample"):
        assert "local npm" in str(load_catalog(tmp_path, selection)[1])


def test_single_web_consumer_imports_relative_module(tmp_path, candidate):
    base, _ = candidate
    item = yaml.safe_load((base / "component.yaml").read_text())
    item["public_api"].extend(
        [
            dict(name="Color", signature="type Color = string", description="Color token"),
            dict(name="resetCount", signature="() => void", description="Reset counter"),
        ]
    )
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(
        entry, entry.read_text() + "export type Color = string; export const resetCount = () => {};"
    )
    host = tmp_path / "examples/sample_consumer"
    write(host / "expected.ts", 'export const expected = "Count 1";')
    write(
        host / "verify.tsx",
        'import {expected} from "./expected";\n'
        + (base / "examples/basic.tsx").read_text().replace('"Count 1"', "expected"),
    )
    result = invoke(tmp_path, "verify_portability.py", "--component", "sample")
    assert result.count("verify.tsx: bundle and Chromium") == 2


@pytest.mark.parametrize("directory", ["build", "dist", "unit"])
def test_vitest_reports_each_failed_file(tmp_path, candidate, directory):
    base, _ = candidate
    file = f"tests/{directory}/regression.test.ts"
    write(
        base / file, 'import {test} from "vitest";test("regression",()=>{throw Error("omit-body")})'
    )
    output = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert file in output and "case 1" in output and "omit-body" not in output


def test_transitive_types_are_not_direct_dependencies(tmp_path, candidate):
    base, _ = candidate
    entry = base / "src/index.ts"
    write(entry, entry.read_text() + 'export type {Properties} from "csstype";\n')
    output = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert "undeclared dependency csstype" in output


@pytest.mark.parametrize("script", ["verify_components.py", "verify_portability.py"])
@pytest.mark.parametrize("keep_counter", [False, True])
def test_declared_component_needs_runtime_value(tmp_path, candidate, script, keep_counter):
    base, item = candidate
    if not keep_counter:
        item["public_api"].pop(0)
    item["public_api"].append(
        dict(name="Badge", signature="Badge: React.FC<CounterProps>", description="Preview")
    )
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(
        entry,
        entry.read_text()
        + 'export declare const Badge: import("react").FC<import("./Counter").CounterProps>;\n',
    )
    output = invoke(tmp_path, script, "--component", "sample", success=False)
    assert "matching export" in output and "Badge" in output


def test_relative_root_type_and_real_component(tmp_path, candidate):
    base, item = candidate
    item["public_api"][0]["signature"] = "React.FC<CounterProps>"
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(
        entry,
        entry.read_text().replace("Counter, type CounterProps", "Counter")
        + "export type CounterProps = { label: string };\n",
    )
    implementation = base / "src/Counter.tsx"
    write(
        implementation,
        implementation.read_text().replace(
            "export type CounterProps = { label: string };",
            'import type { CounterProps } from ".";',
        ),
    )
    result = invoke(tmp_path, "verify_portability.py", "--component", "sample")
    assert result.count("bundle and Chromium") == 2


@pytest.mark.parametrize("field", ["browser", "directories"])
def test_reject_extra_pack_entry(tmp_path, candidate, field):
    base, _ = candidate
    path = base / "package.json"
    manifest = json.loads(path.read_text())
    manifest[field] = {"bin": "build"} if field == "directories" else "build/example.js"
    write(path, json.dumps(manifest))
    write(base / "build/example.js", "export const example = true;")
    assert field in str(load_catalog(tmp_path, "sample")[1])


def test_nested_source_assets_are_preserved(tmp_path, candidate):
    base, _ = candidate
    (base / "src/dist").mkdir()
    (base / "src/dot.svg").rename(base / "src/dist/dot.svg")
    style = base / "src/counter.css"
    write(style, style.read_text().replace("dot.svg", "dist/dot.svg"))
    result = invoke(tmp_path, "verify_portability.py", "--component", "sample")
    assert result.count("bundle and Chromium") == 2


def test_original_packlist_must_match_archive(tmp_path, candidate):
    base, _ = candidate
    write(base / "README.pyc", "Not a deliverable")
    output = invoke(tmp_path, "verify_portability.py", "--component", "sample", success=False)
    assert "README.pyc" in output and "npm pack" in output


@pytest.mark.parametrize("script", ["verify_components.py", "verify_portability.py"])
def test_component_reexport_must_be_a_value(tmp_path, candidate, script):
    base, item = candidate
    item["public_api"].append(
        dict(name="Badge", signature="Badge: React.FC<CounterProps>", description="Preview")
    )
    dump(base / "component.yaml", item)
    write(
        base / "src/Badge.tsx",
        'import type { CounterProps } from "./Counter";\n'
        "export const Badge: React.FC<CounterProps> = ({label}) => <span>{label}</span>;",
    )
    entry = base / "src/index.ts"
    original = entry.read_text()
    # The example still uses only Counter. Check Badge independently.
    write(entry, original + 'export type { Badge } from "./Badge";\n')
    output = invoke(tmp_path, script, "--component", "sample", success=False)
    assert "public.ts" in output and "Badge" in output and "TS1362" in output
    write(entry, original + 'export { Badge } from "./Badge";\n')
    result = invoke(tmp_path, script, "--component", "sample")
    assert result.count("bundle and Chromium") == (2 if script == "verify_portability.py" else 1)


@pytest.mark.parametrize(
    ("name", "signature", "declaration"),
    [
        ("Badge", "Badge", "export const Badge = 42;"),
        ("useLabel", "label helper", "export type useLabel = string;"),
        ("Color", "type Color = string", 'export const Color = "red";'),
        ("Token", "interface Token", "export const Token = {};"),
        ("_value", "helper", "export const _value = 1;"),
    ],
)
def test_each_documented_export_has_the_required_kind(
    tmp_path, candidate, name, signature, declaration
):
    base, item = candidate
    item["public_api"].append(dict(name=name, signature=signature, description="Auxiliary API"))
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(entry, entry.read_text() + declaration)
    output = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert name in output and "bundle and Chromium" not in output


@pytest.mark.parametrize("script", ["verify_components.py", "verify_portability.py"])
@pytest.mark.parametrize(
    ("name", "signature", "declaration", "reexport", "diagnostic"),
    [
        (
            "LabelProps",
            "{ label: string }",
            'export const Label = { label: "Count" };',
            'export type { Label as LabelProps } from "./public";',
            "LabelProps must resolve to a type declaration",
        ),
        (
            "renderLabel",
            "renderLabel(): string",
            'import { Component } from "react";\n'
            'export class Label extends Component { render() { return "Count"; } }',
            'export { Label as renderLabel } from "./public";',
            "renderLabel must have a call signature",
        ),
    ],
)
def test_public_export_resolves_to_usable_type_or_function(
    tmp_path, candidate, script, name, signature, declaration, reexport, diagnostic
):
    base, item = candidate
    item["public_api"].append(dict(name=name, signature=signature, description="Label API"))
    dump(base / "component.yaml", item)
    write(base / "src/Label.ts", declaration)
    write(base / "src/public.ts", 'export { Label } from "./Label";')
    entry = base / "src/index.ts"
    write(entry, entry.read_text() + reexport)

    # Counter still works by itself. The promised export must be checked even
    # though the example doesn't use it. The two CLIs exercise copy and package.
    result = invoke(tmp_path, script, "--component", "sample", success=False)
    assert diagnostic in result and "TypeScript validation failed" in result
    assert "bundle and Chromium" not in result
    if script == "verify_portability.py":
        assert "sample (package)" in result


def test_generic_component_and_auxiliary_exports(tmp_path, candidate):
    base, item = candidate
    for name, signature in [
        ("ListProps", "{ values: T[] }"),
        ("List", "List<T>(props: ListProps<T>)"),
        ("Handler", "type Handler<T> = (value: T) => void"),
        ("Token", "interface Token<T>"),
        ("Preview", "Preview(props: CounterProps)"),
        ("readLabel", "readLabel<T>(label: T): T"),
        ("defaultLabel", "initial text"),
    ]:
        item["public_api"].append(dict(name=name, signature=signature, description="List API"))
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(
        base / "src/List.ts",
        """import { Component } from "react";
import type { CounterProps } from "./Counter";
export interface Items<T extends string> { values: T[] }
export function List<T extends string>(props: Items<T>) { return String(props.values.length); }
export type Handler<T> = (value: T) => void;
export interface Token<T> { value: T }
export class Preview extends Component<CounterProps> {
  render() { return this.props.label; }
}
export const defaultLabel = "default";
export function readLabel<T extends string>(label: T) { return label; }
""",
    )
    write(base / "src/public.ts", 'export * from "./List";')
    write(
        entry,
        entry.read_text()
        + """
export {
  List, Preview, readLabel, defaultLabel, type Items as ListProps, type Handler, type Token,
} from "./public";
""",
    )
    example = base / "examples/basic.tsx"
    write(
        example,
        example.read_text()
        .replace(
            "Counter, type CounterProps",
            "Counter, List, Preview, readLabel, defaultLabel, "
            "type CounterProps, type ListProps, type Handler, type Token",
        )
        .replace(
            '  const props: CounterProps = { label: "Count" };',
            """  const token: Token<string> = { value: readLabel("Count") };
  const list: ListProps<string> = { values: [readLabel(defaultLabel)] };
  const checkLabel: Handler<string> = value => {
    if (value !== "Count") throw Error("label");
  };
  checkLabel(token.value);
  const props: CounterProps = { label: token.value };""",
        )
        .replace(
            "root.render(<Counter {...props} />)",
            "root.render(<><Counter {...props} /><List {...list} /><Preview {...props} /></>)",
        ),
    )
    result = invoke(tmp_path, "verify_portability.py", "--component", "sample")
    assert result.count("bundle and Chromium") == 2


def test_helper_is_not_a_documented_component(tmp_path, candidate):
    base, item = candidate
    item["public_api"][0]["name"] = "renderCounter"
    dump(base / "component.yaml", item)
    entry = base / "src/index.ts"
    write(entry, entry.read_text() + 'export { Counter as renderCounter } from "./Counter";')
    output = invoke(tmp_path, "verify_components.py", "--component", "sample", success=False)
    assert "missing documented React component" in output


def test_shared_react_packages_and_copies(tmp_path, candidate):
    base, item = candidate
    other = shutil.copytree(base, base.with_name("second"))
    for name in ("package.json", "package-lock.json", "component.yaml", "examples/basic.tsx"):
        path = other / name
        write(path, path.read_text().replace("sample", "second"))
    index(tmp_path, item, yaml.safe_load((other / "component.yaml").read_text()))
    for name in ("package.json", "package-lock.json"):
        shutil.copyfile(ROOT / name, tmp_path / name)
    output = invoke(tmp_path, "verify_portability.py", "--compatibility")
    assert output.count("TypeScript passed") == 2
    for name in ("sample", "second"):
        assert output.count(f"{name}/basic.tsx: bundle and Chromium") == 2
        assert f"'{name}': 'package'" in output and f"'{name}': 'source_copy'" in output


def test_template_preserves_host_stylesheet_diagnostics(tmp_path, candidate):
    base, _ = candidate
    example = base / "examples/basic.tsx"
    write(example, example.read_text() + '\nimport "./missing-host.css";\n')
    index(tmp_path, candidate[1])
    for name in ("package.json", "package-lock.json"):
        shutil.copyfile(ROOT / name, tmp_path / name)
    for flags in [("--component", "sample"), ("--compatibility",)]:
        output = invoke(tmp_path, "verify_portability.py", *flags, success=False)
        assert "TS2882" in output and "missing-host.css" in output


def test_pack_keeps_same_filenames_separate(tmp_path, candidate):
    from scripts.verify_frontend import pack

    base, _ = candidate
    other = shutil.copytree(base, base.with_name("other"))
    write(other / "README.md", "Second package with the same npm filename")
    web = tmp_path / "web"
    web.mkdir()
    env = dict(os.environ, TMPDIR=str(web), HOME=str(web), npm_config_userconfig=os.devnull)
    manifest = json.loads((base / "package.json").read_text())
    first = pack(base, tmp_path / "stage", web, manifest, env)
    path = web / first["resolved"].removeprefix("file:")
    original = path.read_bytes()
    second = pack(other, tmp_path / "stage", web, manifest, env)
    target = web / second["resolved"].removeprefix("file:")
    assert path.name == target.name and path != target
    assert path.read_bytes() == original != target.read_bytes()
    assert first["integrity"] != second["integrity"]


def test_shared_install_rejects_version_different_from_lock(tmp_path, candidate):
    _, item = candidate
    index(tmp_path, item)
    for name in ("package.json", "package-lock.json"):
        data = json.loads((ROOT / name).read_text())
        root = data if name == "package.json" else data["packages"][""]
        root["dependencies"]["@types/react-dom"] = "19.3.99"
        if "packages" in data:
            # Leave the URL and integrity pointing at the real, different tarball.
            data["packages"]["node_modules/@types/react-dom"]["version"] = "19.3.99"
        write(tmp_path / name, json.dumps(data))
    output = invoke(tmp_path, "verify_portability.py", "--compatibility", success=False)
    assert "@types/react-dom: expected installed version 19.3.99" in output
