"""Catalog contracts, tested with isolated, deliberately broken repositories."""

import copy
import shutil
import subprocess
import sys
from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator

from scripts.validate_registry import ROOT, SCHEMA, validate_repository


def write(path, data):
    path.write_text(yaml.safe_dump(data, sort_keys=False, allow_unicode=True), encoding="utf-8")


def read(path):
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def add_fixture(root, name, category="fixtures"):
    """Fill the real template with an unrelated stack, without any Python package."""
    base = root / "components" / category / name
    base.mkdir(parents=True)
    metadata = read(ROOT / "templates/component/component.yaml")
    metadata.update(
        id=name,
        name=name.title(),
        category=category,
        summary="Exercise the catalog offline.",
        languages=["TypeScript"],
        frameworks=["React"],
        tags=["fixture"],
        features=["A minimal exported value"],
        runtime={"node": ">=22"},
        requirements=["ES modules"],
        public_api=[dict(name="value", signature="value: number", description="Constant")],
        usage="import { value } from './src/index'",
        verification="npm test",
        limitations=["Fixture only"],
    )
    metadata["integration"]["source_copy"]["install"] = "Copy src/ to your project."
    metadata["paths"]["example"] = "examples/use.ts"
    metadata["dependencies"]["external"] = [dict(ecosystem="npm", name="react", version="^19")]
    write(base / "component.yaml", metadata)
    for filename in ("README.md", "src/index.ts", "examples/use.ts", "tests/value.test.ts"):
        path = base / filename
        path.parent.mkdir(exist_ok=True)
        path.write_text("fixture\n", encoding="utf-8")

    registry = read(root / "registry.yaml")
    entry = {
        k: metadata[k]
        for k in ("id", "name", "version", "category", "summary", "tags", "languages", "frameworks")
    }
    registry["components"].append(dict(entry, path=base.relative_to(root).as_posix()))
    write(root / "registry.yaml", registry)
    return base


@pytest.fixture
def catalog(tmp_path):
    write(tmp_path / "registry.yaml", {"schema_version": 1, "components": []})
    add_fixture(tmp_path, "alpha")
    return tmp_path


def update(root, relative, field, value):
    path = root / relative
    data = read(path)
    target = data
    for part in field[:-1]:
        target = target[part]
    target[field[-1]] = value
    write(path, data)


ALPHA = Path("components/fixtures/alpha")
META = ALPHA / "component.yaml"


def fails(root, diagnostic):
    errors = "\n".join(validate_repository(root))
    assert diagnostic in errors, errors


def test_repository_and_template():
    Draft202012Validator.check_schema(SCHEMA)
    Draft202012Validator(SCHEMA).validate(read(ROOT / "templates/component/component.yaml"))
    assert validate_repository(ROOT) == []
    entries = read(ROOT / "registry.yaml")["components"]
    assert entries == sorted(entries, key=lambda entry: entry["id"])


def test_extend_catalog_without_touching_reference(tmp_path):
    reference = Path("components/core/configuration")
    original = shutil.copytree(
        ROOT / reference,
        tmp_path / reference,
        ignore=shutil.ignore_patterns("__pycache__", ".venv", ".pytest_cache", "dist"),
    )
    entry = next(
        e for e in read(ROOT / "registry.yaml")["components"] if e["id"] == "configuration"
    )
    write(tmp_path / "registry.yaml", {"schema_version": 1, "components": [entry]})

    def snapshot():
        return {p: p.read_bytes() for p in original.rglob("*") if p.is_file()}

    before = snapshot()
    add_fixture(tmp_path, "beta", "other")
    assert validate_repository(tmp_path) == []
    assert snapshot() == before


@pytest.mark.parametrize(
    "field",
    [
        "id",
        "name",
        "category",
        "version",
        "tags",
        "summary",
        "languages",
        "frameworks",
        "schema_version",
        "features",
        "runtime",
        "requirements",
        "dependencies",
        "public_api",
        "integration",
        "usage",
        "verification",
        "paths",
        "limitations",
    ],
)
def test_every_required_field(catalog, field):
    metadata = read(catalog / META)
    del metadata[field]
    write(catalog / META, metadata)
    fails(catalog, f"'{field}' is a required property")


@pytest.mark.parametrize(
    ("field", "value"),
    [
        (("schema_version",), 2),
        (("id",), "Alpha"),
        (("tags",), ["duplicate", "duplicate"]),
        (("version",), "01.2.3"),
        (("languages",), []),
        (("public_api",), []),
        (("features",), ["   "]),
        (("runtime",), {}),
        (("dependencies", "components"), ["alpha"]),
        (("dependencies", "external", 0, "version"), "*"),
        (("integration", "default"), "package"),
        (("integration", "source_copy", "include"), []),
        (("integration", "source_copy", "include"), ["src/../README.md"]),
        (("paths", "example"), "/tmp/other"),
        (("paths", "example"), "examples/../README.md"),
        (("paths", "example"), "examples//use.ts"),
        (("paths", "example"), "examples\\use.ts"),
        (("paths", "readme"), "src/index.ts"),
        (("unexpected",), "bad"),
    ],
)
def test_bad_metadata(catalog, field, value):
    update(catalog, META, field, value)
    fails(catalog, "component.yaml $")


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("name", "Changed"),
        ("summary", "Out of date"),
        ("version", "0.1.1"),
        ("languages", ["Python"]),
        ("frameworks", []),
        ("tags", ["other"]),
        ("category", "other"),
    ],
)
def test_stale_index(catalog, key, value):
    update(catalog, "registry.yaml", ("components", 0, key), value)
    fails(catalog, f"{key} differs from registry.yaml")


@pytest.mark.parametrize(
    "path", ["../alpha", "components/fixtures/beta", "/etc", "C:/components", "components/./alpha"]
)
def test_noncanonical_index_paths(catalog, path):
    update(catalog, "registry.yaml", ("components", 0, "path"), path)
    fails(catalog, "path")


def test_duplicate_index_and_manifest(catalog):
    registry = read(catalog / "registry.yaml")
    registry["components"].append(copy.deepcopy(registry["components"][0]))
    write(catalog / "registry.yaml", registry)
    fails(catalog, "duplicate id alpha")
    fails(catalog, "duplicate path")
    other = add_fixture(catalog, "beta")
    update(catalog, other / "component.yaml", ("id",), "alpha")
    fails(catalog, "duplicate id alpha in component.yaml")
    fails(catalog, "directory does not match category/id")


def test_both_directions_of_discovery(catalog):
    update(catalog, "registry.yaml", ("components",), [])
    fails(catalog, "missing from registry.yaml")
    (catalog / META).unlink()
    fails(catalog, "alpha/component.yaml")


def test_missing_directory(catalog):
    (catalog / ALPHA).rename(catalog / "outside")
    fails(catalog, "missing or invalid components/fixtures/alpha/component.yaml")


@pytest.mark.parametrize(
    "relative",
    [
        "README.md",
        "examples/use.ts",
        "tests/value.test.ts",
        "src/index.ts",
    ],
)
def test_missing_or_empty_files(catalog, relative):
    path = catalog / ALPHA / relative
    path.write_bytes(b"")
    (path.parent / ".gitkeep").touch()
    (path.parent / ".pytest_cache").mkdir()
    (path.parent / ".pytest_cache/README.md").write_text("cache")
    fails(catalog, "expected non-empty")
    path.unlink()
    fails(catalog, "expected non-empty")


@pytest.mark.parametrize(
    "relative",
    [
        "registry.yaml",
        "components",
        "components/fixtures",
        ALPHA,
        META,
        ALPHA / "examples",
        ALPHA / "src/index.ts",
        ALPHA / "README.md",
    ],
)
def test_symlink_escape(catalog, relative):
    path = catalog / relative
    target = catalog / "elsewhere"
    path.rename(target)
    path.symlink_to(target)
    fails(catalog, "symbolic link forbidden")


def test_missing_copy_input_and_repeated_api(catalog):
    update(catalog, META, ("integration", "source_copy", "include"), ["src", "missing.css"])
    update(
        catalog,
        META,
        ("public_api",),
        [dict(read(catalog / META)["public_api"][0]) for _ in range(2)],
    )
    fails(catalog, "missing.css")
    fails(catalog, "duplicate public_api")


@pytest.mark.parametrize(
    ("dependencies", "diagnostic"),
    [
        ([{"id": "missing", "version": "0.1.0"}], "unknown component dependency"),
        ([{"id": "alpha", "version": "0.1.0"}], "self dependency"),
        ([{"id": "beta", "version": "0.2.0"}], "dependency beta version mismatch"),
        ([{"id": "beta", "version": "0.1.0"}] * 2, "duplicate component dependency"),
    ],
)
def test_invalid_dependencies(catalog, dependencies, diagnostic):
    add_fixture(catalog, "beta")
    # Avoid YAML anchors, which the format forbids independently of graph validation.
    update(catalog, META, ("dependencies", "components"), [dict(d) for d in dependencies])
    fails(catalog, diagnostic)


def test_transitive_cycle(catalog):
    add_fixture(catalog, "beta")
    add_fixture(catalog, "gamma")
    for source, target in [("alpha", "beta"), ("beta", "gamma"), ("gamma", "alpha")]:
        update(
            catalog,
            f"components/fixtures/{source}/component.yaml",
            ("dependencies", "components"),
            [{"id": target, "version": "0.1.0"}],
        )
    fails(catalog, "dependency cycle:")


def test_external_dependencies(catalog):
    packages = [dict(ecosystem="pypi", name=name, version=">=1") for name in ("A_b", "a-b")]
    update(catalog, META, ("dependencies", "external"), packages)
    fails(catalog, "duplicate external dependency")
    update(catalog, META, ("dependencies", "external", 0, "version"), "not-a-version-1")
    fails(catalog, "Invalid specifier")


@pytest.mark.parametrize(
    ("document", "diagnostic"),
    [
        ("schema_version: 1\ncomponents: []\ncomponents: []", "duplicate key"),
        ("a: {id: a, id: b}", "duplicate key"),
        ("a: &loop [*loop]", "anchors/aliases"),
        ("a: {<<: {id: 2}}", "expected a string key"),
        ("true: test", "expected a string key"),
        ("!!python/object:builtins.list []", "explicit YAML tags"),
        ("!!map [abc]", "explicit YAML tags"),
        ("!!set [a]", "explicit YAML tags"),
        ("!!int ''", "explicit YAML tags"),
        ("!!timestamp hello", "explicit YAML tags"),
        ("!!bool y", "explicit YAML tags"),
        ("---\n{}\n---\n{}", "expected a single document"),
        ("[:", "registry.yaml"),
        ("", "registry.yaml"),
        ("schema_version: 1\ncomponents: {}", "is not of type 'array'"),
    ],
)
def test_invalid_yaml_or_root(catalog, document, diagnostic):
    (catalog / "registry.yaml").write_text(document, encoding="utf-8")
    fails(catalog, diagnostic)


def test_script_from_another_working_directory(catalog):
    command = [sys.executable, str(ROOT / "scripts/validate_registry.py"), "."]
    ok = subprocess.run(command, cwd=catalog, text=True, capture_output=True)
    assert ok.returncode == 0, ok.stderr
    (catalog / META).write_bytes(b"\xff")
    failure = subprocess.run(command, cwd=catalog, text=True, capture_output=True)
    assert failure.returncode == 1
    assert "component.yaml" in failure.stderr
    assert "Traceback" not in failure.stderr


def declare_package(root):
    update(root, META, ("runtime",), {"python": ">=3.10"})
    update(root, META, ("languages",), ["Python"])
    update(root, "registry.yaml", ("components", 0, "languages"), ["Python"])
    update(
        root,
        META,
        ("integration",),
        {
            "default": "package",
            "package": {
                "name": "fixture",
                "manifest": "pyproject.toml",
                "install": "pip install .",
            },
        },
    )
    update(
        root,
        META,
        ("dependencies", "external"),
        [
            {
                "ecosystem": "pypi",
                "name": "tomli",
                "version": ">=2,<3",
                "marker": 'python_version < "3.11"',
            }
        ],
    )
    return root / ALPHA / "pyproject.toml"


@pytest.mark.parametrize(
    ("before", "after", "diagnostic"),
    [
        ("fixture", "different", "project.name"),
        ("0.1.0", "1.0.0", "project.version"),
        (">=3.10", ">=3.11", "project.requires-python"),
        ("tomli<3", "tomli<4", "project.dependencies"),
        ("3.11", "3.12", "project.dependencies"),
        ("[project]", "[build-system]", "missing [project]"),
        ("[project]", "[broken", "Python package"),
    ],
)
def test_python_manifest_drift(catalog, before, after, diagnostic):
    manifest = declare_package(catalog)
    fails(catalog, "pyproject.toml")
    text = """[project]
name = 'fixture'
version = '0.1.0'
requires-python = '>=3.10'
dependencies = ['tomli<3,>=2; python_version < "3.11"']
"""
    manifest.write_text(text, encoding="utf-8")
    assert validate_repository(catalog) == []
    manifest.write_text(text.replace(before, after), encoding="utf-8")
    fails(catalog, diagnostic)


@pytest.mark.parametrize("location", ["components", "components/fixtures"])
def test_misplaced_manifest(catalog, location):
    write(catalog / location / "component.yaml", read(catalog / META))
    fails(catalog, "expected components/<category>/<id>/component.yaml")


def test_python_distribution_must_be_unique_and_in_graph(catalog):
    declare_package(catalog)
    other = add_fixture(catalog, "beta")
    update(
        catalog,
        other / "component.yaml",
        ("dependencies", "external"),
        [
            {"ecosystem": "pypi", "name": "FIXTURE", "version": "==0.1.0"},
        ],
    )
    fails(catalog, "declare alpha in dependencies.components")
    update(
        catalog,
        other / "component.yaml",
        ("integration",),
        {
            "default": "package",
            "package": {
                "name": "Fixture",
                "manifest": "pyproject.toml",
                "install": "pip install .",
            },
        },
    )
    fails(catalog, "duplicate Python distribution")
    update(catalog, other / "component.yaml", ("integration", "package", "name"), "bad name")
    fails(catalog, "invalid Python distribution name")


def test_exact_python_component_requirement(catalog):
    manifest = declare_package(catalog)
    manifest.write_text("""[project]
name = "fixture"
version = "0.1.0"
requires-python = ">=3.10"
dependencies = ['tomli<3,>=2; python_version < "3.11"']
""")
    other = add_fixture(catalog, "beta")
    metadata = read(catalog / META)
    metadata.update(id="beta", name="Beta")
    metadata["dependencies"] = {"external": [], "components": [{"id": "alpha", "version": "0.1.0"}]}
    metadata["integration"]["package"]["name"] = "second"
    write(other / "component.yaml", metadata)
    update(catalog, "registry.yaml", ("components", 1, "languages"), ["Python"])
    text = """[project]
name = "second"
version = "0.1.0"
requires-python = ">=3.10"
dependencies = ["fixture==0.1.0"]
"""
    (other / "pyproject.toml").write_text(text)
    assert validate_repository(catalog) == []
    (other / "pyproject.toml").write_text(text.replace("fixture==", "fixture>="))
    fails(catalog, "project.dependencies mismatch")


@pytest.mark.parametrize("python", ["3.10.12", "3.13.18"])
def test_runtime_lock_covers_supported_dependencies(python):
    from packaging.requirements import Requirement
    from packaging.utils import canonicalize_name

    from scripts.compile_requirements import runtime_inputs
    from scripts.validate_registry import load_catalog

    env = {"python_full_version": python, "python_version": python.rsplit(".", 1)[0]}
    pins = {}
    for line in (ROOT / "requirements-dev.txt").read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        req = Requirement(line)
        if not req.marker or req.marker.evaluate(env):
            (pin,) = req.specifier
            name = canonicalize_name(req.name)
            assert pin.operator == "==" and name not in pins
            pins[name] = pin.version
    catalog, errors = load_catalog(ROOT)
    assert not errors
    for req in map(Requirement, runtime_inputs(catalog)):
        if not req.marker or req.marker.evaluate(env):
            assert pins[canonicalize_name(req.name)] in req.specifier
