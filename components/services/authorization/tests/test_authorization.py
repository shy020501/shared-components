"""Exercise the public boundary, including failures that must precede a host write."""

import asyncio
import gc
import inspect
import traceback
import weakref
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import FrozenInstanceError
from enum import Enum
from functools import partial
from unittest.mock import AsyncMock

import pytest
from shared_authorization import Authorizer, Decision


def allow(*args):
    return True


def fail(*args):
    raise RuntimeError("private-data")


def attempt(gate, actor, action="edit", resource=None, context=None):
    writes = []
    result = gate.check(actor, action, resource, context)
    if result:
        writes.append(resource)
    assert bool(result) is result.allowed
    return result, writes


@pytest.mark.parametrize(
    ("roles", "granted"),
    [
        ([], False),
        (["unknown"], False),
        (["reader"], False),
        (["editor"], True),
        (["reader", "editor", "unknown"], True),
        (["editor", "admin"], True),
    ],
)
@pytest.mark.parametrize("owner", [7, 8])
@pytest.mark.parametrize("org", [3, 4])
@pytest.mark.parametrize("veto", [True, False])
def test_grant_requires_unanimous_resource_approval(roles, granted, owner, org, veto):
    gate = Authorizer(
        {"reader": ["view"], "editor": {"edit"}, "admin": ("edit", "view")},
        {
            "edit": [
                lambda a, op, r, c: a["id"] == r["owner"],
                lambda a, op, r, c: a["org"] == r["org"],
                lambda a, op, r, c: not c["locked"],
                allow,
            ]
        },
        lambda a: a["roles"],
    )
    actor = {"id": 7, "org": 3, "roles": roles}
    document = {"owner": owner, "org": org}
    result, writes = attempt(gate, actor, "edit", document, {"locked": veto})
    expected = granted and owner == 7 and org == 3 and not veto
    assert result.allowed is expected
    assert result.reason == ("allowed" if expected else "denied" if granted else "not_granted")
    assert writes == ([document] if expected else [])


class Alias(str):
    def __hash__(self):
        return hash("edit")

    def __eq__(self, other):
        return True


@pytest.mark.parametrize("action", [None, 1, [], "", " ", "Edit", "edit ", "*", Alias("delete")])
def test_exact_action_before_callbacks(action):
    calls = []
    gate = Authorizer(
        {"editor": ["edit"]}, {"edit": [allow]}, lambda actor: calls.append(actor) or ["editor"]
    )
    assert attempt(gate, "user", action) == (Decision(False, "missing_policy"), [])
    assert not calls


@pytest.mark.parametrize("policies", [{}, {"edit": []}, {"view": [allow]}])
def test_grant_without_policy_is_insufficient(policies):
    gate = Authorizer({"editor": ["edit"]}, policies, lambda actor: ["editor"])
    assert attempt(gate, None) == (Decision(False, "missing_policy"), [])


@pytest.mark.parametrize("grants", [{}, {"editor": []}, {"editor": ["view", "*"]}])
def test_policy_without_grant_never_runs(grants):
    calls = []
    gate = Authorizer(grants, {"edit": [lambda *args: calls.append(args)]}, lambda a: ["editor"])
    assert attempt(gate, None) == (Decision(False, "not_granted"), [])
    assert not calls


@pytest.mark.parametrize(
    "roles",
    [
        "editor",
        b"editor",
        None,
        1,
        iter(["editor"]),
        {"editor": False, "reader": True},
        ["editor", 1],
        ["editor", ""],
        [" "],
        [Alias("editor")],
    ],
)
def test_malformed_roles_deny_even_with_a_valid_role(roles):
    gate = Authorizer({"editor": ["edit"]}, {"edit": [allow]}, lambda a: roles)
    assert attempt(gate, None) == (Decision(False, "invalid_roles"), [])


def test_role_flags_must_be_selected_explicitly():
    gate = Authorizer({"editor": {"edit": True}.keys()}, {"edit": (allow,)}, lambda a: a.keys())
    assert attempt(gate, {"editor": True}) == (Decision(True, "allowed"), [None])
    flags = {"reader": True, "editor": False}
    enabled = {key: True for key, value in flags.items() if value is True}
    assert attempt(gate, enabled) == (Decision(False, "not_granted"), [])


class TruthTrap:
    def __bool__(self):
        pytest.fail("must not coerce policy results")


@pytest.mark.parametrize("invalid", [1, 0, None, "yes", [], TruthTrap(), Decision(True, "allowed")])
def test_only_literal_true_can_grant(invalid):
    gate = Authorizer({"e": ["edit"]}, {"edit": [allow, lambda *args: invalid]}, lambda a: ["e"])
    assert attempt(gate, None) == (Decision(False, "invalid_policy_result"), [])


def gate_with_callback(role_callback, callback):
    return Authorizer(
        {"e": ["edit"]},
        {"edit": [allow if role_callback else callback]},
        callback if role_callback else lambda a: ["e"],
    )


@pytest.mark.parametrize("role_callback", [True, False])
def test_async_functions_and_callable_instances_rejected_before_call(role_callback):
    class AsyncPolicy:
        async def __call__(self, *args):
            pytest.fail("must not run")

    async def wrong(*args):
        pytest.fail("must not run")

    reason = "invalid_roles" if role_callback else "invalid_policy_result"
    mock = AsyncMock()
    for callback in (mock, wrong, AsyncPolicy(), partial(AsyncPolicy())):
        gate = gate_with_callback(role_callback, callback)
        assert attempt(gate, None) == (Decision(False, reason), [])
    mock.assert_not_called()


@pytest.mark.parametrize("role_callback", [True, False])
@pytest.mark.parametrize("scheduled", [True, False])
def test_borrowed_coroutine_is_still_runnable_after_denial(role_callback, scheduled):
    async def host_job():
        return "completed"

    async def host():
        job = host_job()
        task = asyncio.create_task(job) if scheduled else None
        borrowed = task.get_coro() if scheduled else job
        gate = gate_with_callback(role_callback, lambda *args: borrowed)
        reason = "invalid_roles" if role_callback else "invalid_policy_result"
        assert attempt(gate, None) == (Decision(False, reason), [])
        assert inspect.getcoroutinestate(borrowed) == inspect.CORO_CREATED
        assert await (task if scheduled else job) == "completed"

    asyncio.run(host())


class Cursor(Iterator, Sequence):
    def __init__(self, *items):
        self.items = items
        self.stream = iter(items)

    def __len__(self):
        return len(self.items)

    def __getitem__(self, key):
        return self.items[key]

    def __next__(self):
        return next(self.stream)


def test_one_shot_roles_never_grant_or_advance():
    roles = Cursor("editor")
    gate = Authorizer({"editor": ["edit"]}, {"edit": [allow]}, lambda a: roles)
    for _ in range(2):
        assert attempt(gate, None) == (Decision(False, "invalid_roles"), [])
    assert next(roles) == "editor"


def test_one_shot_configuration_cannot_drop_a_deny():
    actions = Cursor("edit")
    conditions = Cursor(lambda *args: False, allow)
    assert next(conditions) is conditions[0]
    with pytest.raises(ValueError):
        Authorizer({"editor": actions}, {"edit": [allow]}, lambda a: ["editor"])
    with pytest.raises(ValueError):
        Authorizer({"editor": ["edit"]}, {"edit": conditions}, lambda a: ["editor"])
    assert next(actions) == "edit"
    assert next(conditions) is allow


def test_one_shot_mapping_rejected_for_both_tables():
    class Table(Iterator, dict):
        def __next__(self):
            pytest.fail("must not consume iterator")

    with pytest.raises(ValueError):
        Authorizer(Table(editor=["edit"]), {"edit": [allow]}, lambda a: ["editor"])
    with pytest.raises(ValueError):
        Authorizer({"editor": ["edit"]}, Table(edit=[allow]), lambda a: ["editor"])


def test_collection_cannot_silently_skip_a_condition_or_role():
    class Truncated(list):
        def __iter__(self):
            return iter(self[1:])

    with pytest.raises(ValueError):
        Authorizer({"e": ["edit"]}, {"edit": Truncated([lambda *args: False, allow])}, allow)
    with pytest.raises(ValueError):
        Authorizer({"e": Truncated(["view", "edit"])}, {"edit": [allow]}, allow)
    gate = Authorizer({"e": ["edit"]}, {"edit": [allow]}, lambda a: Truncated([None, "e"]))
    assert attempt(gate, None) == (Decision(False, "invalid_roles"), [])


def test_mapping_is_not_a_policy_list_even_when_it_is_also_a_sequence():
    class Ambiguous(list, Mapping):
        pass

    with pytest.raises(ValueError):
        Authorizer({"e": ["edit"]}, {"edit": Ambiguous([allow])}, lambda a: ["e"])


def test_enum_requires_explicit_string_value():
    class Action(str, Enum):
        EDIT = "edit"

    gate = Authorizer({"e": ["edit"]}, {"edit": [allow]}, lambda a: ["e"])
    assert attempt(gate, None, Action.EDIT) == (Decision(False, "missing_policy"), [])
    assert attempt(gate, None, Action.EDIT.value) == (Decision(True, "allowed"), [None])


class BrokenList(list):
    def __iter__(self):
        yield "editor"
        fail()


@pytest.mark.parametrize(
    ("roles", "policy", "reason"),
    [
        (fail, allow, "callback_error"),
        (lambda a: BrokenList(), allow, "callback_error"),
        (lambda a: ["editor"], fail, "callback_error"),
        (lambda a: ["editor"], lambda: True, "callback_error"),
        (lambda a: ["editor"], lambda *args: False, "denied"),
    ],
)
def test_stop_on_failure_and_do_not_disclose(roles, policy, reason, capsys, caplog):
    calls = []
    gate = Authorizer(
        {"editor": ["edit"]}, {"edit": [allow, policy, lambda *args: calls.append(args)]}, roles
    )
    result, writes = attempt(gate, "private-data")
    assert (result, writes) == (Decision(False, reason), [])
    assert calls == []
    assert "private-data" not in repr((result, gate))
    assert capsys.readouterr() == ("", "")
    assert caplog.records == []


@pytest.mark.parametrize(
    "bad",
    [
        {"grants": []},
        {"grants": {" ": []}},
        {"grants": {1: []}},
        {"grants": {"editor": "edit"}},
        {"grants": {"editor": {"edit": False, "view": True}}},
        {"grants": {"editor": [""]}},
        {"grants": {"editor": [1]}},
        {"grants": {"editor": BrokenList()}},
        {"grants": {"editor": iter(["edit"])}},
        {"policies": None},
        {"policies": {"": [allow]}},
        {"policies": {1: []}},
        {"policies": {"edit": ""}},
        {"policies": {"edit": allow}},
        {"policies": {"edit": {allow}}},
        {"policies": {"edit": [allow, None]}},
        {"roles": None},
    ],
)
def test_invalid_configuration_rejected_before_callbacks(bad):
    calls = []
    options = {"grants": {}, "policies": {}, "roles": calls.append}
    with pytest.raises(ValueError) as exc:
        Authorizer(**(options | bad))
    assert not calls
    assert str(exc.value) == "Invalid authorization configuration"
    assert exc.value.__context__ is None
    assert exc.value.__cause__ is None


@pytest.mark.parametrize(
    ("construct", "message"),
    [
        (
            lambda: Authorizer({"editor": BrokenList()}, {}, allow),
            "Invalid authorization configuration",
        ),
        (lambda: Decision(True, "denied"), "Invalid authorization decision"),
    ],
)
def test_public_errors_do_not_display_active_host_exception(construct, message):
    try:
        raise RuntimeError("host-diagnostic")
    except RuntimeError:
        with pytest.raises(ValueError) as exc:
            construct()

    rendered = "".join(traceback.format_exception(exc.value))
    assert str(exc.value) == message
    assert message in rendered
    assert "host-diagnostic" not in rendered
    assert "private-data" not in rendered
    assert exc.value.__cause__ is None
    assert exc.value.__suppress_context__


def test_copied_rules_but_live_inputs_and_exact_callback_arguments():
    calls = []

    def active(actor, action, resource, context):
        calls.append((actor, action, resource, context))
        return context["active"]

    grants = {"editor": ["edit"]}
    policies = {"edit": [active], "delete": [allow]}
    gate = Authorizer(grants, policies, lambda a: a)
    grants["editor"].append("delete")
    policies["edit"].clear()
    grants.clear()
    policies.clear()

    actor, resource, context = ["editor"], object(), {"active": True}
    assert gate.check(actor, "edit", resource, context)
    assert calls == [(actor, "edit", resource, context)]
    assert not gate.check(actor, "delete", resource, context)
    context["active"] = False
    assert gate.check(actor, "edit", resource, context).reason == "denied"
    actor.clear()
    assert gate.check(actor, "edit", resource, context).reason == "not_granted"
    assert len(calls) == 2


def test_results_are_immutable_and_do_not_retain_requests():
    class Request:
        pass

    gate = Authorizer({"e": ["edit"]}, {"edit": [allow]}, lambda a: ["e"])
    policy_error = Authorizer({"e": ["edit"]}, {"edit": [fail]}, lambda a: ["e"])
    refs, decisions = [], []
    for _ in range(100):
        request = Request()
        refs.append(weakref.ref(request))
        for checker in (gate, policy_error):
            decisions.append(checker.check(request, "edit", request, request))
        del request
    gc.collect()
    assert all(ref() is None for ref in refs)
    with pytest.raises(FrozenInstanceError):
        decisions[-1].allowed = True
    with pytest.raises(FrozenInstanceError):
        decisions[0].reason = "denied"


@pytest.mark.parametrize(
    "allowed, reason",
    [(1, "allowed"), (False, "allowed"), (True, "denied"), (False, "private-data"), (False, None)],
)
def test_decision_rejects_invalid_values(allowed, reason):
    with pytest.raises(ValueError, match="^Invalid authorization decision$"):
        Decision(allowed, reason)


def test_borrowed_awaitable_collection_is_rejected_without_cleanup():
    class Pending(list):
        def __await__(self):
            pytest.fail("must not await a borrowed object")

        def close(self):
            pytest.fail("must not close a borrowed object")

    borrowed = Pending(["editor"])
    gate = Authorizer({"editor": ["edit"]}, {"edit": [allow]}, lambda a: borrowed)
    assert attempt(gate, None) == (Decision(False, "invalid_roles"), [])
    gate = Authorizer(
        {"editor": ["edit"]}, {"edit": [lambda *args: borrowed]}, lambda a: ["editor"]
    )
    assert attempt(gate, None) == (Decision(False, "invalid_policy_result"), [])


def test_process_signal_propagates_before_write():
    def stop(*args):
        raise KeyboardInterrupt

    gate = Authorizer({"editor": ["edit"]}, {"edit": [stop]}, lambda a: ["editor"])
    with pytest.raises(KeyboardInterrupt):
        attempt(gate, None)
