from datetime import datetime, timezone

import pytest

from app.repositories.workspaces import WorkspaceRepository
from app.services.authorization import WorkspaceAccessDenied, WorkspaceAuthorizer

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
