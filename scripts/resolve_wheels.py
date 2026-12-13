"""Resolve wheel metadata without letting pip follow unchecked direct references."""

from __future__ import annotations

import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from email import message_from_bytes
from pathlib import Path
from zipfile import ZipFile

from packaging.requirements import InvalidRequirement, Requirement
from packaging.specifiers import SpecifierSet
from packaging.utils import canonicalize_name, parse_wheel_filename
from packaging.version import Version
from resolvelib import AbstractProvider, BaseReporter, ResolutionError, ResolutionTooDeep, Resolver

# Match pip's resolution budget. Even conflict-free graphs need a round per pin.
MAX_ROUNDS = 200_000
ARCHIVES = (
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


def named_requirement(line: str, location: str) -> Requirement:
    try:
        req = Requirement(line)
    except InvalidRequirement:
        raise ValueError(f"{location}: invalid package specification") from None
    # pip strips markers and trailing extras before testing for a local archive.
    # An arbitrary equality (===) can itself contain path or archive syntax.
    spec = str(req.specifier)
    if (
        req.url
        or any(char in spec for char in "/\\:[]")
        or (req.name + spec).lower().endswith(ARCHIVES)
    ):
        raise ValueError(f"{location}: only package specifications are supported")
    return req


def package_requirements(path: Path) -> list[str]:
    """Read optional PEP 508 lines without passing file contents to pip's -r parser."""
    if path.is_symlink() or (path.exists() and not path.is_file()):
        raise ValueError(f"{path}: expected a regular requirements file")
    if not path.exists():
        return []
    return [
        str(named_requirement(line, f"{path}:{number}"))
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if line.strip() and not line.lstrip().startswith("#")
    ]


@dataclass(frozen=True)
class Candidate:
    name: str
    version: Version
    path: Path
    extras: frozenset[str]


def dependencies(path: Path) -> list[Requirement]:
    with ZipFile(path) as archive:
        (metadata,) = [p for p in archive.namelist() if p.endswith(".dist-info/METADATA")]
        message = message_from_bytes(archive.read(metadata))
    return [
        named_requirement(line, f"{path.name} Requires-Dist")
        for line in message.get_all("Requires-Dist", [])
    ]


class WheelProvider(AbstractProvider):
    def __init__(self, local: dict[str, Path], directory: Path, lock: Path | None):
        self.local = local
        self.directory = directory
        # A constraint must not redirect a name to a URL or introduce pip options.
        self.constraints = []
        if lock:
            package_requirements(lock)
            self.constraints = ["-c", str(lock)]
        self.unavailable: set[str] = set()
        self.available = {name: [path] for name, path in local.items()}
        self.metadata = {path: dependencies(path) for path in local.values()}

    def identify(self, requirement_or_candidate):
        return canonicalize_name(requirement_or_candidate.name)

    def get_preference(self, identifier, resolutions, candidates, information, backtrack_causes):
        return identifier not in self.local

    def is_satisfied_by(self, requirement, candidate):
        return requirement.extras <= candidate.extras and requirement.specifier.contains(
            candidate.version, prereleases=True
        )

    def get_dependencies(self, candidate):
        for req in self.metadata[candidate.path]:
            if not req.marker or any(
                req.marker.evaluate({"extra": extra}) for extra in candidate.extras | {""}
            ):
                yield req

    def find_matches(self, identifier, requirements, incompatibilities):
        requested = list(requirements[identifier])
        extras = frozenset(e for req in requested for e in req.extras)
        rejected = set(incompatibilities[identifier])

        # resolvelib consumes a callable lazily. Fetch another version only on backtracking.
        def matches():
            paths = self.available.setdefault(identifier, [])
            for path in paths:
                _, version, _, _ = parse_wheel_filename(path.name)
                candidate = Candidate(identifier, version, path, extras)
                if candidate not in rejected and all(
                    self.is_satisfied_by(req, candidate) for req in requested
                ):
                    yield candidate
            if identifier in self.local:
                return
            while True:
                specs = [str(req.specifier) for req in requested]
                specs.extend(f"!={parse_wheel_filename(p.name)[1]}" for p in paths)
                spec = SpecifierSet(",".join(specs))
                path = self.download(identifier, spec)
                if path is None:
                    return
                _, version, _, _ = parse_wheel_filename(path.name)
                paths.append(path)
                yield Candidate(identifier, version, path, extras)

        return matches

    def download(self, name: str, spec: SpecifierSet) -> Path | None:
        query = named_requirement(f"{name}{spec}", "wheel query")
        if str(query) in self.unavailable:
            return None
        target = Path(tempfile.mkdtemp(dir=self.directory))
        result = subprocess.run(
            [
                sys.executable,
                "-m",
                "pip",
                "download",
                "--disable-pip-version-check",
                "--quiet",
                "--no-deps",
                "--only-binary=:all:",
                "--dest",
                target,
                *self.constraints,
                str(query),
            ],
            cwd=self.directory,
            stderr=subprocess.PIPE,
        )
        if result.returncode:
            # No matching wheel permits backtracking. Never echo provider diagnostics.
            if not any(
                text in result.stderr
                for text in (b"No matching distribution", b"ResolutionImpossible")
            ):
                raise ValueError(f"{name}: wheel download failed")
            self.unavailable.add(str(query))
            return None
        (path,) = target.iterdir()
        actual, version, _, _ = parse_wheel_filename(path.name)
        if actual != name or not spec.contains(version, prereleases=True):
            raise ValueError(f"{name}: unexpected wheel")
        self.metadata[path] = dependencies(path)
        return path


def resolve_wheels(
    requirements: list[str], local: dict[str, Path], wheels: Path, lock: Path | None
) -> None:
    roots = [named_requirement(line, "runtime requirement") for line in requirements]
    active = [req for req in roots if not req.marker or req.marker.evaluate()]
    with tempfile.TemporaryDirectory(dir=wheels.parent) as directory:
        provider = WheelProvider(local, Path(directory), lock)
        try:
            result = Resolver(provider, BaseReporter()).resolve(active, max_rounds=MAX_ROUNDS)
        except ResolutionTooDeep as exc:
            raise ValueError(f"wheel resolution round limit reached ({exc.round_count})") from exc
        except ResolutionError as exc:
            names = sorted({req.name for req in active})
            raise ValueError(f"wheel conflict or unavailable dependency for {names}") from exc
        for candidate in result.mapping.values():
            shutil.copyfile(candidate.path, wheels / candidate.path.name)
