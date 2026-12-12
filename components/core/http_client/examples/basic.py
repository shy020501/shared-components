"""Run both lifetimes without network access."""

import asyncio

import httpx
from shared_http_client import AsyncHttpClient, HttpClient

URL = "https://example.invalid/items"


def respond(request: httpx.Request) -> httpx.Response:
    if request.method == "POST":
        return httpx.Response(201, stream=httpx.ByteStream(request.content))
    if request.headers.get("X-App") != "demo" or request.url.params.get("page") != "1":
        return httpx.Response(400)
    return httpx.Response(200, json={"items": [1, 2]})


async def upload():
    for part in (b"ab", b"cd"):
        yield part


async def fetch() -> int:
    async with AsyncHttpClient(
        timeout=2, headers={"X-App": "demo"}, transport=httpx.MockTransport(respond)
    ) as client:
        response = await client.request("GET", URL, params={"page": 1})
        async with client.stream("POST", URL, content=upload(), max_response_bytes=4) as result:
            assert result.status_code == 201
            assert b"".join([part async for part in result.body]) == b"abcd"
        return len(response.json()["items"])


if __name__ == "__main__":
    with HttpClient(
        timeout=2, headers={"X-App": "demo"}, transport=httpx.MockTransport(respond)
    ) as client:
        response = client.request("GET", URL, params={"page": 1})
        parts = (part for part in (b"ab", b"cd"))
        with client.stream("POST", URL, content=parts, max_response_bytes=4) as result:
            assert result.status_code == 201
            assert b"".join(result.body) == b"abcd"
        print("sync", len(response.json()["items"]))
    print("async", asyncio.run(fetch()))
