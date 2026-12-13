"""Keep the organization boundary while adding explicit document assignments."""

from dataclasses import dataclass

from shared_authorization import Authorizer, Policy


@dataclass(frozen=True)
class Member:
    identifier: int
    organization: int
    roles: tuple[str, ...]


@dataclass(frozen=True)
class Document:
    identifier: int
    owner: int
    organization: int


def owner(actor, action, resource, context):
    return actor.identifier == resource.owner


def assigned_or_owner(actor, action, resource, context):
    return owner(actor, action, resource, context) or resource.identifier in context


def make_gate(condition: Policy[Member, Document, frozenset[int]]):
    return Authorizer(
        grants={"editor": ("edit",)},
        policies={"edit": (lambda a, op, r, c: a.organization == r.organization, condition)},
        roles=lambda member: member.roles,
    )


def main():
    member = Member(7, 1, ("editor",))
    assigned = frozenset({2, 3})  # The host looked these up for this member and action.
    documents = [Document(1, 7, 1), Document(2, 8, 1), Document(3, 8, 2)]
    for condition, expected in [(owner, [1]), (assigned_or_owner, [1, 2])]:
        gate = make_gate(condition)
        revisions = []
        for document in documents:
            if gate.check(member, "edit", document, assigned):
                revisions.append(document.identifier)
        if revisions != expected:
            raise RuntimeError("unexpected revision log")
        print(condition.__name__, revisions)


if __name__ == "__main__":
    main()
