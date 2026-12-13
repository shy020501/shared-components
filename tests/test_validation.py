"""Exercise the shared runners in disposable catalogs. No entry reaches registry.yaml."""

import os
import subprocess
import sys
from zipfile import ZipFile

import pytest
import yaml

from scripts import resolve_wheels
from scripts.validate_registry import ROOT, load_catalog, registry_entry, validate_repository
from scripts.verify_components import (
    build_wheel,
    check_lock,
    check_payload,
    installation_modes,
    run_tests,
)


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def dump(path, data):
    write(path, yaml.safe_dump(data, allow_unicode=True, sort_keys=False))


def index(root, *items):
    dump(
        root / "registry.yaml",
        {"schema_version": 1, "components": [registry_entry(item) for item in items]},
    )


def fixture_component(root, name, *, package=False, version="0.1.0", value=17):
    """Use a harmless integer export to test both supported Python layouts."""
    path = root / "components" / "fixtures" / name
    metadata = yaml.safe_load((ROOT / "templates/component/component.yaml").read_text())
    poison = f"touch {root}/not-allowed"
    method = (
        {
            "default": "package",
            "package": {
                "manifest": "pyproject.toml",
                "name": f"fixture-{name}",
                "install": poison,
            },
        }
        if package
        else {
            "default": "source_copy",
            "source_copy": {
                "include": [f"src/{name}.py"],
                "install": poison,
            },
        }
    )
    metadata.update(
        id=name,
        name=name.title(),
        version=version,
        category="fixtures",
        runtime={"python": ">=3.10"},
        languages=["Python"],
        tags=["fixture"],
        integration=method,
        usage=poison,
        verification=poison,
        public_api=[{"name": f"{name}.value", "signature": "value: int", "description": "Value"}],
    )
    metadata["paths"]["example"] = "examples/show.py"
    dump(path / "component.yaml", metadata)
    if package:
        write(
            path / "pyproject.toml",
            f"""[build-system]
requires = ["hatchling>=1.26,<2"]
build-backend = "hatchling.build"
[project]
name = "fixture-{name}"
version = "{version}"
requires-python = ">=3.10"
[tool.hatch.build.targets.wheel]
packages = ["src/{name}"]
""",
        )
    source = f"src/{name}/__init__.py" if package else f"src/{name}.py"
    write(path / source, f"value = {value}\n")
    write(path / "README.md", "Temporary fixture\n")
    write(path / "examples/show.py", f"from {name} import value\nprint('{name} example', value)\n")
    write(
        path / "tests/test_value.py",
        f"import {name}\ndef test_value(): assert {name}.value == {value}\n",
    )
    return metadata


def invoke(root, script, *flags, success=True, env=None):
    command = [sys.executable, str(ROOT / "scripts" / script), "--root", str(root), *flags]
    result = subprocess.run(command, env=env, cwd=root, capture_output=True, text=True)
    output = result.stdout + result.stderr
    assert (result.returncode == 0) == success, output
    assert not (root / "not-allowed").exists()
    return output


def test_independent_candidate_produces_entry_without_editing_registry(tmp_path):
    index(tmp_path)
    item = fixture_component(tmp_path, "pending")
    registry = tmp_path / "registry.yaml"
    before = registry.read_bytes()
    command = [
        sys.executable,
        ROOT / "scripts/validate_registry.py",
        tmp_path,
        "--component",
        "pending",
    ]
    entry = subprocess.check_output(command, text=True).split("\n", 1)[1]
    assert yaml.safe_load(entry) == [registry_entry(item)]
    assert before == registry.read_bytes()
    assert "missing from registry" in "\n".join(validate_repository(tmp_path))
    _, errors = load_catalog(tmp_path, "missing")
    assert any("unknown component" in e for e in errors)


def test_selection_needs_registered_dependencies_but_ignores_unrelated_work(tmp_path):
    base = fixture_component(tmp_path, "first")
    child = fixture_component(tmp_path, "second")
    child["dependencies"]["components"] = [{"id": "first", "version": "0.1.0"}]
    dump(tmp_path / "components/fixtures/second/component.yaml", child)
    write(tmp_path / "components/fixtures/broken/component.yaml", "incomplete")
    index(tmp_path)
    assert load_catalog(tmp_path, "second")[1]
    index(tmp_path, base)
    catalog, errors = load_catalog(tmp_path, "second")
    assert not errors
    assert installation_modes(catalog, {"second": "source_copy"}) == {
        "first": "source_copy",
        "second": "source_copy",
    }
    assert validate_repository(tmp_path)


def test_pending_package_installs_its_local_dependency_offline(tmp_path):
    first = fixture_component(tmp_path, "first", package=True)
    second = fixture_component(tmp_path, "second", package=True)
    base = tmp_path / "components/fixtures/second"
    second["dependencies"]["components"] = [{"id": "first", "version": "0.1.0"}]
    dump(base / "component.yaml", second)
    manifest = base / "pyproject.toml"
    write(
        manifest,
        manifest.read_text().replace(
            "[project]", '[project]\ndependencies = ["fixture-first==0.1.0"]'
        ),
    )
    write(
        base / "examples/show.py",
        "import first, second\nassert first.value == second.value\nprint('local dependency')\n",
    )
    index(tmp_path, first)
    output = invoke(
        tmp_path,
        "verify_portability.py",
        "--component",
        "second",
        env=dict(os.environ, PIP_NO_INDEX="1"),
    )
    assert "local dependency" in output
    assert "missing from registry" in "\n".join(validate_repository(tmp_path))


@pytest.mark.parametrize(
    ("runtime", "error"),
    [({"node": ">=22"}, "missing runtime.python"), ({"python": "latest"}, "Invalid specifier")],
)
def test_python_source_only_needs_a_valid_runtime(tmp_path, runtime, error):
    item = fixture_component(tmp_path, "solo")
    item["runtime"] = runtime
    dump(tmp_path / "components/fixtures/solo/component.yaml", item)
    index(tmp_path, item)
    assert error in "\n".join(validate_repository(tmp_path))


@pytest.mark.parametrize("script", ["verify_components.py", "verify_portability.py"])
def test_unavailable_targets_do_not_pass(tmp_path, script):
    item = fixture_component(tmp_path, "unsupported")
    item.update(languages=["TypeScript"], frameworks=["React"], runtime={"node": ">=22"})
    dump(tmp_path / "components/fixtures/unsupported/component.yaml", item)
    index(tmp_path, item)
    assert "unknown component" in invoke(tmp_path, script, "--component", "missing", success=False)
    assert "unsupported stack" in invoke(tmp_path, script, success=False)


@pytest.mark.parametrize(
    "content",
    [
        "import pytest\ndef test_skipped(): pytest.skip('absent')\ndef test_ok(): pass",
        "def not_a_test(): pass",
        "def test_failing(): assert False",
    ],
)
def test_skips_empty_suites_and_failures_are_incomplete(tmp_path, content):
    write(tmp_path / "tests/test_fixture.py", content)
    with pytest.raises((ValueError, subprocess.CalledProcessError)):
        run_tests(sys.executable, tmp_path, tmp_path / "results.xml", dict(os.environ))


def test_payload_excludes_repository_files():
    check_payload(["acme/__init__.py", "acme/py.typed"])
    for artifact in [
        "AGENTS.md",
        "docs/development/notes.md",
        "acme/pytest.ini",
        "ruff.toml",
        "component.yaml",
        "tests/test_consumer.py",
        "acme/.env",
        "acme/.env.production",
    ]:
        with pytest.raises(ValueError, match="development file"):
            check_payload([artifact])


@pytest.mark.parametrize("script", ["verify_components.py", "verify_portability.py"])
def test_workspace_must_be_outside_the_checkout(tmp_path, script):
    item = fixture_component(tmp_path, "solo", package=True)
    index(tmp_path, item)
    inside = tmp_path / "components/fixtures/solo"
    result = invoke(tmp_path, script, success=False, env=dict(os.environ, TMPDIR=str(inside)))
    assert "TMPDIR outside the repository" in result


def test_missing_host_or_one_component_is_not_integration(tmp_path):
    index(tmp_path, fixture_component(tmp_path, "first"))
    for value in ["first", "first first", "first missing"]:
        write(tmp_path / "examples/pair/components.txt", value)
        invoke(tmp_path, "verify_portability.py", "--integration", "pair", success=False)
    invoke(tmp_path, "verify_portability.py", "--integration", "absent", success=False)


def test_offline_consumer_combines_local_wheel_and_single_file_copy(tmp_path):
    first = fixture_component(tmp_path, "first", package=True)
    second = fixture_component(tmp_path, "second", value=25)
    index(tmp_path, first, second)
    write(tmp_path / "examples/pair/components.txt", "first\nsecond\n")
    write(
        tmp_path / "examples/pair/verify.py",
        """import first, second
assert first.value + second.value == 42
print('pair verified')
""",
    )
    output = invoke(
        tmp_path,
        "verify_portability.py",
        "--integration",
        "pair",
        env=dict(os.environ, PIP_NO_INDEX="1"),
    )
    assert "first example 17" in output and "second example 25" in output
    assert "pair verified" in output


def test_independent_versions_can_pass_while_combined_resolution_fails(tmp_path):
    # Supply both versions locally. No package index or external service is needed.
    wheelhouse = tmp_path / "external"
    wheelhouse.mkdir()
    items = []
    for name, version in [("red", "1.0.0"), ("blue", "2.0.0")]:
        external = tmp_path / "vendor" / name
        fixture_component(external, "common", package=True, version=version)
        wheel = build_wheel(external / "components/fixtures/common", external / "build")
        wheel.rename(wheelhouse / wheel.name)
        item = fixture_component(tmp_path, name)
        item["dependencies"]["external"] = [
            {"ecosystem": "pypi", "name": "fixture-common", "version": f"=={version}"}
        ]
        base = tmp_path / "components/fixtures" / name
        dump(base / "component.yaml", item)
        write(
            base / "examples/show.py",
            f"""from importlib.metadata import version
assert version('fixture-common') == '{version}'
print('using {version}')
""",
        )
        items.append(item)
    index(tmp_path, *items)
    write(tmp_path / "requirements-dev.txt", "# No extra constraints\n")
    env = dict(os.environ, PIP_NO_INDEX="1", PIP_FIND_LINKS=str(wheelhouse))
    output = invoke(tmp_path, "verify_portability.py", env=env)
    assert "using 1.0.0" in output and "using 2.0.0" in output
    error = invoke(tmp_path, "verify_portability.py", "--compatibility", success=False, env=env)
    assert "conflict" in error.lower() or "ResolutionImpossible" in error


def test_common_lock_needs_an_active_pin_for_each_external_wheel(tmp_path):
    wheel = tmp_path / "example_dep-2.1.0-py3-none-any.whl"
    wheel.touch()
    lock = tmp_path / "requirements-dev.txt"
    write(lock, 'example-dep==2.1.0 ; python_version < "3.0"\n')
    with pytest.raises(ValueError, match="missing pin"):
        check_lock(lock, tmp_path, set())
    write(lock, "example-dep==2.1.0\n")
    check_lock(lock, tmp_path, set())
    write(lock, "")
    check_lock(lock, tmp_path, {"example-dep"})


def test_missing_isolation_and_invalid_example_cannot_pass(tmp_path):
    item = fixture_component(tmp_path, "solo")
    index(tmp_path, item)
    output = invoke(tmp_path, "verify_portability.py", success=False, env=dict(os.environ, PATH=""))
    assert "bubblewrap" in output
    write(tmp_path / "components/fixtures/solo/examples/show.py", "raise SystemExit(13)\n")
    error = invoke(tmp_path, "verify_portability.py", "--component", "solo", success=False)
    assert "exit status 13" in error
    assert "Isolated checks passed" not in error


def test_integration_installs_only_host_requirements_offline(tmp_path):
    vendor = tmp_path / "vendor"
    fixture_component(vendor, "driver", package=True)
    wheel = build_wheel(vendor / "components/fixtures/driver", vendor / "build")
    env = dict(os.environ, PIP_NO_INDEX="1", PIP_FIND_LINKS=str(wheel.parent))
    index(tmp_path, fixture_component(tmp_path, "one"), fixture_component(tmp_path, "two"))
    host = tmp_path / "examples/combined"
    write(host / "components.txt", "one\ntwo")
    write(
        host / "requirements.txt",
        '\n # optional driver\nfixture-driver==0.1.0\nnot-required; python_version < "3.0"\n',
    )
    write(host / "verify.py", "import driver\nassert driver.value == 17\nprint('driver ready')")
    assert "driver ready" in invoke(
        tmp_path, "verify_portability.py", "--integration", "combined", env=env
    )

    write(host / "requirements.txt", "fixture-driver==9.0")
    error = invoke(
        tmp_path, "verify_portability.py", "--integration", "combined", env=env, success=False
    )
    assert "fixture-driver" in error and "driver ready" not in error
    # The same filename in a single consumer must not affect independent or locked installs.
    single = tmp_path / "examples/one_consumer"
    write(single / "requirements.txt", "fixture-driver==9.0")
    write(
        single / "verify.py", "from importlib.util import find_spec\nassert not find_spec('driver')"
    )
    write(tmp_path / "requirements-dev.txt", "")
    for flags in [("--component", "one"), ("--compatibility",)]:
        assert "Isolated checks passed" in invoke(
            tmp_path, "verify_portability.py", *flags, env=env
        )


@pytest.mark.parametrize(
    "content",
    [
        "pkg @ https://example.invalid/pkg.whl",
        "pkg @ file:///example.whl",
        "pkg @ git+https://example.invalid/pkg",
        "--extra-index-url https://example.invalid",
        "-r other.txt",
        "../local",
        "local.whl",
        "local.tar.xz",
        'driver.zip[extra]; python_version >= "3"',
        'driver===archive.whl; python_version >= "3"',
        "driver===archive.zip[extra]",
        "driver===../local",
        r"driver===folder\local",
        "invalid input",
        None,
    ],
)
def test_reject_integration_requirement_before_install(tmp_path, content):
    index(tmp_path, fixture_component(tmp_path, "one"), fixture_component(tmp_path, "two"))
    host = tmp_path / "examples/combined"
    write(host / "components.txt", "one\ntwo")
    path = host / "requirements.txt"
    if content is None:
        path.symlink_to(tmp_path / "missing")
    else:
        write(path, content)
    error = invoke(tmp_path, "verify_portability.py", "--integration", "combined", success=False)
    assert (
        "requirements.txt" in error and "example.invalid" not in error and "verify.py" not in error
    )


def test_runtime_inputs_intersect_markers_and_exclude_local_packages(tmp_path):
    from packaging.requirements import Requirement

    from scripts.compile_requirements import runtime_inputs

    base = fixture_component(tmp_path, "base", package=True)
    app = fixture_component(tmp_path, "app")
    app["runtime"]["python"] = ">=3.11.2,<3.14"
    app["dependencies"]["components"] = [{"id": "base", "version": base["version"]}]
    app["dependencies"]["external"] = [
        dict(
            ecosystem="pypi",
            name="driver",
            version=">=2",
            marker='sys_platform == "linux" or sys_platform == "win32"',
        )
    ]
    lines = runtime_inputs({"app": app, "base": base})
    (req,) = map(Requirement, lines)
    assert req.name == "driver" and str(req.specifier) == ">=2"
    for version, platform, active in [
        ("3.10.1", "win32", False),
        ("3.11.1", "linux", False),
        ("3.11.2", "linux", True),
        ("3.13.1", "darwin", False),
        ("3.13.1", "win32", True),
        ("3.14.0", "linux", False),
    ]:
        assert (
            req.marker.evaluate({"python_full_version": version, "sys_platform": platform})
            == active
        )


def test_unsupported_python_is_a_failure_even_with_a_marker(tmp_path):
    item = fixture_component(tmp_path, "future")
    item["runtime"]["python"] = ">=99"
    dump(tmp_path / "components/fixtures/future/component.yaml", item)
    index(tmp_path, item)
    assert "unsupported Python" in invoke(
        tmp_path, "verify_portability.py", "--compatibility", success=False
    )


def vendor_wheel(root, module, *, distribution=None, metadata="", value=17, version="0.1.0"):
    vendor = root / "vendor" / module
    fixture_component(vendor, module, package=True, value=value, version=version)
    base = vendor / "components/fixtures" / module
    path = base / "pyproject.toml"
    project = path.read_text()
    if distribution:
        project = project.replace(f"fixture-{module}", distribution)
    write(
        path,
        project.replace(
            "[tool.hatch.build.targets.wheel]", metadata + "\n[tool.hatch.build.targets.wheel]"
        ),
    )
    return build_wheel(base, vendor / "build")


def test_versioned_archive_like_name_in_host_and_test_requirements(tmp_path):
    wheel = vendor_wheel(
        tmp_path,
        "driver",
        distribution="fixture-driver.zip",
        metadata="[project.optional-dependencies]\nextra = []",
    )
    env = dict(os.environ, PIP_FIND_LINKS=str(wheel.parent))
    index(tmp_path, fixture_component(tmp_path, "one"), fixture_component(tmp_path, "two"))
    tests = tmp_path / "components/fixtures/one/tests"
    write(tests / "requirements.txt", "fixture-driver.zip==0.1.0")
    write(tests / "test_driver.py", "import driver\ndef test_driver(): assert driver.value == 17")
    assert "2 passed" in invoke(tmp_path, "verify_components.py", "--component", "one", env=env)

    host = tmp_path / "examples/combined"
    write(host / "components.txt", "one\ntwo")
    write(host / "requirements.txt", 'fixture-driver.zip[extra]==0.1.0; python_version >= "3"')
    write(host / "verify.py", "import driver\nassert driver.value == 17\nprint('driver ready')")
    assert "driver ready" in invoke(
        tmp_path,
        "verify_portability.py",
        "--integration",
        "combined",
        env=dict(env, PIP_NO_INDEX="1"),
    )


def test_host_cannot_substitute_a_local_wheel_for_a_named_requirement(tmp_path):
    index(tmp_path, fixture_component(tmp_path, "one"), fixture_component(tmp_path, "two"))
    host = tmp_path / "examples/combined"
    write(host / "components.txt", "one\ntwo")
    write(host / "verify.py", "raise AssertionError('host ran')")
    for root, value in [(tmp_path, 17), (host, 23)]:
        wheel = vendor_wheel(tmp_path / str(value), "driver", value=value)
        relative = f"driver===./{wheel.name}"
        (root / relative).parent.mkdir()
        wheel.rename(root / relative)
    write(host / "requirements.txt", relative)
    error = invoke(
        tmp_path,
        "verify_portability.py",
        "--integration",
        "combined",
        env=dict(os.environ, PIP_NO_INDEX="1"),
        success=False,
    )
    assert "requirements.txt:1" in error and "one example" not in error
    assert "host ran" not in error


@pytest.mark.parametrize("integration", [True, False])
def test_reject_transitive_direct_reference_before_fetch(tmp_path, integration):
    # Only metadata points off the wheel index. No source archive or hook is needed.
    target = (tmp_path / "never-fetch.tar.gz").as_uri()
    wheel = vendor_wheel(
        tmp_path,
        "driver",
        metadata=f"""dependencies = ["other @ {target}"]
[tool.hatch.metadata]
allow-direct-references = true""",
    )
    index(tmp_path, fixture_component(tmp_path, "one"), fixture_component(tmp_path, "two"))
    host = tmp_path / "examples/combined"
    write(host / "components.txt", "one\ntwo")
    write(host / "requirements.txt", "fixture-driver==0.1.0")
    write(host / "verify.py", "raise AssertionError('host ran')")
    env = dict(os.environ, PIP_FIND_LINKS=str(wheel.parent))
    if integration:
        env["PIP_NO_INDEX"] = "1"
        args = ("verify_portability.py", "--integration", "combined")
    else:
        write(tmp_path / "components/fixtures/one/tests/requirements.txt", "fixture-driver")
        args = ("verify_components.py", "--component", "one")
    error = invoke(tmp_path, *args, env=env, success=False)
    assert "Requires-Dist" in error and "never-fetch" not in error
    assert "one example" not in error and "host ran" not in error


def test_host_backtracks_with_transitive_extras_and_markers(tmp_path):
    supply = tmp_path / "supply"
    supply.mkdir()
    for version, constraint in [("2.0.0", ">=2"), ("1.0.0", "<2")]:
        wheel = vendor_wheel(
            tmp_path / version,
            "driver",
            version=version,
            metadata=f'[project.optional-dependencies]\nsql = ["fixture-common{constraint}"]',
        )
        wheel.rename(supply / wheel.name)
    for wheel in [
        vendor_wheel(tmp_path, "server", metadata='dependencies = ["fixture-common<2"]'),
        vendor_wheel(tmp_path, "common", version="1.0.0"),
        vendor_wheel(tmp_path / "new", "common", version="2.0.0"),
    ]:
        wheel.rename(supply / wheel.name)
    index(tmp_path, fixture_component(tmp_path, "one"), fixture_component(tmp_path, "two"))
    host = tmp_path / "examples/combined"
    write(host / "components.txt", "one\ntwo")
    write(
        host / "requirements.txt", 'fixture-driver[sql]>=1; python_version >= "3"\nfixture-server'
    )
    write(
        host / "verify.py",
        """from importlib.metadata import version
from importlib.util import find_spec
assert version("fixture-driver") == version("fixture-common") == "1.0.0"
assert find_spec("resolvelib") is None
print("older compatible wheels")
""",
    )
    output = invoke(
        tmp_path,
        "verify_portability.py",
        "--integration",
        "combined",
        env=dict(os.environ, PIP_NO_INDEX="1", PIP_FIND_LINKS=str(supply)),
    )
    assert "older compatible wheels" in output


def test_lock_cannot_redirect_a_wheel_download(tmp_path):
    item = fixture_component(tmp_path, "one")
    item["dependencies"]["external"] = [dict(ecosystem="pypi", name="driver", version=">=1")]
    dump(tmp_path / "components/fixtures/one/component.yaml", item)
    index(tmp_path, item)
    write(tmp_path / "requirements-dev.txt", "driver @ file:///not-a-wheel.tar.gz")
    error = invoke(tmp_path, "verify_portability.py", "--compatibility", success=False)
    assert "requirements-dev.txt:1" in error and "not-a-wheel" not in error


def wheel_graph(root, count):
    """Supply only the wheel metadata used by the resolver, without network or pip."""
    leaves = [f"leaf{i}" for i in range(count)]
    local = {}
    for name in ["driver", *leaves]:
        path = root / f"{name}-1.0-py3-none-any.whl"
        metadata = f"Metadata-Version: 2.1\nName: {name}\nVersion: 1.0\n"
        if name == "driver":
            metadata += "".join(f"Requires-Dist: {leaf}==1.0\n" for leaf in leaves)
        with ZipFile(path, "w") as archive:
            archive.writestr(f"{name}-1.0.dist-info/METADATA", metadata)
        local[name] = path
    return local


def test_resolve_large_transitive_wheel_graph(tmp_path):
    local = wheel_graph(tmp_path, 101)
    wheels = tmp_path / "wheels"
    wheels.mkdir()
    resolve_wheels.resolve_wheels(["driver==1.0"], local, wheels, None)
    assert set(wheels.iterdir()) == {wheels / path.name for path in local.values()}


def test_resolution_limit_is_distinct_from_conflict(tmp_path, monkeypatch):
    local = wheel_graph(tmp_path, 2)
    wheels = tmp_path / "wheels"
    wheels.mkdir()
    monkeypatch.setattr(resolve_wheels, "MAX_ROUNDS", 1)
    with pytest.raises(ValueError, match=r"wheel resolution round limit reached \(1\)"):
        resolve_wheels.resolve_wheels(["driver==1.0"], local, wheels, None)
    with pytest.raises(ValueError, match="wheel conflict"):
        resolve_wheels.resolve_wheels(["driver==2.0"], local, wheels, None)
    assert not list(wheels.iterdir())
