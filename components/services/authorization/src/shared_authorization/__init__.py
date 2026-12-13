"""Synchronous access decisions for host-defined actors and resources."""

from __future__ import annotations

import inspect
from collections.abc import Callable, Collection, Iterator, Mapping, Sequence
from dataclasses import dataclass
from functools import partial
from typing import Generic, TypeAlias, TypeVar

__all__ = ["Authorizer", "Decision", "Policy"]

_Actor = TypeVar("_Actor")
_Resource = TypeVar("_Resource")
_Context = TypeVar("_Context")
Policy: TypeAlias = Callable[[_Actor, str, _Resource, _Context], bool]

_DENIALS = frozenset(
    {
        "missing_policy",
        "invalid_roles",
        "not_granted",
        "denied",
        "invalid_policy_result",
        "callback_error",
    }
)


@dataclass(frozen=True, slots=True)
class Decision:
    """An immutable outcome with a fixed, input-free reason code."""

    allowed: bool
    reason: str

    def __post_init__(self) -> None:
        if type(self.reason) is str:
            if self.allowed is True and self.reason == "allowed":
                return
            if self.allowed is False and self.reason in _DENIALS:
                return
        raise ValueError("Invalid authorization decision") from None

    def __bool__(self) -> bool:
        return self.allowed


def _valid_id(value: object) -> bool:
    # Do not dispatch a subclass's equality or hashing during a permission lookup.
    return type(value) is str and bool(value.strip())


def _one_shot(value: object) -> bool:
    # Iterator can also satisfy Collection, Sequence or Mapping.
    return isinstance(value, Iterator) or inspect.isawaitable(value)


def _identifiers(values: object) -> frozenset[str] | None:
    if (
        not isinstance(values, Collection)
        or isinstance(values, (str, bytes, bytearray, memoryview, Mapping))
        or _one_shot(values)
    ):
        return None
    expected = len(values)
    result = set()
    count = 0
    for value in values:
        if not _valid_id(value):
            return None
        result.add(value)
        count += 1
    return frozenset(result) if count == expected else None


def _async_callback(callback: Callable) -> bool:
    if isinstance(callback, partial):
        callback = callback.func
    return inspect.iscoroutinefunction(callback) or inspect.iscoroutinefunction(
        type(callback).__call__
    )


class Authorizer(Generic[_Actor, _Resource, _Context]):
    """Require a role grant and unanimous approval from the action's policies."""

    def __init__(
        self,
        grants: Mapping[str, Collection[str]],
        policies: Mapping[str, Sequence[Policy[_Actor, _Resource, _Context]]],
        roles: Callable[[_Actor], Collection[str]],
    ) -> None:
        self._roles = roles
        self._grants: dict[str, frozenset[str]] = {}
        self._policies: dict[str, tuple[Policy[_Actor, _Resource, _Context], ...]] = {}
        try:
            if (
                not isinstance(grants, Mapping)
                or not isinstance(policies, Mapping)
                or _one_shot(grants)
                or _one_shot(policies)
                or not callable(roles)
            ):
                raise ValueError
            for role, actions in grants.items():
                names = _identifiers(actions)
                if not _valid_id(role) or names is None:
                    raise ValueError
                self._grants[role] = names
            for action, conditions in policies.items():
                if (
                    not _valid_id(action)
                    or not isinstance(conditions, Sequence)
                    or isinstance(conditions, (str, bytes, bytearray, memoryview, Mapping))
                    or _one_shot(conditions)
                ):
                    raise ValueError
                expected = len(conditions)
                snapshot = tuple(conditions)
                if len(snapshot) != expected or not all(
                    callable(condition) for condition in snapshot
                ):
                    raise ValueError
                self._policies[action] = snapshot
            return
        except Exception:
            # Leave the handler before raising so the original is not in __context__.
            pass
        raise ValueError("Invalid authorization configuration") from None

    def check(self, actor: _Actor, action: str, resource: _Resource, context: _Context) -> Decision:
        """Evaluate once, stopping on the first failure, without performing the action."""
        conditions = self._policies.get(action) if _valid_id(action) else None
        if not conditions:
            return Decision(False, "missing_policy")

        try:
            if _async_callback(self._roles):
                return Decision(False, "invalid_roles")
            values = self._roles(actor)
            roles = _identifiers(values)
            if roles is None:
                return Decision(False, "invalid_roles")
            if not any(action in self._grants.get(role, ()) for role in roles):
                return Decision(False, "not_granted")
            for condition in conditions:
                if _async_callback(condition):
                    return Decision(False, "invalid_policy_result")
                result = condition(actor, action, resource, context)
                if result is False:
                    return Decision(False, "denied")
                if result is not True:
                    return Decision(False, "invalid_policy_result")
        except Exception:
            return Decision(False, "callback_error")
        return Decision(True, "allowed")
