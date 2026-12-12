"""Online only. Never read a URL or open a second connection."""

from alembic import context

attributes = context.config.attributes
context.configure(
    connection=attributes["connection"],
    target_metadata=attributes["target_metadata"],
)
with context.begin_transaction():
    context.run_migrations()
