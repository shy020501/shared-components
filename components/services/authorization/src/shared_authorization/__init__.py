"""Synchronous access decisions for host-defined actors and resources."""

from __future__ import annotations

import inspect
from collections.abc import Callable, Collection, Mapping, Sequence
from dataclasses import dataclass
from types import CoroutineType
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
        raise ValueError("Invalid authorization decision")

    def __bool__(self) -> bool:
        return self.allowed


def _valid_id(value: object) -> bool:
    # Do not dispatch a subclass's equality or hashing during a permission lookup.
    return type(value) is str and bool(value.strip())


def _identifiers(values: object) -> frozenset[str] | None:
    if (
        not isinstance(values, Collection)
        or isinstance(values, (str, bytes, bytearray, memoryview, Mapping))
        or inspect.isawaitable(values)
    ):
        return None
    result = set()
    for value in values:
        if not _valid_id(value):
            return None
        result.add(value)
    return frozenset(result)


def _discard_coroutine(value: object) -> None:
    # A mistaken async callback must neither run nor leak an unawaited coroutine.
    if type(value) is CoroutineType and inspect.getcoroutinestate(value) == inspect.CORO_CREATED:
        value.close()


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
                    or isinstance(conditions, (str, bytes, bytearray, memoryview))
                ):
                    raise ValueError
                snapshot = tuple(conditions)
                if not all(callable(condition) for condition in snapshot):
                    raise ValueError
                self._policies[action] = snapshot
        except Exception:
            raise ValueError("Invalid authorization configuration") from None

    def check(self, actor: _Actor, action: str, resource: _Resource, context: _Context) -> Decision:
        """Evaluate once, stopping on the first failure, without performing the action."""
        conditions = self._policies.get(action) if _valid_id(action) else None
        if not conditions:
            return Decision(False, "missing_policy")

        try:
            values = self._roles(actor)
            roles = _identifiers(values)
            if roles is None:
                _discard_coroutine(values)
                return Decision(False, "invalid_roles")
            if not any(action in self._grants.get(role, ()) for role in roles):
                return Decision(False, "not_granted")
            for condition in conditions:
                result = condition(actor, action, resource, context)
                if result is False:
                    return Decision(False, "denied")
                if result is not True:
                    _discard_coroutine(result)
                    return Decision(False, "invalid_policy_result")
        except Exception:
            return Decision(False, "callback_error")
        return Decision(True, "allowed")
