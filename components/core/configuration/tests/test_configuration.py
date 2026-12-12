import traceback
from typing import Literal

import pytest
from pydantic import BaseModel, Field, SecretStr, field_validator
from shared_configuration import ConfigurationError, load_settings


class Server(BaseModel):
    host: str = "localhost"
    port: int = Field(default=8000, ge=1, le=65535)


class Settings(BaseModel):
    server: Server = Field(default_factory=Server)
    debug: bool = False
    names: list[str] = Field(default_factory=list)
    tier: Literal["free", "pro"] = "free"


@pytest.fixture
def settings_file(tmp_path):
    path = tmp_path / "settings.toml"
    path.write_text(
        """
[default]
debug = true
names = ["alpha", "beta"]
[default.server]
host = "example.org"
port = 8080

[environments.test]
names = ["test"]
[environments.test.server]
port = 9000

[environments.production]
debug = false
tier = "pro"
""",
        encoding="utf-8",
    )
    return path


def test_precedence_deep_merge_and_replacement(settings_file):
    original = settings_file.read_bytes()
    assert load_settings(Settings, environ={}) == Settings()
    default = load_settings(Settings, path=settings_file, environ={})
    assert default.server == Server(host="example.org", port=8080)
    assert default.names == ["alpha", "beta"]
    assert default.debug is True

    profile = load_settings(Settings, path=str(settings_file), environment="test", environ={})
    assert profile.server == Server(host="example.org", port=9000)
    assert profile.names == ["test"]
    assert profile.tier == "free"

    env = {"ACME_API_SERVER__PORT": "65535", "ACME_API_DEBUG": "false", "UNRELATED": "1"}
    result = load_settings(
        Settings, path=settings_file, environment="test", prefix="ACME_API_", environ=env
    )
    assert isinstance(result, Settings)
    assert result.server == Server(host="example.org", port=65535)
    assert result.debug is False
    assert result.names == ["test"]
    assert env["ACME_API_SERVER__PORT"] == "65535"
    assert settings_file.read_bytes() == original


def test_no_profile_or_process_state_leaks(settings_file, monkeypatch):
    monkeypatch.setenv("SAMPLE_DEBUG", "true")
    kwargs = dict(path=settings_file, environment="production", prefix="SAMPLE_")
    first = load_settings(Settings, **kwargs)
    assert first.debug is True
    assert first.tier == "pro"
    first.names.append("local")
    second = load_settings(Settings, environ={}, **kwargs)
    assert second.debug is False
    assert second.names == ["alpha", "beta"]
    monkeypatch.setenv("SAMPLE_DEBUG", "false")
    assert load_settings(Settings, **kwargs).debug is False


def test_multiple_models_and_nested_variables():
    class Different(BaseModel):
        amount: int
        token: SecretStr

    env = {"A_AMOUNT": "7", "A_TOKEN": "private", "B_SERVER__PORT": "1", "B_DEBUG": "1"}
    left = load_settings(Different, prefix="A_", environ=env)
    right = load_settings(Settings, prefix="B_", environ=env)
    assert left.amount == 7
    assert left.token.get_secret_value() == "private"
    assert "private" not in repr(left)
    assert right.server.port == 1
    assert right.debug is True


@pytest.mark.parametrize("environment", ["", "missing", "TEST"])
def test_profile_must_exist(settings_file, environment):
    with pytest.raises(ConfigurationError, match="unknown_environment"):
        load_settings(Settings, path=settings_file, environment=environment, environ={})
    with pytest.raises(ConfigurationError, match="unknown_environment"):
        load_settings(Settings, environment=environment, environ={})


@pytest.mark.parametrize(
    "data",
    [
        "debug = true",
        'default = "bad"',
        "environments = []",
        '[environments]\ntest = "bad"',
        "[production]\ndebug = true",
    ],
)
def test_reject_bad_table_structure(tmp_path, data):
    path = tmp_path / "test.toml"
    path.write_text(data, encoding="utf-8")
    with pytest.raises(ConfigurationError, match="invalid_structure"):
        load_settings(Settings, path=path, environ={})


@pytest.mark.parametrize("data", [b"token = [secret", b"\xff", b"[default]\nx=1\nx=2"])
def test_invalid_toml_does_not_leak_raw_input(tmp_path, data):
    path = tmp_path / "test.toml"
    path.write_bytes(data)
    with pytest.raises(ConfigurationError) as error:
        load_settings(Settings, path=path, environ={})
    assert error.value.code == "invalid_toml"
    assert error.value.__context__ is None
    assert "secret" not in str(error.value)


def test_missing_explicit_file_fails(tmp_path):
    with pytest.raises(ConfigurationError, match="file_unreadable"):
        load_settings(Settings, path=tmp_path / "missing.toml", environ={})


@pytest.mark.parametrize("prefix", ["", "_", "bad_", "APP", "APP__", "APP-UI_", "2_"])
def test_prefix_must_be_explicit_and_scoped(prefix):
    with pytest.raises(ConfigurationError, match="invalid_prefix"):
        load_settings(Settings, prefix=prefix, environ={})


@pytest.mark.parametrize(
    "variables",
    [
        {"APP_": "bad"},
        {"APP_debug": "bad"},
        {"APP_SERVER___PORT": "42"},
        {"APP_SERVER__": "bad"},
        {"APP_SERVER": "a", "APP_SERVER__PORT": "2"},
        {"APP_SERVER__PORT": "2", "APP_SERVER": "a"},
    ],
)
def test_malformed_or_ambiguous_variables(variables):
    with pytest.raises(ConfigurationError, match="invalid_variable"):
        load_settings(Settings, environ=variables)


@pytest.mark.parametrize(
    ("key", "value", "fields"),
    [
        ("APP_SERVER__PORT", "0", ("server",)),
        ("APP_SERVER__PORT", "65536", ("server",)),
        ("APP_SERVER__PORT", "", ("server",)),
        ("APP_SERVER__TYPO", "80", ("server",)),
        ("APP_TIER", "unknown", ("tier",)),
        ("APP_DEBUG", "maybe", ("debug",)),
        ("APP_TYPO", "unknown", ()),
    ],
)
def test_invalid_values_and_unknown_fields(key, value, fields):
    with pytest.raises(ConfigurationError) as error:
        load_settings(Settings, environ={key: value})
    assert error.value.code == "invalid_settings"
    assert error.value.fields == fields


def test_missing_required_and_unknown_file_fields(tmp_path):
    class Required(BaseModel):
        endpoint: str
        retries: int

    with pytest.raises(ConfigurationError) as error:
        load_settings(Required, environ={})
    assert error.value.fields == ("endpoint", "retries")

    path = tmp_path / "test.toml"
    path.write_text("[default.server]\nprott = 3", encoding="utf-8")
    with pytest.raises(ConfigurationError, match="invalid_settings"):
        load_settings(Settings, path=path, environ={})


def test_even_custom_validation_messages_are_not_exposed():
    class Credentials(BaseModel):
        password: str

        @field_validator("password")
        @classmethod
        def policy(cls, value):
            raise ValueError(f"forbidden value {value}")

    env = {"APP_PASSWORD": "sensitive-example"}
    with pytest.raises(ConfigurationError) as error:
        load_settings(Credentials, environ=env)
    exc = error.value
    assert exc.fields == ("password",)
    assert exc.__context__ is None and exc.__cause__ is None
    assert "sensitive-example" not in repr(exc)
    assert "sensitive-example" not in "".join(traceback.format_exception(exc))
