from dataclasses import dataclass

from app.history.codec import HistoryCodec
from app.identity import IdentityProvider
from app.services.read_only_query import SqlGenerator
from app.targets.base import TargetDatabaseAdapter, TargetDatabaseError, TargetUnavailable
from app.targets.factory import TargetDatabaseSettings, create_target_adapter


@dataclass(frozen=True)
class V1Runtime:
    """Per-process V1 configuration resolved at startup and stored on app.state."""

    identity: IdentityProvider
    targets: TargetDatabaseSettings
    generator: SqlGenerator
    codec: HistoryCodec | None

    def target(self, workspace_id: int) -> TargetDatabaseAdapter:
        # V1 has one workspace and one backend-configured target; nothing is client-selected.
        if not self.targets.sqlite_database:
            raise TargetUnavailable("not_configured")
        return create_target_adapter(self.targets, database_name=self.targets.sqlite_database)

    def connection_status(self) -> str:
        if not self.targets.sqlite_database:
            return "not_configured"
        try:
            self.target(0).check_connection()
        except TargetDatabaseError:
            return "unavailable"
        return "connected"
