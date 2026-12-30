import json
from dataclasses import dataclass
from typing import Any

from sqlalchemy.orm import Session

from app.history.codec import HistoryCodec
from app.repositories.query_history import HistoryRow, QueryHistoryRepository, StoredResult
from app.services.authorization import WorkspaceAccess
from app.services.workspace_v1 import ResourceNotFound


@dataclass(frozen=True)
class HistoryEntry:
    row: HistoryRow
    question: str
    sql: str | None


@dataclass(frozen=True)
class HistoryDetail:
    entry: HistoryEntry
    result: dict[str, Any] | None
    stored: StoredResult | None


class QueryHistoryService:
    """FR-086/087/088: Owners see every workspace record, Regular Users only their own.
    Scope is applied in the query itself, including lookups by record id."""

    def __init__(self, session: Session, codec: HistoryCodec) -> None:
        self.repository = QueryHistoryRepository(session)
        self.codec = codec

    @staticmethod
    def _scope(access: WorkspaceAccess) -> int | None:
        return None if access.role == "owner" else access.user_id

    def _entry(self, row: HistoryRow) -> HistoryEntry:
        return HistoryEntry(
            row=row,
            question=self.codec.decode(row.question).decode("utf-8"),
            sql=None if row.sql is None else self.codec.decode(row.sql).decode("utf-8"),
        )

    def list(
        self, access: WorkspaceAccess, *, limit: int, before_id: int | None
    ) -> list[HistoryEntry]:
        rows = self.repository.list(
            workspace_id=access.workspace_id,
            requester_id=self._scope(access),
            limit=limit,
            before_id=before_id,
        )
        return [self._entry(row) for row in rows]

    def get(self, access: WorkspaceAccess, query_record_id: int) -> HistoryDetail:
        found = self.repository.get(
            workspace_id=access.workspace_id,
            requester_id=self._scope(access),
            query_record_id=query_record_id,
        )
        if found is None:
            raise ResourceNotFound()
        row, stored = found
        result = None if stored is None else json.loads(self.codec.decode(stored.payload))
        return HistoryDetail(entry=self._entry(row), result=result, stored=stored)
