import json

import pytest
import shared_error_handling
from shared_error_handling import AppError, to_response


def test_public_api_and_defaults():
    assert set(shared_error_handling.__all__) == {"AppError", "to_response"}
    error = AppError("bad_input", "Check input.")
    assert isinstance(error, Exception)
    assert (error.code, error.message, error.status) == ("bad_input", "Check input.", 400)
    expected = (400, {"error": {"code": "bad_input", "message": "Check input."}})
    assert to_response(error) == to_response(error, request_id=None) == expected
    with pytest.raises(TypeError):
        AppError("bad_input", "Check input.", 422)
    with pytest.raises(TypeError):
        to_response(error, "req-1")


@pytest.mark.parametrize("status", [400, 401, 499, 500, 599])
def test_status_and_json(status):
    message = '항목 "A"\n다시 시도하세요. 🧭'
    error = AppError("item_2_missing", message, status=status)
    actual, body = to_response(error, request_id="Req_1:abc.def-000")
    assert actual == status
    assert json.loads(json.dumps(body, ensure_ascii=False).encode("utf-8")) == {
        "error": {"code": "item_2_missing", "message": message},
        "request_id": "Req_1:abc.def-000",
    }


@pytest.mark.parametrize("status", [-1, 0, 200, 399, 600])
def test_bad_status(status):
    with pytest.raises(ValueError):
        AppError("bad", "Invalid.", status=status)


@pytest.mark.parametrize("status", [True, False, 400.0, "400", None])
def test_status_type(status):
    with pytest.raises(TypeError):
        AppError("bad", "Invalid.", status=status)


@pytest.mark.parametrize(
    "code", ["", " ", "Bad", "3bad", "_bad", "bad_", "a__b", "a-b", "오류", "a\n", "a.b", "a b"]
)
def test_invalid_code(code):
    with pytest.raises(ValueError, match="^invalid error code$"):
        AppError(code, "Invalid.")


@pytest.mark.parametrize("message", ["", " \n\t", "\ud800", "end\udfff"])
def test_invalid_message(message):
    with pytest.raises(ValueError, match="^invalid public message$"):
        AppError("bad", message)


@pytest.mark.parametrize("value", [1, True, b"text", {}, object()])
def test_text_fields_require_strings(value):
    with pytest.raises(TypeError):
        AppError(value, "Invalid.")
    with pytest.raises(TypeError):
        AppError("bad", value)
    with pytest.raises(TypeError):
        to_response(Exception(), request_id=value)


@pytest.mark.parametrize("request_id", ["", " ", ".abc", "a b", "a\r\n", "a/b", "한", "x" * 129])
def test_invalid_request_id(request_id):
    with pytest.raises(ValueError, match="^invalid request_id$"):
        to_response(RuntimeError(), request_id=request_id)


@pytest.mark.parametrize("request_id", ["0", "X" * 128])
def test_unknown_error_retains_only_valid_request_id(request_id):
    status, body = to_response(FileNotFoundError("private/path"), request_id=request_id)
    assert status == 500
    assert body == {
        "error": {"code": "internal_error", "message": "internal_error"},
        "request_id": request_id,
    }


@pytest.mark.parametrize("value", [None, "error", Exception, KeyboardInterrupt()])
def test_requires_exception(value):
    with pytest.raises(TypeError):
        to_response(value)


@pytest.mark.parametrize("field", ["code", "message", "status"])
def test_public_fields_are_read_only(field):
    with pytest.raises(AttributeError):
        setattr(AppError("bad", "Invalid."), field, None)


def test_only_explicit_public_data_survives_chaining():
    class MissingItem(AppError):
        def __str__(self):
            raise AssertionError("must not render the exception")

    try:
        try:
            raise FileNotFoundError("private/path")
        except FileNotFoundError as cause:
            raise MissingItem("missing", "Not found.", status=404) from cause
    except MissingItem as exc:
        exc.args = ("private diagnostic",)
        assert to_response(exc) == (404, {"error": {"code": "missing", "message": "Not found."}})


def test_unknown_exception_does_not_control_identification_or_rendering():
    class Unknown(Exception):
        @property
        def __class__(self):
            return AppError

        def __str__(self):
            raise AssertionError("must not render the exception")

        def __repr__(self):
            raise AssertionError("must not inspect the exception")

    assert to_response(Unknown()) == (
        500,
        {"error": {"code": "internal_error", "message": "internal_error"}},
    )


@pytest.mark.parametrize("error", [RuntimeError(), AppError("bad", "Invalid.")])
def test_responses_are_independent(error):
    expected = to_response(error)
    _, body = to_response(error, request_id="one")
    body["error"].clear()
    assert to_response(error) == expected
    assert "request_id" not in expected[1] and expected[1]["error"]


def test_builtin_field_types_are_exact():
    class Label(str):
        pass

    class Status(int):
        pass

    with pytest.raises(TypeError):
        AppError(Label("bad"), "Invalid.")
    with pytest.raises(TypeError):
        AppError("bad", Label("Invalid."))
    with pytest.raises(TypeError):
        AppError("bad", "Invalid.", status=Status(400))
    with pytest.raises(TypeError):
        to_response(Exception(), request_id=Label("req"))
