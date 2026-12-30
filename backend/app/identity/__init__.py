"""Identity resolution, kept behind an interface so real authentication can replace it.

V1 has no authentication. `DevelopmentPersonaProvider` lets a local demo choose one of the
seeded users with the X-AYDA-Dev-Persona header. It is NOT authentication: any caller can
claim any persona. It is enabled only when AYDA_ENVIRONMENT=development and
AYDA_DEV_PERSONAS=true; settings validation refuses the flag in any other environment.
Without it, `NoIdentityProvider` identifies nobody and every API request returns 401.
"""

from dataclasses import dataclass
from typing import Protocol

from fastapi import Request
from sqlalchemy.orm import Session

from app.repositories.workspaces import find_user_id

PERSONA_HEADER = "X-AYDA-Dev-Persona"
MAX_IDENTIFIER_LENGTH = 254


@dataclass(frozen=True)
class Principal:
    """Server-resolved identity. Roles are never carried here; they are read per request."""

    user_id: int
    sign_in_identifier: str


class IdentityProvider(Protocol):
    name: str

    def resolve(self, request: Request, session: Session) -> Principal | None: ...


class NoIdentityProvider:
    name = "none"

    def resolve(self, request: Request, session: Session) -> Principal | None:
        return None


class DevelopmentPersonaProvider:
    name = "development_persona"

    def resolve(self, request: Request, session: Session) -> Principal | None:
        identifier = request.headers.get(PERSONA_HEADER, "").strip()
        if not identifier or len(identifier) > MAX_IDENTIFIER_LENGTH:
            return None
        user_id = find_user_id(session, identifier)
        return None if user_id is None else Principal(user_id, identifier.lower())
