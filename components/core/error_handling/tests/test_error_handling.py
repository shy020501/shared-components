import copy
import json
import multiprocessing
import pickle
from concurrent.futures import ProcessPoolExecutor
from http import HTTPStatus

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


def test_text_requires_builtin_strings():
    class Label(str):
        pass

    with pytest.raises(TypeError):
        AppError(Label("bad"), "Invalid.")
    with pytest.raises(TypeError):
        AppError("bad", Label("Invalid."))
    with pytest.raises(TypeError):
        to_response(Exception(), request_id=Label("req"))


def test_http_status_is_normalized():
    error = AppError("missing", "Missing.", status=HTTPStatus.NOT_FOUND)
    status, _ = to_response(error)
    assert type(status) is type(error.status) is int
    assert status == error.status == 404
    with pytest.raises(ValueError):
        AppError("missing", "Missing.", status=HTTPStatus.OK)


def test_status_uses_integer_value_even_with_custom_conversion():
    class Status(int):
        def __int__(self):
            return 200

    assert AppError("bad", "Invalid.", status=Status(400)).status == 400
    with pytest.raises(ValueError):
        AppError("bad", "Invalid.", status=Status(600))


def test_subclass_cannot_replace_validated_response_fields():
    class MissingItem(AppError):
        status = 200
        code = "invalid code"

        @property
        def message(self):
            return object()

    error = MissingItem("missing", "Missing.", status=404)
    status, body = to_response(error)
    assert status == 404
    assert json.loads(json.dumps(body)) == {"error": {"code": "missing", "message": "Missing."}}


def test_subclass_accessors_are_never_called():
    class Unreadable(AppError):
        def __setattr__(self, name, value):
            raise AssertionError("initialization must not invoke subclass setters")

        def __getattribute__(self, name):
            raise AssertionError("response must not invoke subclass accessors")

    assert to_response(Unreadable("bad", "Invalid.")) == (
        400,
        {"error": {"code": "bad", "message": "Invalid."}},
    )


def test_uninitialized_subclass_gets_safe_fallback():
    class Uninitialized(AppError):
        def __init__(self):
            Exception.__init__(self, "private diagnostic")

        status = 200
        code = "unvalidated"
        message = "private diagnostic"

    assert to_response(Uninitialized(), request_id="req-1") == (
        500,
        {"error": {"code": "internal_error", "message": "internal_error"}, "request_id": "req-1"},
    )


def test_copy_and_pickle_preserve_keyword_only_status():
    error = AppError("missing", "Missing.", status=404)
    for restored in (copy.copy(error), copy.deepcopy(error), pickle.loads(pickle.dumps(error))):
        assert restored is not error
        assert restored.status == 404
        assert to_response(restored) == to_response(error)


class _MissingItem(AppError):
    def __init__(self, code, message):
        super().__init__(code, message, status=404)


class _ReadOnlyMissing(_MissingItem):
    def __setattr__(self, name, value):
        raise AssertionError("restoration must not call subclass setters")


def test_read_only_subclass_round_trip():
    error = _ReadOnlyMissing("missing", "Missing.")
    restored = pickle.loads(pickle.dumps(error))
    assert type(restored) is _ReadOnlyMissing
    assert restored.args == error.args
    assert to_response(restored) == to_response(error)


def _raise_missing_item():
    raise _MissingItem("missing", "Missing.")


@pytest.mark.parametrize("restore", [copy.copy, copy.deepcopy, pytest.param(None, id="pickle")])
def test_subclass_round_trip_without_status_parameter(restore):
    error = _MissingItem("missing", "Missing.")
    error.args = ("diagnostic",)
    error.details = ["extra"]
    restored = restore(error) if restore else pickle.loads(pickle.dumps(error))
    assert restored is not error
    assert type(restored) is _MissingItem
    assert restored.args == error.args
    assert restored.details == error.details
    assert (restored.details is error.details) == (restore is copy.copy)
    assert to_response(restored) == (404, {"error": {"code": "missing", "message": "Missing."}})


def test_subclass_crosses_process_boundary_without_breaking_pool():
    with ProcessPoolExecutor(
        max_workers=1, mp_context=multiprocessing.get_context("spawn")
    ) as pool:
        with pytest.raises(_MissingItem) as caught:
            pool.submit(_raise_missing_item).result(timeout=30)
        assert to_response(caught.value) == (
            404,
            {"error": {"code": "missing", "message": "Missing."}},
        )
        assert pool.submit(abs, -17).result(timeout=30) == 17


class _OrderError(AppError):
    __slots__ = ("__details", "metadata", "unset")

    def __init__(self, order_id):
        super().__init__("missing", "Missing.", status=404)
        self.__details = [order_id]
        self.metadata = self.__details

    def details(self):
        return self.__details


class _MissingOrder(_OrderError):
    __slots__ = ("order_id", "__region")

    def __init__(self, order_id):
        super().__init__(order_id)
        self.args = (order_id,)
        self.order_id = order_id
        self.__region = "west"
        self.lookup = self.metadata

    def region(self):
        return self.__region


def _assert_missing_order(error):
    assert type(error) is _MissingOrder
    assert error.order_id == "order-17"
    assert error.args == (error.order_id,)
    assert error.region() == "west"
    assert error.lookup == ["order-17"]
    assert error.lookup is error.metadata is error.details()
    assert not hasattr(error, "unset")
    assert to_response(error) == (404, {"error": {"code": "missing", "message": "Missing."}})


@pytest.mark.parametrize("restore", [copy.copy, copy.deepcopy, pytest.param(None, id="pickle")])
def test_inherited_slots_and_instance_dictionary_round_trip(restore):
    error = _MissingOrder("order-17")
    error.metadata.append(error)
    restored = restore(error) if restore else pickle.loads(pickle.dumps(error))
    assert restored is not error
    assert (restored.metadata is error.metadata) == (restore is copy.copy)
    assert restored.metadata.pop() is (error if restore is copy.copy else restored)
    _assert_missing_order(restored)


class _RetryError(AppError):
    __slots__ = ("retryable",)

    def __init__(self, code, message, *, status=503):
        super().__init__(code, message, status=status)
        self.retryable = status == 503


def test_slots_without_instance_attributes_preserve_false_values():
    error = _RetryError("busy", "Busy.", status=429)
    for restored in (copy.copy(error), copy.deepcopy(error), pickle.loads(pickle.dumps(error))):
        assert restored.retryable is False
        assert to_response(restored) == (429, {"error": {"code": "busy", "message": "Busy."}})


def _raise_retry_error():
    raise _RetryError("unavailable", "Try later.")


def _raise_missing_order():
    raise _MissingOrder("order-17")


def test_process_pool_consumer_can_look_up_missing_order():
    with ProcessPoolExecutor(
        max_workers=1, mp_context=multiprocessing.get_context("spawn")
    ) as pool:
        with pytest.raises(_MissingOrder) as caught:
            pool.submit(_raise_missing_order).result(timeout=30)
        _assert_missing_order(caught.value)
        with pytest.raises(_RetryError) as retry:
            pool.submit(_raise_retry_error).result(timeout=30)
        assert retry.value.retryable is True
        assert to_response(retry.value) == (
            503,
            {"error": {"code": "unavailable", "message": "Try later."}},
        )
        assert pool.submit(str.upper, caught.value.order_id).result(timeout=30) == "ORDER-17"
