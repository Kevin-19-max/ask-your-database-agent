from collections.abc import Callable

from app.database.session import ApplicationDatabase
from app.services.authorization import WorkspaceAuthorizer
from app.targets.base import QueryLimits, ReadOnlyResult, TargetDatabaseAdapter
from app.targets.sql_policy import validate_read_only_sql

TargetResolver = Callable[[int], TargetDatabaseAdapter]


class ReadOnlyQueryService:
    """Runs already-generated SQL for an authorized workspace member (SELECT-only MVP).

    The SQL comes from the backend's generation pipeline, never directly from an LLM tool
    call; the LLM never receives credentials or a database handle. Authorization happens in
    the application database before the target is touched.
    """

    def __init__(
        self, database: ApplicationDatabase, resolve_target: TargetResolver, limits: QueryLimits
    ) -> None:
        self.database = database
        self.resolve_target = resolve_target
        self.limits = limits

    def run(self, *, user_id: int, workspace_id: int, sql: str) -> ReadOnlyResult:
        with self.database.session() as session:
            WorkspaceAuthorizer(session).require_member(user_id=user_id, workspace_id=workspace_id)
        statement = validate_read_only_sql(sql)
        return self.resolve_target(workspace_id).execute_read_only(statement, self.limits)
