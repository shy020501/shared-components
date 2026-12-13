"""Host-owned HTTP handlers and an in-process ASGI smoke test."""

import asyncio
from uuid import uuid4

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from shared_error_handling import AppError, to_response


def create_app() -> FastAPI:
    app = FastAPI(debug=False)

    async def handle_error(request: Request, exc: Exception) -> JSONResponse:
        # Generate a public identifier locally. Do not reflect untrusted headers.
        status, body = to_response(exc, request_id=uuid4().hex)
        return JSONResponse(content=body, status_code=status)

    app.add_exception_handler(AppError, handle_error)
    app.add_exception_handler(Exception, handle_error)

    @app.get("/items/{item_id}")
    async def get_item(item_id: str) -> dict:
        if item_id == "missing":
            raise AppError("not_found", "Item not found.", status=404)
        if item_id == "broken":
            raise RuntimeError("unexpected failure")
        return {"item": item_id}

    return app


async def main() -> None:
    transport = httpx.ASGITransport(app=create_app(), raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        ok = await client.get("/items/17")
        assert ok.status_code == 200 and ok.json() == {"item": "17"}
        for item, status, code, message in (
            ("missing", 404, "not_found", "Item not found."),
            ("broken", 500, "internal_error", "internal_error"),
        ):
            response = await client.get(f"/items/{item}")
            assert response.status_code == status
            body = response.json()
            assert len(body.pop("request_id")) == 32
            assert body == {"error": {"code": code, "message": message}}
            print(status, code)


if __name__ == "__main__":
    asyncio.run(main())
