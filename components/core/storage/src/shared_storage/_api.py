from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Protocol, runtime_checkable


@dataclass(frozen=True, slots=True)
class ObjectStat:
    """Metadata without an implementation-specific object path."""

    size_bytes: int
    modified_at: datetime | None = None


@runtime_checkable
class Storage(Protocol):
    """Logical keys, exclusive creation by default and atomic replacement on request."""

    def put(self, key: str, data: bytes, *, overwrite: bool = False) -> None: ...

    def get(self, key: str) -> bytes: ...

    def put_file(self, key: str, source: Path, *, overwrite: bool = False) -> None: ...

    def download_to(self, key: str, destination: Path, *, overwrite: bool = False) -> None: ...

    def exists(self, key: str) -> bool: ...

    def stat(self, key: str) -> ObjectStat: ...

    def delete(self, key: str) -> bool: ...
