"""The host appends to a revision log only after a positive decision."""

from shared_authorization import Authorizer


def main():
    gate = Authorizer(
        grants={"editor": {"edit"}},
        policies={
            "edit": [
                lambda a, op, r, c: a["id"] == r["owner"],
                lambda a, op, r, c: a["org"] == r["org"],
            ]
        },
        roles=lambda a: a["roles"],
    )
    actor = {"id": 7, "org": 1, "roles": ["editor"]}
    revisions = []
    for document, expected in [
        ({"id": 1, "owner": 7, "org": 1}, True),
        ({"id": 2, "owner": 7, "org": 2}, False),
        ({"id": 3, "owner": 8, "org": 1}, False),
    ]:
        result = gate.check(actor, "edit", document, {})
        if result:
            revisions.append(document["id"])
        if result.allowed is not expected:
            raise RuntimeError("unexpected access decision")
    if revisions != [1]:
        raise RuntimeError("unexpected revision log")
    print("updated", revisions)


if __name__ == "__main__":
    main()
