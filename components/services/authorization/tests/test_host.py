"""A host owns both data models and all protected state changes."""

from dataclasses import dataclass

import pytest
from shared_authorization import Authorizer, Policy


@dataclass(frozen=True)
class Member:
    account: int
    team: int
    privileges: tuple[str, ...]


def save(gate, actor, document, context, events):
    if gate.check(actor, "edit", document, context):
        events.append(document["id"])


@pytest.mark.parametrize("model", ["mapping", "member"])
def test_host_swaps_one_policy_and_writes_exactly_once_per_allow(model):
    if model == "mapping":
        actor = {"id": 7, "org": 2, "roles": ["editor"]}

        def roles(a):
            return a["roles"]

        def owner(a, op, r, c):
            return a["id"] == r["owner"]

        def same_org(a, op, r, c):
            return a["org"] == r["org"]

    else:
        actor = Member(7, 2, ("editor",))

        def roles(a):
            return a.privileges

        def owner(a, op, r, c):
            return a.account == r["owner"]

        def same_org(a, op, r, c):
            return a.team == r["org"]

    def delegated(a, op, r, c):
        return owner(a, op, r, c) or r["id"] in c["assigned"]

    def gate(condition: Policy):
        return Authorizer({"editor": ["edit"]}, {"edit": [same_org, condition]}, roles)

    strict, extended = gate(owner), gate(delegated)
    document = {"id": 9, "org": 2, "owner": 8}
    history = []
    for checker, record, context, writes in [
        (strict, document, {"assigned": [9]}, 0),
        (strict, document | {"owner": 7}, {}, 1),
        (extended, document, {"assigned": [9]}, 1),
        (extended, document | {"org": 3}, {"assigned": [9]}, 0),
        (extended, document, {"assigned": []}, 0),
        (extended, document, {}, 0),
        (strict, document, {"assigned": [9]}, 0),
    ]:
        before = len(history)
        save(checker, actor, record, context, history)
        assert len(history) - before == writes
    assert history == [9, 9]
