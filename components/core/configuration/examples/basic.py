from pathlib import Path

from pydantic import BaseModel, Field
from shared_configuration import load_settings


class Settings(BaseModel):
    label: str
    port: int = Field(default=8000, ge=1, le=65535)


settings = load_settings(
    Settings,
    path=Path(__file__).with_name("settings.toml"),
    environment="preview",
    prefix="DEMO_",
)
print(f"{settings.label} on port {settings.port}")
