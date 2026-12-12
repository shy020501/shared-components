"""Look up one local inventory count. Write JSON results to stdout and logs to stderr."""

import json
from contextlib import closing
from typing import NoReturn

from pydantic import BaseModel, Field
from shared_configuration import ConfigurationError, load_settings
from shared_error_handling import AppError, to_response
from shared_http_client import HttpClient, HttpClientError
from shared_logging import create_logger


class Settings(BaseModel):
    port: int = Field(ge=1, le=65535)
    item: int = Field(ge=1, le=999999)


class Inventory(BaseModel):
    item: int = Field(strict=True)
    count: int = Field(strict=True, ge=0, le=999999)


def reject_constant(_: str) -> NoReturn:
    raise ValueError("Non-standard JSON number")


def lookup(settings: Settings) -> Inventory:
    url = f"http://127.0.0.1:{settings.port}/items/{settings.item}"
    with HttpClient(timeout=2) as client:
        response = client.request("GET", url)
    # Check the entire document before the model discards unknown fields.
    payload = json.loads(response.content.decode("utf-8"), parse_constant=reject_constant)
    inventory = Inventory.model_validate(payload)
    if inventory.item != settings.item:
        raise ValueError("Unexpected item")
    return inventory


def main() -> int:
    with closing(create_logger("inventory")) as logger:
        try:
            result = lookup(load_settings(Settings, prefix="INVENTORY_"))
        except ConfigurationError:
            error = AppError("invalid_settings", "Check inventory settings.")
        except HttpClientError:
            error = AppError("lookup_failed", "Inventory lookup failed.", status=502)
        except (ValueError, RecursionError):
            error = AppError("invalid_response", "Invalid inventory response.", status=502)
        else:
            logger.log("INFO", "lookup_succeeded", item=result.item)
            print(result.model_dump_json())
            return 0

        status, body = to_response(error)
        logger.log("ERROR", "lookup_failed", status=status, code=error.code)
        print(json.dumps(body))
        return 2 if status == 400 else 1


if __name__ == "__main__":
    raise SystemExit(main())
