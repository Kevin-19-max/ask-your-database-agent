"""Development seed for the V1 demonstration (one workspace, predefined users).

User records live only in the seed data file (database/seeds/v1_demo.json). Seeding runs
explicitly, only with AYDA_ENVIRONMENT=development, and only into an empty application
database, so it can never overwrite or merge with existing data.
"""

import json
import secrets
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import func, select

from app.database.session import ApplicationDatabase
from app.models import User
from app.repositories.access_requests import AccessRequestRepository
from app.repositories.workspaces import WorkspaceRepository

# Seeded users cannot sign in: this marker satisfies the schema's hash-format CHECK but is
# not the hash of any password, so no password verifier can ever accept it.
DISABLED_PASSWORD_HASH_PREFIX = "$argon2id$v=19$m=65536,t=3,p=4$login-disabled$"


class SeedError(Exception):
    pass


class SeedUser(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    sign_in_identifier: str = Field(min_length=3, max_length=254, pattern=r"^[^\s@]+@[^\s@]+$")
    role: Literal["owner", "regular_user", "applicant"]
    access_request: Literal["pending"] | None = None

    @model_validator(mode="after")
    def requests_only_for_applicants(self) -> "SeedUser":
        if self.access_request is not None and self.role != "applicant":
            raise ValueError("Only applicants can have seeded access requests")
        return self


class SeedWorkspace(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    name: str = Field(min_length=1, max_length=200)


class SeedFile(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    description: str = ""
    workspace: SeedWorkspace
    users: tuple[SeedUser, ...]

    @model_validator(mode="after")
    def v1_shape(self) -> "SeedFile":
        roles = [user.role for user in self.users]
        if roles.count("owner") != 1:
            raise ValueError("Exactly one owner is required")
        identifiers = [user.sign_in_identifier.lower() for user in self.users]
        if len(set(identifiers)) != len(identifiers):
            raise ValueError("Sign-in identifiers must be unique")
        return self


def load_seed(path: Path) -> SeedFile:
    try:
        return SeedFile.model_validate(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, ValidationError) as error:
        raise SeedError(f"Seed file is invalid: {error.__class__.__name__}") from None


def apply_seed(database: ApplicationDatabase, seed: SeedFile) -> dict[str, int]:
    """Create the workspace, users, memberships and requests in one transaction."""
    with database.session() as session:
        if session.execute(select(func.count()).select_from(User)).scalar_one():
            raise SeedError("The application database already contains users; seeding refused.")
        workspaces = WorkspaceRepository(session)
        requests = AccessRequestRepository(session)
        ids = {
            user.sign_in_identifier: workspaces.create_user(
                sign_in_identifier=user.sign_in_identifier,
                password_hash=DISABLED_PASSWORD_HASH_PREFIX + secrets.token_urlsafe(24),
            )
            for user in seed.users
        }
        owner = next(user for user in seed.users if user.role == "owner")
        workspace_id = workspaces.create_workspace(
            name=seed.workspace.name, owner_id=ids[owner.sign_in_identifier]
        )
        for user in seed.users:
            if user.role == "regular_user":
                workspaces.add_regular_member(
                    workspace_id=workspace_id, user_id=ids[user.sign_in_identifier]
                )
            elif user.access_request == "pending":
                requests.create(workspace_id=workspace_id, user_id=ids[user.sign_in_identifier])
    return {"workspace_id": workspace_id, "users": len(ids)}
