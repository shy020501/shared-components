"""Pass an existing connection and the host's models to a trusted revision."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Connection, MetaData


def migrate(connection: Connection, metadata: MetaData, *, downgrade: bool = False) -> None:
    config = Config()
    scripts = Path(__file__).resolve().with_name("migrations")
    config.set_main_option("script_location", str(scripts).replace("%", "%%"))
    config.attributes.update(connection=connection, target_metadata=metadata)
    if downgrade:
        command.downgrade(config, "base")
    else:
        command.upgrade(config, "head")
