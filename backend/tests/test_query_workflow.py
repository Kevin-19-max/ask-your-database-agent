import json
import sqlite3
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest
from sqlalchemy import func, select

from app.database.errors import ApplicationDatabaseUnavailable
from app.history.codec import HistoryCodecError, PlaintextHistoryCodec
from app.models import QueryRecord, QueryResult
from app.repositories.workspaces import WorkspaceRepository
from app.services.authorization import WorkspaceAccess, WorkspaceAccessDenied
from app.services.history import QueryHistoryService
from app.services.read_only_query import (
    ReadOnlyQueryService,
    encode_cell,
)
from app.services.workspace_v1 import ResourceNotFound
from app.targets.base import QueryLimits, TargetQueryTimeout
from app.targets.sqlite import SQLiteTargetAdapter

HASH = "$argon2id$v=19$m=65536,t=3,p=4$unit-test-only"
CODEC = PlaintextHistoryCodec()


class FixedGenerator:
    """Test double for the server-side provider: question -> SQL lookup."""

    def __init__(self, mapping):
        self.mapping = mapping

    def generate(self, question, schema):
        return self.mapping.get(question)


@pytest.fixture
def setup(sqlite_database, tmp_path):
    with sqlite_database.session() as session:
        repository = WorkspaceRepository(session)
        owner, member, outsider = (
            repository.create_user(sign_in_identifier=f"{n}@example.test", password_hash=HASH)
            for n in ("owner", "member", "outsider")
        )
        workspace = repository.create_workspace(name="Northwind", owner_id=owner)
        repository.add_regular_member(workspace_id=workspace, user_id=member)
    root = tmp_path / "targets"
    root.mkdir()
    connection = sqlite3.connect(root / "shop.db")
    connection.executescript(
        "CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, price NUMERIC, img BLOB);"
        "INSERT INTO products VALUES (1, 'Chai', 18, x'0102'), (2, '', 23.25, NULL);"
    )
    connection.close()
    adapter = SQLiteTargetAdapter(root=root, database_name="shop.db")
    return {
        "db": sqlite_database,
        "ws": workspace,
        "owner": owner,
        "member": member,
        "outsider": outsider,
        "adapter": adapter,
    }


def service(setup, mapping=None, resolver=None):
    generator = FixedGenerator(mapping or {})
    return ReadOnlyQueryService(
        setup["db"],
        resolver or (lambda workspace_id: setup["adapter"]),
        QueryLimits(timeout_ms=300),
        provider=generator,
        codec=CODEC,
    )


def records(database):
    with database.session() as session:
        return session.execute(select(func.count()).select_from(QueryRecord)).scalar_one()


def detail(setup, user, record_id, role="owner"):
    with setup["db"].session() as session:
        access = WorkspaceAccess(setup["ws"], user, role)
        return QueryHistoryService(session, CODEC).get(access, record_id)


def test_codec_round_trip_and_rejects_unknown_envelopes():
    assert CODEC.decode(CODEC.encode("é".encode())) == "é".encode()
    with pytest.raises(HistoryCodecError):
        CODEC.decode(b"aesgcm:v1:...")


def test_without_generation_question_is_recorded_as_not_generated(setup):
    outcome = service(setup).submit(
        user_id=setup["member"], workspace_id=setup["ws"], question="  Top customers?  "
    )
    assert (outcome.status, outcome.error_code) == ("not_generated", "sql_not_generated")
    found = detail(setup, setup["member"], outcome.query_record_id, "regular_user")
    assert (found.entry.question, found.entry.sql, found.result) == ("Top customers?", None, None)
    assert found.entry.row.execution_started_at is None


def test_generated_select_executes_and_stores_typed_result(setup):
    sql = "SELECT name, price, img FROM products ORDER BY id"
    outcome = service(setup, {"products?": sql}).submit(
        user_id=setup["member"], workspace_id=setup["ws"], question="products?"
    )
    assert outcome.status == "succeeded"
    found = detail(setup, setup["member"], outcome.query_record_id, "regular_user")
    assert found.entry.sql == sql and found.entry.row.operation == "select"
    assert found.result["columns"] == ["name", "price", "img"]
    assert found.result["rows"] == [
        [
            {"kind": "text", "value": "Chai"},
            {"kind": "number", "value": "18"},
            {"kind": "binary", "byteSize": 2},
        ],
        [{"kind": "empty"}, {"kind": "number", "value": "23.25"}, {"kind": "null"}],
    ]
    assert (found.stored.row_count, found.stored.truncated) == (2, False)
    with setup["db"].session() as session:
        raw = session.execute(select(QueryRecord.question_encrypted)).scalar_one()
    assert raw.startswith(PlaintextHistoryCodec.PREFIX)


@pytest.mark.parametrize(
    "sql, status, code",
    [
        ("DELETE FROM products", "blocked", "target_query_rejected"),
        ("SELECT 1; SELECT 2", "blocked", "target_query_rejected"),
        ("SELECT * FROM sqlite_master", "blocked", "target_query_rejected"),
        ("SELECT missing FROM products", "blocked", "target_query_rejected"),
        (
            "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT count(*) FROM c",
            "blocked",
            "target_query_rejected",
        ),
    ],
)
def test_unsafe_or_failing_sql_is_recorded_not_raised(setup, sql, status, code):
    outcome = service(setup, {"q": sql}).submit(
        user_id=setup["owner"], workspace_id=setup["ws"], question="q"
    )
    assert (outcome.status, outcome.error_code) == (status, code)
    with setup["db"].session() as session:
        assert session.execute(select(func.count()).select_from(QueryResult)).scalar_one() == 0


def test_unavailable_target_is_recorded_as_failed(setup, tmp_path):
    missing = SQLiteTargetAdapter(root=tmp_path, database_name="absent.db")
    outcome = service(setup, {"q": "SELECT 1"}, resolver=lambda ws: missing).submit(
        user_id=setup["owner"], workspace_id=setup["ws"], question="q"
    )
    assert (outcome.status, outcome.error_code) == ("failed", "target_unavailable")


def test_non_member_is_denied_before_anything_is_recorded_or_generated(setup):
    generator = MagicMock()
    resolver = MagicMock()
    workflow = ReadOnlyQueryService(
        setup["db"], resolver, QueryLimits(), provider=generator, codec=CODEC
    )
    with pytest.raises(WorkspaceAccessDenied):
        workflow.submit(user_id=setup["outsider"], workspace_id=setup["ws"], question="q")
    assert records(setup["db"]) == 0
    generator.generate.assert_not_called()
    resolver.assert_not_called()


def test_history_failure_prevents_generation_and_execution(setup, monkeypatch):
    generator = MagicMock()
    resolver = MagicMock()
    monkeypatch.setattr(
        "app.services.read_only_query.QueryHistoryRepository.create",
        MagicMock(side_effect=ApplicationDatabaseUnavailable()),
    )
    workflow = ReadOnlyQueryService(
        setup["db"], resolver, QueryLimits(), provider=generator, codec=CODEC
    )
    with pytest.raises(ApplicationDatabaseUnavailable):
        workflow.submit(user_id=setup["owner"], workspace_id=setup["ws"], question="q")
    generator.generate.assert_not_called()
    resolver.assert_not_called()


def test_history_scope_owner_sees_all_regular_sees_own(setup):
    workflow = service(setup)
    owner_record = workflow.submit(user_id=setup["owner"], workspace_id=setup["ws"], question="a")
    member_record = workflow.submit(user_id=setup["member"], workspace_id=setup["ws"], question="b")
    with setup["db"].session() as session:
        history = QueryHistoryService(session, CODEC)
        owner_view = history.list(
            WorkspaceAccess(setup["ws"], setup["owner"], "owner"), limit=10, before_id=None
        )
        member_view = history.list(
            WorkspaceAccess(setup["ws"], setup["member"], "regular_user"), limit=10, before_id=None
        )
    assert [e.question for e in owner_view] == ["b", "a"]
    assert [e.question for e in member_view] == ["b"]
    with pytest.raises(ResourceNotFound):
        detail(setup, setup["member"], owner_record.query_record_id, "regular_user")
    assert detail(setup, setup["owner"], member_record.query_record_id).entry.question == "b"


@pytest.mark.parametrize(
    "value, cell",
    [
        (None, {"kind": "null"}),
        ("", {"kind": "empty"}),
        ("x", {"kind": "text", "value": "x"}),
        (2**70, {"kind": "number", "value": str(2**70)}),
        (0.1, {"kind": "number", "value": "0.1"}),
        (bytes([0]), {"kind": "binary", "byteSize": 1}),
    ],
)
def test_cells_preserve_null_empty_and_exact_numbers(value, cell):
    assert encode_cell(value) == cell
    json.dumps(cell)


def test_membership_revocation_during_generation_stops_execution(setup, monkeypatch):
    workflow = service(setup)
    execute = MagicMock()
    monkeypatch.setattr(setup["adapter"], "execute_read_only", execute)

    def revoke(question, schema):
        with setup["db"].session() as session:
            assert WorkspaceRepository(session).remove_member(
                workspace_id=setup["ws"],
                user_id=setup["member"],
                removed_at=datetime.now(timezone.utc) + timedelta(seconds=1),
            )
        return "SELECT name FROM products"

    monkeypatch.setattr(workflow.provider, "generate", revoke)
    outcome = workflow.submit(user_id=setup["member"], workspace_id=setup["ws"], question="Names?")
    assert outcome.status == "denied"
    execute.assert_not_called()


def test_execution_timeout_is_persisted_and_never_retried(setup, monkeypatch):
    execute = MagicMock(side_effect=TargetQueryTimeout())
    monkeypatch.setattr(setup["adapter"], "execute_read_only", execute)
    outcome = service(setup, {"names?": "SELECT name FROM products"}).submit(
        user_id=setup["member"], workspace_id=setup["ws"], question="names?"
    )
    execute.assert_called_once()
    assert outcome.status == "timed_out"
    assert (
        detail(setup, setup["owner"], outcome.query_record_id).entry.row.error_code
        == "target_query_timeout"
    )
