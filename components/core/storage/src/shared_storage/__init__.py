"""Synchronous object storage for host-provided local volumes."""

from ._api import ObjectStat, Storage
from ._local import LocalStorage

__all__ = ["LocalStorage", "ObjectStat", "Storage"]
