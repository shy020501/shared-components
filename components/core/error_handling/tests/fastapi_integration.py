"""Exercise the public contract from a consumer with real FastAPI handlers."""

import asyncio
from http import HTTPStatus
from uuid import uuid4

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from shared_error_handling import AppError, to_response


def test_registered_http_handlers():
    app = FastAPI(debug=False)

    async def respond(request: Request, exc: Exception):
        status, body = to_response(exc, request_id="host-17")
        return JSONResponse(body, status_code=status)

    app.add_exception_handler(AppError, respond)
    app.add_exception_handler(Exception, respond)

    class MissingItem(AppError):
        status = 200
        code = "Bad.Code"

        @property
        def message(self):
            return object()

    class Uninitialized(AppError):
        def __init__(self):
            Exception.__init__(self, "private diagnostic")

    @app.get("/items/{item}")
    async def get_item(item: str):
        if item == "ok":
            return {"available": True}
        if item == "missing":
            raise MissingItem("missing", "Missing.", status=HTTPStatus.NOT_FOUND)
        if item == "uninitialized":
            raise Uninitialized()
        try:
            raise FileNotFoundError("private/path")
        except FileNotFoundError as cause:
            if item == "empty":
                raise AppError("empty", "재고 없음", status=409) from cause
            raise RuntimeError(uuid4().hex) from cause

    async def exercise():
        transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            ok = await client.get("/items/ok")
            assert ok.status_code == 200 and ok.json() == {"available": True}
            for item, status, code, message in (
                ("empty", 409, "empty", "재고 없음"),
                ("missing", 404, "missing", "Missing."),
                ("uninitialized", 500, "internal_error", "internal_error"),
                ("unexpected", 500, "internal_error", "internal_error"),
            ):
                response = await client.get(f"/items/{item}")
                assert response.status_code == status
                assert response.headers["content-type"] == "application/json"
                assert response.json() == {
                    "error": {"code": code, "message": message},
                    "request_id": "host-17",
                }

    asyncio.run(exercise())
