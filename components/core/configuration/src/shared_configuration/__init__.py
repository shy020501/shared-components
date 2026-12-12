"""Load settings for a caller-supplied Pydantic model, without global configuration."""

from __future__ import annotations

import os
import re
import sys
from collections.abc import Mapping
from pathlib import Path
from typing import Any, TypeVar

from pydantic import BaseModel, ValidationError

if sys.version_info >= (3, 11):
    import tomllib
else:
    import tomli as tomllib

__all__ = ["ConfigurationError", "load_settings"]

Model = TypeVar("Model", bound=BaseModel)
_SEGMENT = re.compile(r"[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*")


class ConfigurationError(ValueError):
    """A stable error code and affected top-level model fields, excluding input values."""

    def __init__(self, code: str, fields: tuple[str, ...] = ()) -> None:
        self.code = code
        self.fields = fields
        super().__init__(code + (f" ({', '.join(fields)})" if fields else ""))


def _read_toml(path: str | Path) -> dict[str, Any]:
    try:
        with Path(path).open("rb") as stream:
            return tomllib.load(stream)
    except OSError:
        code = "file_unreadable"
    except (ValueError, RecursionError):
        code = "invalid_toml"
    # Do not attach the parser exception, which can contain the original input.
    raise ConfigurationError(code)


def _overlay(base: dict[str, Any], override: dict[str, Any]) -> None:
    """Merge tables recursively. Scalars and arrays replace the previous value."""
    for key, value in override.items():
        if isinstance(value, dict) and isinstance(base.get(key), dict):
            _overlay(base[key], value)
        else:
            base[key] = value


def _file_settings(path: str | Path | None, environment: str | None) -> dict[str, Any]:
    data = _read_toml(path) if path is not None else {}
    defaults = data.get("default", {})
    profiles = data.get("environments", {})
    if (
        data.keys() - {"default", "environments"}
        or not isinstance(defaults, dict)
        or not isinstance(profiles, dict)
        or not all(isinstance(profile, dict) for profile in profiles.values())
    ):
        raise ConfigurationError("invalid_structure")
    if environment is not None:
        if not environment or environment not in profiles:
            raise ConfigurationError("unknown_environment")
        _overlay(defaults, profiles[environment])
    return defaults


def _variables(prefix: str, environ: Mapping[str, str]) -> dict[str, Any]:
    if not prefix.endswith("_") or not _SEGMENT.fullmatch(prefix[:-1]):
        raise ConfigurationError("invalid_prefix")

    result: dict[str, Any] = {}
    for key, value in environ.items():
        if not key.startswith(prefix):
            continue
        parts = key[len(prefix) :].split("__")
        if not all(_SEGMENT.fullmatch(part) for part in parts):
            raise ConfigurationError("invalid_variable")
        current = result
        for part in parts[:-1]:
            current = current.setdefault(part.lower(), {})
            if not isinstance(current, dict):
                raise ConfigurationError("invalid_variable")
        leaf = parts[-1].lower()
        if leaf in current:  # A leaf and a table cannot share a name, in either input order.
            raise ConfigurationError("invalid_variable")
        current[leaf] = value
    return result


def load_settings(
    model: type[Model],
    *,
    path: str | Path | None = None,
    environment: str | None = None,
    prefix: str = "APP_",
    environ: Mapping[str, str] | None = None,
) -> Model:
    """Load model defaults < TOML default < selected profile < prefixed variables.

    Pass environ={} to disable process variables. Double underscores separate nested
    field names, e.g. APP_HTTP__PORT. Values are converted by the supplied model.
    """
    data = _file_settings(path, environment)
    _overlay(data, _variables(prefix, os.environ if environ is None else environ))
    try:
        return model.model_validate(data, extra="forbid", by_name=True, by_alias=False)
    except ValidationError as exc:
        issues = exc.errors(include_input=False, include_context=False, include_url=False)
        fields = {
            issue["loc"][0]
            for issue in issues
            if issue["loc"] and issue["loc"][0] in model.model_fields
        }
    # Keep raw Pydantic messages and values out of exception chaining.
    raise ConfigurationError("invalid_settings", tuple(sorted(fields)))
