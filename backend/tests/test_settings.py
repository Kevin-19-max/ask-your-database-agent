import pytest
from pydantic import ValidationError

from app.settings import ApplicationDatabaseSettings


def test_configuration_reads_only_application_environment(monkeypatch):
    monkeypatch.setenv("AYDA_APP_DB_HOST", "app.example.invalid")
    monkeypatch.setenv("AYDA_APP_DB_USER", "service")
    monkeypatch.setenv("AYDA_APP_DB_PASSWORD", "unit-test-secret")
    monkeypatch.setenv("DATABASE_URL", "postgresql://target.invalid/ask_your_database")
    settings = ApplicationDatabaseSettings()
    assert settings.host == "app.example.invalid"
    assert settings.name == "ask_your_database_agent"
    assert settings.sslmode == "verify-full"
    assert "unit-test-secret" not in repr(settings)
    assert "unit-test-secret" not in settings.model_dump_json()


def test_url_object_preserves_special_characters_without_interpolation():
    password = "p@ss:/?#%word"
    settings = ApplicationDatabaseSettings(host="app.invalid", user="service@name", password=password)
    url = settings.connection_url()
    assert url.password == password
    assert url.username == "service@name"
    assert password not in str(url)
    assert "***" in str(url)


@pytest.mark.parametrize("override", [
    {"name": "ask_your_database"}, {"port": 0}, {"port": 65536},
    {"pool_size": 0}, {"max_overflow": -1}, {"pool_timeout": 0},
    {"password": ""}, {"host": " "}, {"user": ""}, {"sslmode": "prefer"},
    {"statement_timeout_ms": 0}, {"idle_transaction_timeout_ms": 0},
    {"connect_timeout": 0}, {"pool_recycle": 0}, {"lock_timeout_ms": 0},
    {"host": "db\ninvalid"}, {"user": "service\x00invalid"},
])
def test_invalid_configuration_fails_without_echoing_input(override):
    values = {"host": "app.invalid", "user": "service", "password": "sensitive-test-value"}
    values.update(override)
    with pytest.raises(ValidationError) as caught:
        ApplicationDatabaseSettings(**values)
    assert "input_value=" not in str(caught.value)
