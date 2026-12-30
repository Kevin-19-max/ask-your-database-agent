import sqlite3
from datetime import datetime, timezone
from unittest.mock import MagicMock

import pytest

from app.repositories.workspaces import WorkspaceRepository
from app.services.authorization import WorkspaceAccessDenied, WorkspaceAuthorizer
from app.services.read_only_query import ReadOnlyQueryService
from app.targets.base import QueryLimits, TargetQueryRejected
from app.targets.sqlite import SQLiteTargetAdapter

HASH = "$argon2id$v=19$m=65536,t=3,p=4$unit-test-only"


@pytest.fixture
def workspace(sqlite_database):
    with sqlite_database.session() as session:
        repository = WorkspaceRepository(session)
        owner, member, outsider, removed = (
            repository.create_user(sign_in_identifier=f"{name}@example.test", password_hash=HASH)
            for name in ("owner", "member", "outsider", "removed")
        )
        workspace_id = repository.create_workspace(name="Northwind", owner_id=owner)
        other_id = repository.create_workspace(name="Other", owner_id=outsider)
        repository.add_regular_member(workspace_id=workspace_id, user_id=member)
        repository.add_regular_member(workspace_id=workspace_id, user_id=removed)
    with sqlite_database.session() as session:
        assert WorkspaceRepository(session).remove_member(
            workspace_id=workspace_id, user_id=removed, removed_at=datetime.now(timezone.utc)
        )
    return {
        "id": workspace_id,
        "other": other_id,
        "owner": owner,
        "member": member,
        "outsider": outsider,
        "removed": removed,
    }


def authorize(database, method, **kwargs):
    with database.session() as session:
        return getattr(WorkspaceAuthorizer(session), method)(**kwargs)


def test_owner_and_active_member_are_authorized_with_service_derived_role(
    sqlite_database, workspace
):
    owner = authorize(
        sqlite_database, "require_owner", user_id=workspace["owner"], workspace_id=workspace["id"]
    )
    member = authorize(
        sqlite_database, "require_member", user_id=workspace["member"], workspace_id=workspace["id"]
    )
    assert (owner.role, member.role) == ("owner", "regular_user")


@pytest.mark.parametrize(
    "user, target, method",
    [
        ("outsider", "id", "require_member"),
        ("removed", "id", "require_member"),
        ("member", "id", "require_owner"),
        ("owner", "other", "require_member"),
    ],
)
def test_unauthorized_workspace_access_is_denied_generically(
    sqlite_database, workspace, user, target, method
):
    with pytest.raises(WorkspaceAccessDenied) as caught:
        authorize(sqlite_database, method, user_id=workspace[user], workspace_id=workspace[target])
    assert str(caught.value) == "You do not have access to this workspace."


def test_nonexistent_workspace_is_indistinguishable_from_forbidden(sqlite_database, workspace):
    with pytest.raises(WorkspaceAccessDenied):
        authorize(sqlite_database, "require_member", user_id=workspace["owner"], workspace_id=9999)


def make_target(tmp_path):
    root = tmp_path / "targets"
    root.mkdir()
    connection = sqlite3.connect(root / "shop.db")
    connection.executescript(
        "CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT);"
        "INSERT INTO products VALUES (1, 'Chai'), (2, 'Tofu');"
    )
    connection.close()
    return SQLiteTargetAdapter(root=root, database_name="shop.db")


def test_read_only_service_authorizes_before_touching_target(sqlite_database, workspace, tmp_path):
    adapter = make_target(tmp_path)
    resolver = MagicMock(return_value=adapter)
    service = ReadOnlyQueryService(sqlite_database, resolver, QueryLimits())
    result = service.run(
        user_id=workspace["member"],
        workspace_id=workspace["id"],
        sql="SELECT name FROM products ORDER BY id",
    )
    assert result.rows == (("Chai",), ("Tofu",))
    resolver.reset_mock()
    with pytest.raises(WorkspaceAccessDenied):
        service.run(
            user_id=workspace["outsider"],
            workspace_id=workspace["id"],
            sql="SELECT name FROM products",
        )
    resolver.assert_not_called()
    with pytest.raises(TargetQueryRejected):
        service.run(
            user_id=workspace["owner"], workspace_id=workspace["id"], sql="DELETE FROM products"
        )
    resolver.assert_not_called()
