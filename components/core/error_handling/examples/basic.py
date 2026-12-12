"""Run with only shared_error_handling and the Python standard library."""

import json

from shared_error_handling import AppError, to_response


def main() -> None:
    error = AppError("not_found", "Item not found.", status=404)
    status, body = to_response(error, request_id="req-17")
    assert status == 404
    assert body == {
        "error": {"code": "not_found", "message": "Item not found."},
        "request_id": "req-17",
    }
    print(status, json.dumps(body))

    status, body = to_response(RuntimeError())
    assert status == 500
    assert body == {"error": {"code": "internal_error", "message": "internal_error"}}
    print(status, json.dumps(body))


if __name__ == "__main__":
    main()
