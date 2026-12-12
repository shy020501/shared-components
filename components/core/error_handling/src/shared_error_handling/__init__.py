"""Convert exceptions to public error bodies without a web framework."""

import re
from typing import cast

__all__ = ["AppError", "to_response"]

_CODE = re.compile(r"[a-z][a-z0-9]*(?:_[a-z0-9]+)*")
_REQUEST_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")


class AppError(Exception):
    """An error whose code and message the host explicitly approves for publication."""

    def __init__(self, code: str, message: str, *, status: int = 400) -> None:
        if type(code) is not str or type(message) is not str:
            raise TypeError("code and message must be strings")
        if type(status) is not int:
            raise TypeError("status must be an integer")
        if not _CODE.fullmatch(code):
            raise ValueError("invalid error code")
        # Reject lone surrogates before a JSON encoder writes the body as UTF-8.
        if not message.strip() or re.search(r"[\ud800-\udfff]", message):
            raise ValueError("invalid public message")
        if not 400 <= status <= 599:
            raise ValueError("status must be between 400 and 599")
        super().__init__(code, message)
        self._code = code
        self._message = message
        self._status = status

    @property
    def code(self) -> str:
        return self._code

    @property
    def message(self) -> str:
        return self._message

    @property
    def status(self) -> int:
        return self._status


def to_response(exc: Exception, *, request_id: str | None = None) -> tuple[int, dict]:
    """Return a fresh status and body. Never render the exception or its cause."""
    if not issubclass(type(exc), Exception):
        raise TypeError("exc must be an Exception")
    if request_id is not None:
        if type(request_id) is not str:
            raise TypeError("request_id must be a string or None")
        if not _REQUEST_ID.fullmatch(request_id):
            raise ValueError("invalid request_id")

    # Inspect the actual type, even if an unknown exception proxies __class__.
    if issubclass(type(exc), AppError):
        public = cast(AppError, exc)
        status, code, message = public.status, public.code, public.message
    else:
        status, code, message = 500, "internal_error", "internal_error"

    body: dict = {"error": {"code": code, "message": message}}
    if request_id is not None:
        body["request_id"] = request_id
    return status, body
