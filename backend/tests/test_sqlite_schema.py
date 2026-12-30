import sqlite3
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import insert, select, text, update

from app.database.errors import ApplicationDatabaseConflict
from app.database.sqlite import open_connection
from app.database.sqlite_migrations import (
    LATEST_SCHEMA_VERSION,
    SQLITE_TRIGGERS,
    SQLiteMigrationError,
    status,
    upgrade,
)
from app.models import (
    Base,
    DatabaseConnection,
    Invitation,
    Membership,
    QueryRecord,
    User,
    Workspace,
    WriteConfirmation,
)
from app.repositories.workspaces import WorkspaceRepository

HASH = "$argon2id$v=19$m=65536,t=3,p=4$unit-test-only"


def raw(settings) -> sqlite3.Connection:
    return open_connection(settings.sqlite_file(), "rw", busy_timeout_ms=200)


def seed(database, users=2):
    with database.session() as session:
        repository = WorkspaceRepository(session)
        ids = [
            repository.create_user(sign_in_identifier=f"user{n}@example.test", password_hash=HASH)
            for n in range(users)
        ]
        workspace = repository.create_workspace(name="Northwind", owner_id=ids[0])
    return workspace, ids


def expect_conflict(database, operation):
    with pytest.raises(ApplicationDatabaseConflict):
        with database.session() as session:
            operation(session)


def test_migration_creates_versioned_schema_and_is_idempotent(sqlite_settings):
    path = sqlite_settings.sqlite_file()
    assert path.parent.name == "data" and path.is_file()
    assert status(path) == LATEST_SCHEMA_VERSION == 1
    assert upgrade(path) == LATEST_SCHEMA_VERSION
    connection = raw(sqlite_settings)
    try:
        objects = set(
            connection.execute(
                "SELECT type, name FROM sqlite_master WHERE type IN ('table','trigger')"
            ).fetchall()
        )
    finally:
        connection.close()
    assert {name for kind, name in objects if kind == "trigger"} == SQLITE_TRIGGERS
    assert {table.name for table in Base.metadata.sorted_tables} <= {
        name for kind, name in objects if kind == "table"
    }


def test_status_of_missing_database_does_not_create_it(tmp_path):
    assert status(tmp_path / "missing.db") == 0
    assert not (tmp_path / "missing.db").exists()


def test_newer_schema_is_refused(sqlite_settings):
    connection = raw(sqlite_settings)
    connection.execute(f"PRAGMA user_version = {LATEST_SCHEMA_VERSION + 1}")
    connection.close()
    with pytest.raises(SQLiteMigrationError, match="newer"):
        upgrade(sqlite_settings.sqlite_file())


def test_failed_migration_rolls_back_without_partial_schema(tmp_path, monkeypatch):
    from app.database import sqlite_migrations

    broken = sqlite_migrations.Migration(1, "broken", "CREATE TABLE a (x INTEGER); CREATE TABLE")
    monkeypatch.setattr(sqlite_migrations, "load_migrations", lambda: (broken,))
    path = tmp_path / "broken.db"
    with pytest.raises(SQLiteMigrationError) as caught:
        upgrade(path)
    assert str(tmp_path) not in str(caught.value)
    connection = sqlite3.connect(path)
    assert connection.execute("SELECT count(*) FROM sqlite_master").fetchone() == (0,)
    assert connection.execute("PRAGMA user_version").fetchone() == (0,)
    connection.close()


def test_migrated_schema_matches_every_model_column_key_foreign_key_and_index(sqlite_settings):
    connection = raw(sqlite_settings)
    try:
        for table in Base.metadata.sorted_tables:
            info = connection.execute(f"PRAGMA table_info({table.name})").fetchall()
            columns = {row[1]: row for row in info}
            assert set(columns) == set(table.c.keys()), table.name
            for column in table.c:
                assert bool(columns[column.name][3]) == (not column.nullable) or column.primary_key
            assert {row[1] for row in info if row[5]} == {c.name for c in table.primary_key}
            foreign_keys = {}
            for row in connection.execute(f"PRAGMA foreign_key_list({table.name})"):
                foreign_keys.setdefault(row[0], (row[2], [], [], row[6]))
                foreign_keys[row[0]][1].append(row[3])
                foreign_keys[row[0]][2].append(row[4])
            actual = {
                (target, tuple(local), tuple(remote), rule)
                for target, local, remote, rule in foreign_keys.values()
            }
            expected = {
                (
                    fk.referred_table.name,
                    tuple(fk.column_keys),
                    tuple(element.column.name for element in fk.elements),
                    "RESTRICT",
                )
                for fk in table.foreign_key_constraints
            }
            assert actual == expected, table.name
            indexes = {
                row[1]: row for row in connection.execute(f"PRAGMA index_list({table.name})")
            }
            for index in table.indexes:
                assert index.name in indexes, index.name
                assert bool(indexes[index.name][2]) == bool(index.unique)
                partial = index.dialect_options["sqlite"]["where"] is not None
                assert bool(indexes[index.name][4]) == partial, index.name
    finally:
        connection.close()


def test_orm_round_trip_with_trigger_created_owner_membership(sqlite_database):
    workspace, (owner, _) = seed(sqlite_database)
    with sqlite_database.session() as session:
        membership = session.execute(select(Membership)).scalar_one()
        assert (membership.workspace_id, membership.user_id, membership.role) == (
            workspace,
            owner,
            "owner",
        )
        created = session.get(Workspace, workspace).created_at
        assert created.tzinfo is timezone.utc
        assert abs(datetime.now(timezone.utc) - created) < timedelta(minutes=1)


def test_timestamps_are_normalized_to_utc(sqlite_database):
    workspace, (_, member) = seed(sqlite_database)
    local = datetime(2099, 12, 30, 12, 0, tzinfo=timezone(timedelta(hours=5)))
    with sqlite_database.session() as session:
        repository = WorkspaceRepository(session)
        repository.add_regular_member(workspace_id=workspace, user_id=member)
    with sqlite_database.session() as session:
        session.execute(
            update(Membership)
            .where(Membership.user_id == member)
            .values(state="removed", removed_at=local)
        )
    with sqlite_database.session() as session:
        removed = session.execute(
            select(Membership.removed_at).where(Membership.user_id == member)
        ).scalar_one()
        stored = session.execute(
            text("SELECT removed_at FROM memberships WHERE user_id = :u"), {"u": member}
        ).scalar_one()
    assert removed == datetime(2099, 12, 30, 7, 0, tzinfo=timezone.utc)
    assert stored == "2099-12-30 07:00:00.000000"


def test_foreign_keys_are_enforced(sqlite_database):
    workspace, _ = seed(sqlite_database)
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(
            insert(Membership).values(workspace_id=workspace, user_id=999, role="regular_user")
        ),
    )
    expect_conflict(
        sqlite_database, lambda s: s.execute(insert(Workspace).values(name="Orphan", owner_id=999))
    )


def test_restrictive_foreign_keys_block_deleting_referenced_rows(sqlite_database):
    seed(sqlite_database)
    expect_conflict(sqlite_database, lambda s: s.execute(text("DELETE FROM users")))


def test_unique_constraints_including_case_insensitive_sign_in(sqlite_database):
    seed(sqlite_database)
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(
            insert(User).values(sign_in_identifier="USER0@EXAMPLE.TEST", password_hash=HASH)
        ),
    )


@pytest.mark.parametrize(
    "values",
    [
        {"sign_in_identifier": "   ", "password_hash": HASH},
        {"sign_in_identifier": "x@example.test", "password_hash": "plaintext"},
        {"sign_in_identifier": "y@example.test", "password_hash": "$ARGON2ID$v=19$upper"},
    ],
)
def test_check_constraints_match_postgresql_semantics(sqlite_database, values):
    expect_conflict(sqlite_database, lambda s: s.execute(insert(User).values(**values)))


def test_enum_like_and_state_checks(sqlite_database):
    workspace, (_, member) = seed(sqlite_database)
    expect_conflict(sqlite_database, lambda s: s.execute(update(Workspace).values(state="deleted")))
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(
            insert(Membership).values(
                workspace_id=workspace, user_id=member, role="regular_user", state="removed"
            )
        ),
    )


def test_partial_unique_index_allows_only_one_active_invitation(sqlite_database):
    workspace, _ = seed(sqlite_database)
    with sqlite_database.session() as session:
        session.execute(insert(Invitation).values(workspace_id=workspace, key_hash=b"a" * 32))
        session.execute(
            insert(Invitation).values(workspace_id=workspace, key_hash=b"b" * 32, active=False)
        )
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(insert(Invitation).values(workspace_id=workspace, key_hash=b"c" * 32)),
    )
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(
            insert(Invitation).values(workspace_id=workspace, key_hash=b"short", active=False)
        ),
    )


def test_owner_membership_and_workspace_ownership_are_immutable(sqlite_database):
    workspace, (owner, member) = seed(sqlite_database)
    expect_conflict(sqlite_database, lambda s: s.execute(update(Workspace).values(owner_id=member)))
    expect_conflict(sqlite_database, lambda s: s.execute(text("DELETE FROM memberships")))
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(
            update(Membership).values(state="removed", removed_at=datetime.now(timezone.utc))
        ),
    )
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(
            insert(Membership).values(workspace_id=workspace, user_id=member, role="owner")
        ),
    )


def add_connection(database, workspace):
    with database.session() as session:
        session.execute(
            insert(DatabaseConnection).values(
                workspace_id=workspace,
                host="db.example.test",
                port=5432,
                database_name="shop",
                owner_username="owner",
                owner_password_encrypted=b"envelope",
                status="connected",
            )
        )


def connection_state(database, workspace):
    with database.session() as session:
        return tuple(
            session.execute(
                select(
                    DatabaseConnection.configuration_version,
                    DatabaseConnection.fallback_opt_in,
                ).where(DatabaseConnection.workspace_id == workspace)
            ).one()
        )


def test_connection_version_and_fallback_are_database_managed(sqlite_database):
    workspace, _ = seed(sqlite_database)
    add_connection(sqlite_database, workspace)
    with sqlite_database.session() as session:
        session.execute(
            update(DatabaseConnection).values(status="failed", configuration_version=50)
        )
    assert connection_state(sqlite_database, workspace) == (1, False)
    with sqlite_database.session() as session:
        session.execute(update(DatabaseConnection).values(fallback_opt_in=True))
    assert connection_state(sqlite_database, workspace) == (2, True)
    # Stricter than PostgreSQL: SQLite cannot rewrite NEW, so fallback must be cleared explicitly.
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(
            update(DatabaseConnection).values(
                readonly_username="reader", readonly_password_encrypted=b"envelope"
            )
        ),
    )
    with sqlite_database.session() as session:
        session.execute(
            update(DatabaseConnection).values(
                readonly_username="reader",
                readonly_password_encrypted=b"envelope",
                fallback_opt_in=False,
            )
        )
    assert connection_state(sqlite_database, workspace) == (3, False)
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(update(DatabaseConnection).values(workspace_id=workspace + 1)),
    )


def add_confirmation(database, workspace, owner, *, expires_in):
    confirmation = uuid4()
    with database.session() as session:
        record = session.execute(
            insert(QueryRecord)
            .values(
                request_id=uuid4(),
                workspace_id=workspace,
                user_id=owner,
                question_encrypted=b"q",
                operation="delete",
                status="awaiting_confirmation",
            )
            .returning(QueryRecord.query_record_id)
        ).scalar_one()
        now = datetime.now(timezone.utc)
        session.execute(
            insert(WriteConfirmation).values(
                confirmation_id=confirmation,
                query_record_id=record,
                workspace_id=workspace,
                owner_id=owner,
                configuration_version=1,
                statement_encrypted=b"s",
                operation="delete",
                target_table_encrypted=b"t",
                previewed_count=1,
                sample_encrypted=b"sample",
                bulk=False,
                created_at=now - timedelta(seconds=5),
                expires_at=now + expires_in,
            )
        )
    return confirmation


def decide(confirmation, decision, **extra):
    return lambda s: s.execute(
        update(WriteConfirmation)
        .where(WriteConfirmation.confirmation_id == confirmation)
        .values(decision=decision, decided_at=datetime.now(timezone.utc), **extra)
    )


def test_confirmation_is_single_use_and_requires_cleared_sample(sqlite_database):
    workspace, (owner, _) = seed(sqlite_database)
    add_connection(sqlite_database, workspace)
    confirmation = add_confirmation(
        sqlite_database, workspace, owner, expires_in=timedelta(minutes=5)
    )
    expect_conflict(sqlite_database, decide(confirmation, "confirmed"))
    with sqlite_database.session() as session:
        decide(confirmation, "confirmed", sample_encrypted=None)(session)
    expect_conflict(sqlite_database, decide(confirmation, "cancelled", sample_encrypted=None))


def test_expired_or_stale_confirmation_cannot_be_confirmed(sqlite_database):
    workspace, (owner, _) = seed(sqlite_database)
    add_connection(sqlite_database, workspace)
    expired = add_confirmation(
        sqlite_database, workspace, owner, expires_in=timedelta(milliseconds=1)
    )
    expect_conflict(sqlite_database, decide(expired, "confirmed", sample_encrypted=None))
    stale = add_confirmation(sqlite_database, workspace, owner, expires_in=timedelta(minutes=5))
    with sqlite_database.session() as session:
        session.execute(update(DatabaseConnection).values(host="other.example.test"))
    expect_conflict(sqlite_database, decide(stale, "confirmed", sample_encrypted=None))
    expect_conflict(
        sqlite_database,
        lambda s: s.execute(
            update(WriteConfirmation)
            .where(WriteConfirmation.confirmation_id == stale)
            .values(previewed_count=2)
        ),
    )
