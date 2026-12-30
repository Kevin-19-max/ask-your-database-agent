import json
from pathlib import Path

import pytest
from sqlalchemy import func, select

from app.models import AccessRequest, Membership, User, Workspace
from app.seed import DISABLED_PASSWORD_HASH_PREFIX, SeedError, apply_seed, load_seed
from app.seed.__main__ import main

SEED = Path(__file__).resolve().parents[2] / "database" / "seeds" / "v1_demo.json"


def test_v1_seed_file_matches_the_scope_decision():
    seed = load_seed(SEED)
    roles = [user.role for user in seed.users]
    assert roles.count("owner") == 1
    assert 2 <= roles.count("regular_user") <= 3
    assert 2 <= roles.count("applicant") <= 3
    assert 2 <= sum(user.access_request == "pending" for user in seed.users) <= 3


def test_seed_creates_one_workspace_roles_and_pending_requests(sqlite_database):
    summary = apply_seed(sqlite_database, load_seed(SEED))
    with sqlite_database.session() as session:
        assert session.execute(select(func.count()).select_from(Workspace)).scalar_one() == 1
        roles = sorted(
            session.execute(select(Membership.role).where(Membership.state == "active")).scalars()
        )
        pending = session.execute(
            select(func.count()).select_from(AccessRequest).where(AccessRequest.status == "pending")
        ).scalar_one()
        hashes = session.execute(select(User.password_hash)).scalars().all()
    assert summary == {"workspace_id": 1, "users": 7}
    assert roles == ["owner", "regular_user", "regular_user", "regular_user"]
    assert pending == 2
    assert len(set(hashes)) == len(hashes)
    assert all(value.startswith(DISABLED_PASSWORD_HASH_PREFIX) for value in hashes)


def test_seed_refuses_a_database_that_already_has_users(sqlite_database):
    apply_seed(sqlite_database, load_seed(SEED))
    with pytest.raises(SeedError, match="refused"):
        apply_seed(sqlite_database, load_seed(SEED))
    with sqlite_database.session() as session:
        assert session.execute(select(func.count()).select_from(User)).scalar_one() == 7


@pytest.mark.parametrize(
    "users",
    [
        [{"sign_in_identifier": "a@x.test", "role": "regular_user"}],
        [
            {"sign_in_identifier": "a@x.test", "role": "owner"},
            {"sign_in_identifier": "b@x.test", "role": "owner"},
        ],
        [
            {"sign_in_identifier": "a@x.test", "role": "owner"},
            {"sign_in_identifier": "A@X.TEST", "role": "regular_user"},
        ],
        [
            {"sign_in_identifier": "a@x.test", "role": "owner"},
            {"sign_in_identifier": "b@x.test", "role": "regular_user", "access_request": "pending"},
        ],
        [{"sign_in_identifier": "a@x.test", "role": "owner", "password": "secret"}],
        [{"sign_in_identifier": "not-an-email", "role": "owner"}],
    ],
)
def test_invalid_seed_files_are_rejected(tmp_path, users):
    path = tmp_path / "seed.json"
    path.write_text(json.dumps({"workspace": {"name": "W"}, "users": users}), encoding="utf-8")
    with pytest.raises(SeedError):
        load_seed(path)


def test_cli_refuses_outside_development(monkeypatch, sqlite_settings, capsys):
    monkeypatch.setenv("AYDA_APP_DB_PROVIDER", "sqlite")
    monkeypatch.setenv("AYDA_APP_DB_SQLITE_PATH", str(sqlite_settings.sqlite_file()))
    monkeypatch.setenv("AYDA_ENVIRONMENT", "production")
    assert main(["--file", str(SEED)]) == 2
    assert "development" in capsys.readouterr().err


def test_cli_seeds_in_development(monkeypatch, sqlite_settings, capsys):
    monkeypatch.setenv("AYDA_APP_DB_PROVIDER", "sqlite")
    monkeypatch.setenv("AYDA_APP_DB_SQLITE_PATH", str(sqlite_settings.sqlite_file()))
    monkeypatch.setenv("AYDA_ENVIRONMENT", "development")
    assert main(["--file", str(SEED)]) == 0
    assert main(["--file", str(SEED)]) == 1
    assert "refused" in capsys.readouterr().err
