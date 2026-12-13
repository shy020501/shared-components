"""Private HTTP API for one trusted caller. No user-supplied filesystem paths."""

import asyncio
import hashlib
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory

from aiohttp import web
from backend import CHUNK, Backend, drain, file_io


@web.middleware
async def errors(request, handler):
    try:
        return await handler(request)
    except web.HTTPException:
        raise
    except Exception:
        # Never hand driver diagnostics or local paths to aiohttp's debug page.
        logging.getLogger(__name__).error("backend request failed")
        stream = request.get("download")
        if stream is None:
            return web.Response(status=500, text="internal error")
        if request.transport is not None:
            request.transport.abort()
        return stream


@asynccontextmanager
async def serve(backend: Backend):
    active = set()
    stopping = False

    @web.middleware
    async def track(request, handler):
        if stopping:
            raise web.HTTPServiceUnavailable()
        task = asyncio.current_task()
        active.add(task)
        try:
            return await handler(request)
        finally:
            active.remove(task)

    async def shutdown():
        try:
            await runner.cleanup()
        finally:
            # aiohttp can close a connection without joining its handler.
            # This includes PUT staging before the task manager takes over.
            if active:
                for task in active:
                    task.cancel()
                await asyncio.wait(active)

    async def upload(request):
        if "Content-Encoding" in request.headers:
            raise web.HTTPUnsupportedMediaType()
        digest = hashlib.sha256()
        size = 0
        output = NamedTemporaryFile(dir=backend.scratch, delete=False)
        source = Path(output.name)
        try:
            with output:
                async for chunk in request.content.iter_chunked(CHUNK):
                    await file_io(output.write, chunk)
                    digest.update(chunk)
                    size += len(chunk)
            task = backend.submit(request.match_info["request"], source, size, digest.hexdigest())
        except BaseException:
            source.unlink(missing_ok=True)
            raise
        return web.json_response({"task": task}, status=202)

    async def inspect_task(request):
        task = request.match_info["task"]
        try:
            if request.method == "DELETE":
                return web.json_response({"accepted": backend.cancel(task)})
            view = backend.tasks.get(task)
        except KeyError:
            raise web.HTTPNotFound() from None
        return web.json_response({"status": view.status, "progress": view.progress})

    async def forget(request):
        try:
            forgotten = backend.tasks.forget(request.match_info["task"])
        except KeyError:
            raise web.HTTPNotFound() from None
        return web.json_response({"forgotten": forgotten})

    async def download(request):
        row = await backend.result(request.match_info["request"])
        if not row:
            raise web.HTTPNotFound()
        with TemporaryDirectory(dir=backend.scratch) as folder:
            copy = Path(folder) / "download"
            await file_io(backend.store.download_to, row.object_key, copy)
            response = web.StreamResponse(headers={"X-SHA256": row.digest})
            response.content_length = row.size_bytes
            request["download"] = response
            await response.prepare(request)
            with copy.open("rb") as stream:
                while chunk := await file_io(stream.read, CHUNK):
                    await response.write(chunk)
            await response.write_eof()
            return response

    app = web.Application(middlewares=[track, errors])
    path = "/results/{request:[A-Za-z0-9_-]{1,64}}"
    app.router.add_put(path, upload)
    app.router.add_get(path, download, allow_head=False)
    app.router.add_get("/tasks/{task}", inspect_task, allow_head=False)
    app.router.add_delete("/tasks/{task}", inspect_task)
    app.router.add_delete("/tasks/{task}/record", forget)
    runner = web.AppRunner(app, access_log=None, auto_decompress=False)
    await runner.setup()
    try:
        await web.TCPSite(runner, "127.0.0.1", 0).start()
        yield f"http://127.0.0.1:{runner.addresses[0][1]}"
    finally:
        stopping = True
        await drain(shutdown())
