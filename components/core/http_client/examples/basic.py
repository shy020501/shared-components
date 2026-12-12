"""Run both lifetimes without network access."""

import asyncio

import httpx
from shared_http_client import AsyncHttpClient, HttpClient

URL = "https://example.invalid/items"


def respond(request: httpx.Request) -> httpx.Response:
    if request.headers.get("X-App") != "demo" or request.url.params.get("page") != "1":
        return httpx.Response(400)
    return httpx.Response(200, json={"items": [1, 2]})


async def fetch() -> int:
    async with AsyncHttpClient(
        timeout=2, headers={"X-App": "demo"}, transport=httpx.MockTransport(respond)
    ) as client:
        response = await client.request("GET", URL, params={"page": 1})
        return len(response.json()["items"])


if __name__ == "__main__":
    with HttpClient(
        timeout=2, headers={"X-App": "demo"}, transport=httpx.MockTransport(respond)
    ) as client:
        response = client.request("GET", URL, params={"page": 1})
        print("sync", len(response.json()["items"]))
    print("async", asyncio.run(fetch()))
