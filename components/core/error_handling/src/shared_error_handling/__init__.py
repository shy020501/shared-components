"""Convert exceptions to public error bodies without a web framework."""

import re
from collections.abc import Iterator
from types import MemberDescriptorType
from typing import NamedTuple, cast

__all__ = ["AppError", "to_response"]

_CODE = re.compile(r"[a-z][a-z0-9]*(?:_[a-z0-9]+)*")
_REQUEST_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9._:-]{0,127}")


class _Fields(NamedTuple):
    status: int
    code: str
    message: str


_INTERNAL = _Fields(500, "internal_error", "internal_error")


class AppError(Exception):
    """An error whose code and message the host explicitly approves for publication."""

    __slots__ = ("__fields",)
    __fields: MemberDescriptorType

    def __init__(self, code: str, message: str, *, status: int = 400) -> None:
        if type(code) is not str or type(message) is not str:
            raise TypeError("code and message must be strings")
        if type(status) is bool or not issubclass(type(status), int):
            raise TypeError("status must be an integer")
        if not _CODE.fullmatch(code):
            raise ValueError("invalid error code")
        # Reject lone surrogates before a JSON encoder writes the body as UTF-8.
        if not message.strip() or re.search(r"[\ud800-\udfff]", message):
            raise ValueError("invalid public message")
        # Use the stored integer even if a subclass overrides __int__ or comparisons.
        status = int.__int__(status)
        if not 400 <= status <= 599:
            raise ValueError("status must be between 400 and 599")
        super().__init__(code, message)
        # Use the base slot directly, bypassing subclass attribute hooks in both directions.
        AppError.__fields.__set__(self, _Fields(status, code, message))

    def _validated(self) -> _Fields:
        try:
            return AppError.__fields.__get__(self)
        except AttributeError:
            # An exception subclass may have skipped AppError.__init__.
            return _INTERNAL

    @property
    def code(self) -> str:
        return AppError._validated(self).code

    @property
    def message(self) -> str:
        return AppError._validated(self).message

    @property
    def status(self) -> int:
        return AppError._validated(self).status

    def __reduce__(self):
        # Subclasses may have their own constructor signature or derive status themselves.
        cls, args, *state = super().__reduce__()
        # BaseException includes the instance dictionary but omits subclass slots.
        # Keep both in the state so pickle/deepcopy can memoize the new error first.
        slots = {}
        for key, descriptor in _host_slots(cls):
            try:
                slots[key] = descriptor.__get__(self)
            except AttributeError:
                continue  # Leave uninitialized slots unset.
        if slots:
            state = [(state[0] if state else {}, slots)]
        return (_restore_error, (cls, AppError._validated(self), args), *state)

    def __setstate__(self, state) -> None:
        attributes, slots = state if isinstance(state, tuple) else (state, {})
        object.__getattribute__(self, "__dict__").update(attributes)
        if slots:
            for key, descriptor in _host_slots(type(self)):
                if key in slots:
                    descriptor.__set__(self, slots[key])


def _host_slots(cls: type[AppError]) -> Iterator[tuple[tuple[type, str], MemberDescriptorType]]:
    # Look up the real descriptors, including mangled private names and shadowed slots.
    # AppError's own slot is always reconstructed separately from validated fields.
    for owner in cls.__mro__:
        if owner is AppError or "__slots__" not in vars(owner):
            continue
        for name, member in vars(owner).items():
            if type(member) is MemberDescriptorType and member.__objclass__ is owner:
                yield (owner, name), member


def _restore_error(cls: type[AppError], fields: _Fields, args: tuple) -> AppError:
    error = Exception.__new__(cls)
    AppError.__init__(error, fields.code, fields.message, status=fields.status)
    # Diagnostic arguments may have changed independently of the verified public fields.
    Exception.__init__(error, *args)
    return error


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
        status, code, message = AppError._validated(cast(AppError, exc))
    else:
        status, code, message = _INTERNAL

    body: dict = {"error": {"code": code, "message": message}}
    if request_id is not None:
        body["request_id"] = request_id
    return status, body
