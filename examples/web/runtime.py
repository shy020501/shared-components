"""Read deployment settings at startup. Do not log driver exceptions or request data."""

import asyncio
import logging
import os
import sys
import time
from pathlib import Path

import uvicorn
from server import Policy, application, migrate
from sqlalchemy import URL, text
from sqlalchemy.exc import SQLAlchemyError


async def run():
    logging.disable(logging.CRITICAL)
    target = int(os.environ["SCHEMA_VERSION"])
    policy = Policy(os.environ.get("WEB_POLICY", "default"))
    db = policy.database(
        URL.create(
            "postgresql+asyncpg",
            host=os.environ["DB_HOST"],
            database=os.environ["DB_NAME"],
            username=os.environ["DB_USER"],
            password=Path(os.environ["DB_PASSWORD_FILE"]).read_text().strip(),
        )
    )
    try:
        if sys.argv[1:] == ["migrate"]:
            try:
                await migrate(db, target)
            except (SQLAlchemyError, ValueError):
                print("Schema migration failed", file=sys.stderr)
                raise SystemExit(78) from None
            return
        async with db.engine.connect() as conn:
            version = await conn.scalar(text("SELECT max(v) FROM revisions"))
            if target not in (1, 2) or version != target:
                print("Unexpected schema version", file=sys.stderr)
                raise SystemExit(78)
        config = Path(os.environ["WEB_CONFIG"])
        # Compose assigns the external loopback port only when it starts this service.
        deadline = time.monotonic() + 60
        while not (config / "origin").exists():
            if time.monotonic() >= deadline:
                raise TimeoutError
            await asyncio.sleep(0.1)
        app = application(
            db,
            (config / "origin").read_text().strip(),
            Path(os.environ["WEB_STATIC"]),
            policy=policy,
            idle=int(os.environ["IDLE_SECONDS"]),
        )
        server = uvicorn.Server(
            uvicorn.Config(
                app,
                host="0.0.0.0",
                port=8443,
                proxy_headers=False,
                access_log=False,
                log_config=None,
                ssl_certfile=config / "cert.pem",
                ssl_keyfile=config / "key.pem",
            )
        )
        print("HTTPS ready to bind", flush=True)
        await server.serve()
        if not server.started:
            raise RuntimeError
    finally:
        await db.close()


if __name__ == "__main__":
    try:
        asyncio.run(run())
    except Exception:
        raise SystemExit("Web startup failed") from None
