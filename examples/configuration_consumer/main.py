"""A standalone host that owns its settings schema and output format."""

import sys
from pathlib import Path

from pydantic import BaseModel, Field
from shared_configuration import ConfigurationError, load_settings


class Page(BaseModel):
    rows: int = Field(ge=1, le=100)
    show_header: bool


class Report(BaseModel):
    title: str
    page: Page


def main() -> int:
    try:
        report = load_settings(
            Report,
            path=Path(__file__).with_name("report.toml"),
            environment="preview",
            prefix="REPORT_",
        )
    except ConfigurationError as exc:
        print(exc, file=sys.stderr)
        return 2
    print(f"{report.title} | rows={report.page.rows} | header={report.page.show_header}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
