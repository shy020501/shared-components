"""Compare an archived checkout with the pinned source and export only host inputs."""

import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

import yaml

SOURCE = "2064d1ace329fae01431e2d8b7433b420e2f155f"
TREES = {
    "date_time_picker": "fbe97b12d5d0a2dd74f4321aec44c96b9a042562",
    "file_upload": "3e1a8921817812178089de218b4590d461ae068f",
    "search_selection": "0f132e78c8471f77f778f31ee2494fce8409f850",
    "stepper": "3f45c8cfeb9bfc64b9f537795dc02659d4355460",
}


def prepare(repository: Path, dest: Path, host: Path):
    archive = host.parents[1]
    if dest.is_relative_to(repository) or dest.is_relative_to(archive):
        raise ValueError("Choose a new directory outside both source roots")
    catalog = yaml.safe_load((archive / "registry.yaml").read_bytes())["components"]
    registry = {item["id"]: item for item in catalog}
    if (host / "components.txt").read_text().splitlines() != list(TREES):
        raise ValueError("Expected the four pinned IDs in components.txt")
    git = ["git", "-C", str(repository)]
    sources = {}
    verified = {}
    for key, tree in TREES.items():
        path = f"components/frontend/{key}"
        src = archive / path
        if any(
            folder.is_symlink() for folder in (archive / "components", src.parent, src, src / "src")
        ):
            raise ValueError(f"Unexpected source link for {key}")
        meta = yaml.safe_load((src / "component.yaml").read_bytes())
        package = json.loads((src / "package.json").read_bytes())
        name = package["name"]
        integration = meta["integration"]
        if (
            registry[key]["path"] != path
            or meta["id"] != key
            or not registry[key]["version"] == meta["version"] == package["version"] == "0.1.0"
            or integration["default"] != "source_copy"
            or integration["source_copy"]["include"] != ["src"]
            or integration["package"]["name"] != name
        ):
            raise ValueError(f"Unexpected registry, version or integration for {key}")
        ref = f"{SOURCE}:{path}/src"
        if subprocess.check_output([*git, "rev-parse", ref]).decode().strip() != tree:
            raise ValueError(f"Unexpected source tree for {key}")
        files = {}
        # These four pinned trees contain only flat, non-executable regular files.
        entries = list((src / "src").iterdir())
        if any(entry.is_symlink() or not entry.is_file() for entry in entries):
            raise ValueError(f"Unexpected source type for {key}")
        for line in subprocess.check_output([*git, "ls-tree", "-r", ref]).decode().splitlines():
            props, filename = line.split("\t")
            mode, kind, blob = props.split()
            if (mode, kind) != ("100644", "blob"):
                raise ValueError(f"Unexpected mode in {key}")
            data = subprocess.check_output([*git, "cat-file", "blob", blob])
            file = src / "src" / filename
            if not file.is_file() or file.stat().st_mode & 0o111 or file.read_bytes() != data:
                raise ValueError(f"Archive differs from pinned source for {key}")
            verified[Path(key) / filename] = data
            files[filename] = hashlib.sha256(data).hexdigest()
        if {entry.name for entry in entries} != files.keys():
            raise ValueError(f"Unexpected source list for {key}")
        sources[key] = dict(name=name, version=package["version"], tree=tree, files=files)

    dest.mkdir()
    for name in """
        App.tsx Fields.tsx api.ts style.css style.css.d.ts main.tsx verify.tsx index.html
        components.txt package.json package-lock.json check.json build.mjs fixture.mjs
        browser.mjs check_fixture.mjs isolated.sh Dockerfile compose.yaml .dockerignore
    """.split():
        shutil.copyfile(host / name, dest / name)

    for relative, data in verified.items():
        out = dest / "copies" / relative
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(data)
    record = dict(commit=SOURCE, mode="source_copy", sources=sources)
    (dest / "sources.json").write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    prepare(
        Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), Path(__file__).resolve().parent
    )
