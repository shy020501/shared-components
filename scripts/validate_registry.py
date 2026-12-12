"""Validate a catalog offline. Never import a component or run commands from YAML."""

from __future__ import annotations

import argparse
import json
import re
import sys
from graphlib import CycleError, TopologicalSorter
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator
from packaging.requirements import Requirement
from packaging.specifiers import SpecifierSet
from packaging.utils import canonicalize_name

if sys.version_info >= (3, 11):
    import tomllib
else:
    import tomli as tomllib

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = json.loads((ROOT / "schemas/catalog.schema.json").read_text(encoding="utf-8"))
INDEX_FIELDS = SCHEMA["$defs"]["indexFields"]["required"]


class CatalogLoader(yaml.SafeLoader):
    """Fail on ambiguous keys and aliases instead of silently rewriting metadata."""

    def compose_node(self, parent, index):
        event = self.peek_event()
        if event.anchor is not None:
            raise ValueError(f"line {event.start_mark.line + 1}: YAML anchors/aliases forbidden")
        if event.tag is not None:
            raise ValueError(f"line {event.start_mark.line + 1}: explicit YAML tags forbidden")
        return super().compose_node(parent, index)

    def construct_mapping(self, node, deep=False):
        keys = set()
        for key, _ in node.value:
            line = key.start_mark.line + 1
            if key.tag != "tag:yaml.org,2002:str":
                raise ValueError(f"line {line}: expected a string key")
            if key.value in keys:
                raise ValueError(f"line {line}: duplicate key {key.value!r}")
            keys.add(key.value)
        return super().construct_mapping(node, deep)


def read_document(path: Path, kind: str, errors: list[str]) -> dict | None:
    if path.is_symlink():
        errors.append(f"{path}: symbolic link forbidden")
        return None
    if not path.is_file():
        errors.append(f"{path}: expected a regular file")
        return None
    try:
        data = yaml.load(path.read_text(encoding="utf-8"), Loader=CatalogLoader)
    except (OSError, ValueError, yaml.YAMLError, RecursionError) as exc:
        errors.append(f"{path}: {exc}")
        return None

    validator = Draft202012Validator({"$defs": SCHEMA["$defs"], "$ref": f"#/$defs/{kind}"})
    issues = list(validator.iter_errors(data))
    for issue in issues:
        errors.append(f"{path} {issue.json_path}: {issue.message}")
    return None if issues else data


def component_dirs(root: Path, errors: list[str]):
    base = root / "components"
    if base.is_symlink():
        errors.append(f"{base}: symbolic link forbidden")
        return
    if not base.is_dir():
        errors.append(f"{base}: expected a real directory")
        return
    for category in sorted(base.iterdir()):
        if category.is_symlink():
            errors.append(f"{category}: symbolic link forbidden")
        elif category.name == "component.yaml":
            errors.append(f"{category}: expected components/<category>/<id>/component.yaml")
        elif category.is_dir() and not category.name.startswith("."):
            for directory in sorted(category.iterdir()):
                if directory.is_symlink():
                    errors.append(f"{directory}: symbolic link forbidden")
                elif directory.name == "component.yaml":
                    errors.append(
                        f"{directory}: expected components/<category>/<id>/component.yaml"
                    )
                elif directory.is_dir() and not directory.name.startswith("."):
                    yield directory


def check_path(base: Path, relative: str, kind: str, errors: list[str]) -> bool:
    # The schema restricts path segments. Check every ancestor before touching a target.
    path = base
    for part in relative.split("/"):
        path = path / part
        if path.is_symlink():
            errors.append(f"{path}: symbolic link forbidden")
            return False
    if kind != "directory" and path.is_file() and path.stat().st_size:
        return True
    if kind != "file" and path.is_dir():
        populated = False
        for child in path.rglob("*"):
            if child.is_symlink():
                errors.append(f"{child}: symbolic link forbidden")
                return False
            parts = child.relative_to(path).parts
            if any(p.startswith(".") or p == "__pycache__" for p in parts):
                continue
            if child.is_file() and child.stat().st_size:
                populated = True
        if populated:
            return True
    errors.append(f"{path}: expected non-empty {kind}")
    return False


def check_dependencies(catalog: dict, errors: list[str]) -> None:
    # A local distribution must be represented by an edge in the component graph.
    distributions: dict[str, str] = {}
    for name, component in catalog.items():
        package = component["integration"].get("package", {})
        if package.get("manifest") != "pyproject.toml":
            continue
        try:
            key = canonicalize_name(package["name"], validate=True)
        except ValueError as exc:
            errors.append(f"{name}: invalid Python distribution name: {exc}")
            continue
        if key in distributions:
            errors.append(f"{name}: duplicate Python distribution {key} with {distributions[key]}")
        distributions[key] = name

    graph: dict[str, set[str]] = {}
    for name, component in catalog.items():
        graph[name] = set()
        for external in component["dependencies"]["external"]:
            if external["ecosystem"] == "pypi":
                local = distributions.get(canonicalize_name(external["name"]))
                if local:
                    errors.append(f"{name}: declare {local} in dependencies.components")
        for dependency in component["dependencies"]["components"]:
            target = dependency["id"]
            if name == target:
                errors.append(f"{name}: self dependency")
            elif target in graph[name]:
                errors.append(f"{name}: duplicate component dependency {target}")
            elif target not in catalog:
                errors.append(f"{name}: unknown component dependency {target}")
            elif dependency["version"] != catalog[target]["version"]:
                errors.append(f"{name}: component dependency {target} version mismatch")
            graph[name].add(target)
    try:
        TopologicalSorter(graph).prepare()
    except CycleError as exc:
        errors.append("dependency cycle: " + " -> ".join(exc.args[1]))


def python_requirements(component: dict, catalog: dict) -> set[Requirement]:
    expected = set()
    for dep in component["dependencies"]["external"]:
        if dep["ecosystem"] == "pypi":
            constraint = SpecifierSet(dep["version"])
            marker = f"; {dep['marker']}" if "marker" in dep else ""
            expected.add(Requirement(f"{dep['name']}{constraint}{marker}"))
    for dep in component["dependencies"]["components"]:
        target = catalog.get(dep["id"], {}).get("integration", {}).get("package")
        if target and target["manifest"] == "pyproject.toml":
            expected.add(Requirement(f"{target['name']}=={dep['version']}"))
    return expected


def check_python_package(path: Path, component: dict, expected: set[Requirement]) -> None:
    project = tomllib.loads(path.read_text(encoding="utf-8")).get("project")
    if not isinstance(project, dict):
        raise ValueError("missing [project]")
    if project.get("name") != component["integration"]["package"]["name"]:
        raise ValueError("project.name mismatch")
    if project.get("version") != component["version"]:
        raise ValueError("project.version mismatch")
    python = component["runtime"].get("python")
    if not python or project.get("requires-python") != python:
        raise ValueError("project.requires-python mismatch")
    SpecifierSet(python)
    dependencies = project.get("dependencies", [])
    if not isinstance(dependencies, list) or not all(isinstance(d, str) for d in dependencies):
        raise ValueError("expected project.dependencies to be an array of strings")
    if "dependencies" in project.get("dynamic", []):
        raise ValueError("project.dependencies must be static")
    if len(dependencies) != len(expected) or set(map(Requirement, dependencies)) != expected:
        raise ValueError("project.dependencies mismatch")


def react_web(item: dict) -> bool:
    return (
        item["languages"] == ["TypeScript"]
        and item["frameworks"] == ["React"]
        and item["integration"].get("package", {}).get("manifest") == "package.json"
    )


def dependency_ranges(package: dict, field: str) -> dict:
    dependencies = package.get(field, {})
    if not isinstance(dependencies, dict):
        raise ValueError(f"invalid npm {field}")
    for name, version in dependencies.items():
        if (
            not re.fullmatch(r"(?:@[\w.-]+/)?[a-zA-Z0-9][\w.-]*", name)
            or not isinstance(version, str)
            or not re.fullmatch(r"[a-zA-Z0-9.*~^<>=| +_-]+", version)
        ):
            raise ValueError(f"invalid npm {field} entry")
    return dependencies


def npm_inputs(base: Path) -> tuple[dict, dict]:
    """Only public, integrity-pinned registry packages. Never accept local links or git."""

    def read(name):
        path = base / name
        if path.is_symlink():
            raise ValueError(f"{path}: symbolic link forbidden")
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError(f"{path}: expected object")
        return data

    for name in ("npm-shrinkwrap.json", ".npmrc"):
        if (base / name).exists() or (base / name).is_symlink():
            raise ValueError(f"{base}: unsupported npm input {name}")
    manifest, lock = read("package.json"), read("package-lock.json")
    if manifest.keys() & {
        "workspaces",
        "overrides",
        "optionalDependencies",
        "bundledDependencies",
        "bundleDependencies",
        "peerDependenciesMeta",
        "bin",
    }:
        raise ValueError(f"{base}: unsupported npm dependency or executable options")
    packages = lock.get("packages")
    if lock.get("lockfileVersion") != 3 or not isinstance(packages, dict):
        raise ValueError(f"{base}: expected package-lock.json v3")
    for key in ("name", "version"):
        if lock.get(key) != manifest.get(key):
            raise ValueError(f"{base}: package-lock.json {key} mismatch")
    fields = ("name", "version", "engines", "dependencies", "peerDependencies", "devDependencies")
    for key in fields:
        if not isinstance(packages.get(""), dict) or packages[""].get(key) != manifest.get(key):
            raise ValueError(f"{base}: package-lock.json {key} mismatch")
    for field in ("dependencies", "peerDependencies", "devDependencies"):
        for name, version in dependency_ranges(manifest, field).items():
            if name.startswith("@shared-components/"):
                raise ValueError(f"{base}: cannot use local npm component {name} as external")
            entry = packages.get(f"node_modules/{name}")
            if not isinstance(entry, dict):
                raise ValueError(f"{base}: missing lock entry for {name}")
            if field == "devDependencies" and entry.get("version") != version:
                raise ValueError(f"{base}: pin devDependency {name} exactly")
    for path, entry in packages.items():
        if not path:
            continue
        if (
            not isinstance(entry, dict)
            or not re.fullmatch(
                r"(?:node_modules/(?:@[\w.-]+/)?[\w.-]+/)*node_modules/(?:@[\w.-]+/)?[\w.-]+", path
            )
            or any(part in {".", ".."} for part in path.split("/"))
            or entry.get("link")
            or not isinstance(entry.get("version"), str)
            or not re.fullmatch(
                r"https://registry\.npmjs\.org/[\w@./+-]+\.tgz", str(entry.get("resolved"))
            )
            or not re.fullmatch(r"sha512-[a-zA-Z0-9+/]{86}==", str(entry.get("integrity")))
        ):
            raise ValueError(f"{base}: invalid npm lock entry {path}")
        for field in ("dependencies", "peerDependencies", "optionalDependencies"):
            dependency_ranges(entry, field)
        if path.count("node_modules/") > 1 and path.split("/")[-1] in {"react", "react-dom"}:
            raise ValueError(f"{base}: duplicate React installation {path}")
    return manifest, lock


def check_react_package(base: Path, item: dict) -> None:
    manifest, _ = npm_inputs(base)
    for field in ("browser", "directories"):
        if field in manifest:
            raise ValueError(f"unsupported package.json {field}: use the single src/index.ts entry")
    if manifest.get("main", "./src/index.ts") not in {"./src/index.ts", "src/index.ts"}:
        raise ValueError("package.json main must point to src/index.ts")
    integration = item["integration"]
    name = "@shared-components/" + item["id"].replace("_", "-")
    if integration["package"]["name"] != name or integration["default"] != "source_copy":
        raise ValueError(f"expected package {name} and source_copy default")
    if integration["source_copy"]["include"] != ["src"]:
        raise ValueError("source_copy.include must be [src] including assets")
    node = item["runtime"].get("node")
    if not node or not item["paths"]["example"].endswith(".tsx"):
        raise ValueError("expected runtime.node and .tsx example")
    expected = dict(
        name=name,
        version=item["version"],
        type="module",
        exports="./src/index.ts",
        files=["src"],
        engines={"node": node},
    )
    for key, value in expected.items():
        if manifest.get(key) != value:
            raise ValueError(f"package.json {key} mismatch")
    if item["dependencies"]["components"]:
        raise ValueError("direct React component dependencies are unsupported")
    external = {}
    for dep in item["dependencies"]["external"]:
        if dep["ecosystem"] != "npm" or "marker" in dep:
            raise ValueError("expected npm dependencies without markers")
        external[dep["name"]] = dep["version"]
    peers = {key: external.pop(key, None) for key in ("react", "react-dom")}
    if not all(peers.values()) or manifest.get("peerDependencies") != peers:
        raise ValueError("react and react-dom peerDependencies mismatch")
    if manifest.get("dependencies", {}) != external:
        raise ValueError("package.json dependencies mismatch")


def check_component(base: Path, component: dict, catalog: dict, errors: list[str]) -> None:
    for key, relative in component["paths"].items():
        kind = "directory" if key in {"source", "tests"} else "file"
        check_path(base, relative, kind, errors)

    api = [entry["name"] for entry in component["public_api"]]
    if len(set(api)) != len(api):
        errors.append(f"{base}: duplicate public_api name")

    seen = set()
    for dep in component["dependencies"]["external"]:
        manager, name = dep["ecosystem"], dep["name"]
        key = (manager, canonicalize_name(name) if manager == "pypi" else name)
        if key in seen:
            errors.append(f"{base}: duplicate external dependency {manager}/{name}")
        seen.add(key)

    integration = component["integration"]
    for relative in integration.get("source_copy", {}).get("include", []):
        check_path(base, relative, "file or directory", errors)

    manifest = integration.get("package", {}).get("manifest")
    if manifest and not check_path(base, manifest, "file", errors):
        return
    if react_web(component):
        check_path(base, "src/index.ts", "file", errors)
        try:
            check_react_package(base, component)
        except (OSError, ValueError, TypeError) as exc:
            errors.append(f"{base}: React package: {exc}")
        return
    try:
        if component["languages"] == ["Python"]:
            runtime = component["runtime"].get("python")
            if not runtime:
                raise ValueError("missing runtime.python")
            SpecifierSet(runtime)
        expected = python_requirements(component, catalog)
        if manifest == "pyproject.toml":
            check_python_package(base / manifest, component, expected)
    except (OSError, ValueError, TypeError) as exc:
        errors.append(f"{base}: Python package or dependencies: {exc}")


def registry_entry(component: dict) -> dict:
    entry = {key: component[key] for key in INDEX_FIELDS}
    entry["path"] = f"components/{component['category']}/{component['id']}"
    return entry


def load_catalog(root: Path, selected: str | None = None) -> tuple[dict, list[str]]:
    """Check the full index, or a single working component and its registered dependencies."""

    errors: list[str] = []
    registry = read_document(root / "registry.yaml", "registry", errors)
    if registry is None:
        return {}, errors

    index = {}
    paths = set()
    for entry in registry["components"]:
        name, path = entry["id"], entry["path"]
        if name in index:
            errors.append(f"registry.yaml: duplicate id {name}")
        if path in paths:
            errors.append(f"registry.yaml: duplicate path {path}")
        if path != f"components/{entry['category']}/{name}":
            errors.append(f"registry.yaml: invalid path for {name}: {path}")
        paths.add(path)
        index[name] = entry

    # Discover independently of the index. A worktree may contain one new unlisted target.
    directories = list(component_dirs(root, errors))
    pending = [base for base in directories if selected is None or base.name == selected]
    if selected is not None and not pending:
        errors.append(f"unknown component: {selected}")
    catalog, locations = {}, {}
    visited = set()
    while pending:
        base = pending.pop()
        if base in visited:
            continue
        visited.add(base)
        component = read_document(base / "component.yaml", "component", errors)
        if component is None:
            continue
        name = component["id"]
        if name in catalog:
            errors.append(f"{base}: duplicate id {name} in component.yaml")
        if name != base.name or component["category"] != base.parent.name:
            errors.append(f"{base}: directory does not match category/id")
        catalog[name], locations[name] = component, base
        if selected is not None:
            deps = {d["id"] for d in component["dependencies"]["components"]}
            pending.extend(d for d in directories if d.name in deps)
        if name not in index:
            if name != selected:
                errors.append(f"{base}: {name} missing from registry.yaml")
            continue
        for field in INDEX_FIELDS:
            if component[field] != index[name][field]:
                errors.append(f"{base}/component.yaml: {field} differs from registry.yaml")

    if selected is None:
        for name in sorted(index.keys() - catalog.keys()):
            errors.append(f"registry.yaml: missing or invalid {index[name]['path']}/component.yaml")
        if not index:
            errors.append("registry.yaml: empty catalog")
    check_dependencies(catalog, errors)
    for name, component in catalog.items():
        check_component(locations[name], component, catalog, errors)
    return catalog, errors


def validate_repository(root: Path) -> list[str]:
    return load_catalog(root)[1]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", nargs="?", type=Path, default=ROOT)
    parser.add_argument("--component", help="check one ID, including an unlisted candidate")
    args = parser.parse_args()
    try:
        catalog, errors = load_catalog(args.root.resolve(), args.component)
    except OSError as exc:
        errors = [str(exc)]
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    if args.component:
        print("Selected component is valid. Proposed index entry:")
        print(
            yaml.safe_dump(
                [registry_entry(catalog[args.component])], sort_keys=False, allow_unicode=True
            ),
            end="",
        )
    else:
        print("Registry and component metadata are valid.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
