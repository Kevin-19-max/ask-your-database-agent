import hashlib
import sqlite3
from contextlib import closing

import pytest

from app.targets.base import (
    QueryLimits,
    TargetProviderNotImplemented,
    TargetQueryRejected,
    TargetQueryTimeout,
    TargetUnavailable,
)
from app.targets.factory import TargetDatabaseSettings, create_target_adapter
from app.targets.sample import create_sample
from app.targets.sqlite import SQLiteTargetAdapter


@pytest.fixture
def target(tmp_path):
    root = tmp_path / "targets"
    root.mkdir()
    path = root / "shop.db"
    connection = sqlite3.connect(path)
    connection.executescript("""
        CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, price NUMERIC, note TEXT);
        INSERT INTO products VALUES (1, 'Chai', 18, NULL), (2, 'Tofu', 23.25, ''),
            (3, 'Ipoh Coffee', 46, 'x');
        CREATE TABLE big (n INTEGER);
        WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < 3000)
        INSERT INTO big SELECT x FROM c;
    """)
    connection.close()
    return SQLiteTargetAdapter(root=root, database_name="shop.db"), path


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def test_select_returns_columns_rows_and_preserves_null_and_empty(target):
    adapter, _ = target
    result = adapter.execute_read_only(
        "SELECT name, price, note FROM products ORDER BY id", QueryLimits()
    )
    assert result.columns == ("name", "price", "note")
    assert result.rows == (("Chai", 18, None), ("Tofu", 23.25, ""), ("Ipoh Coffee", 46, "x"))
    assert (result.row_count, result.truncated, result.truncation_reason) == (3, False, None)
    adapter.check_connection()


@pytest.mark.parametrize(
    "sql",
    [
        "INSERT INTO products (name) VALUES ('x')",
        "UPDATE products SET price = 0",
        "DELETE FROM products",
        "DROP TABLE products",
        "CREATE TABLE t (x INTEGER)",
        "ALTER TABLE products ADD COLUMN y",
        "PRAGMA query_only = OFF",
        "ATTACH DATABASE 'other.db' AS other",
        "SELECT 1; DELETE FROM products",
    ],
)
def test_writes_ddl_pragmas_and_multiple_statements_are_rejected(target, sql):
    adapter, path = target
    before = digest(path)
    with pytest.raises(TargetQueryRejected):
        adapter.execute_read_only(sql, QueryLimits())
    assert digest(path) == before


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM sqlite_master",
        "SELECT * FROM pragma_table_info('products')",
        "SELECT load_extension('anything')",
        "SELECT randomblob(8)",
        "SELECT zeroblob(8)",
        "SELECT sqlite_version()",
    ],
)
def test_database_authorizer_blocks_internal_tables_and_unsafe_functions(target, sql):
    adapter, _ = target
    with pytest.raises(TargetQueryRejected) as caught:
        adapter.execute_read_only(sql, QueryLimits())
    assert caught.value.reason == "operation_not_permitted"
    # The AST now rejects these before SQLite sees them. Exercise the authorizer separately.
    with closing(adapter._connect()) as connection:
        with pytest.raises(sqlite3.DatabaseError, match="prohibited|not authorized"):
            connection.execute(sql)


@pytest.mark.parametrize(
    "statement",
    [
        "DELETE FROM products",
        "INSERT INTO products (name) VALUES ('x')",
        "DROP TABLE products",
    ],
)
def test_each_database_layer_independently_prevents_writes(target, statement):
    """Bypass the lexical policy to prove read-only is enforced by SQLite itself."""
    adapter, path = target
    before = digest(path)
    connection = adapter._connect()
    try:
        with pytest.raises(sqlite3.DatabaseError):  # authorizer
            connection.execute(statement)
        connection.set_authorizer(None)
        with pytest.raises(sqlite3.OperationalError):  # PRAGMA query_only
            connection.execute(statement)
        connection.execute("PRAGMA query_only = OFF")
        with pytest.raises(sqlite3.OperationalError, match="readonly"):  # mode=ro handle
            connection.execute(statement)
    finally:
        connection.close()
    assert digest(path) == before


def test_row_and_byte_limits_truncate_results(target):
    adapter, _ = target
    rows = adapter.execute_read_only("SELECT n FROM big ORDER BY n", QueryLimits(max_rows=1000))
    assert (rows.row_count, rows.truncation_reason) == (1000, "row_limit")
    size = adapter.execute_read_only(
        "SELECT 'abcdefghij' AS v FROM big", QueryLimits(max_rows=5000, max_bytes=100)
    )
    assert (size.row_count, size.truncation_reason) == (10, "byte_limit")
    both = adapter.execute_read_only(
        "SELECT 'abcdefghij' AS v FROM big", QueryLimits(max_rows=10, max_bytes=100)
    )
    assert (both.row_count, both.truncation_reason) == (10, "both")


def test_long_running_query_is_interrupted_by_timeout(target):
    adapter, _ = target
    with pytest.raises(TargetQueryTimeout):
        adapter.execute_read_only(
            "WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) "
            "SELECT count(*) FROM c",
            QueryLimits(timeout_ms=200),
        )


def test_query_failure_is_sanitized(target):
    adapter, path = target
    with pytest.raises(Exception) as caught:
        adapter.execute_read_only("SELECT missing_column FROM products", QueryLimits())
    assert caught.value.code == "target_query_failed"
    assert "missing_column" not in str(caught.value) and str(path) not in str(caught.value)


@pytest.mark.parametrize(
    "name",
    [
        "../shop.db",
        r"..\shop.db",
        "sub/shop.db",
        r"C:\Windows\x.db",
        "/etc/passwd",
        "shop",
        ".hidden.db",
        "shop.db?mode=rwc",
        "",
    ],
)
def test_target_names_cannot_escape_the_target_root(target, name):
    adapter, path = target
    with pytest.raises(TargetUnavailable) as caught:
        SQLiteTargetAdapter(root=path.parent, database_name=name)
    assert str(path.parent) not in str(caught.value)


def test_missing_target_file_is_reported_without_creating_it(target):
    _, path = target
    adapter = SQLiteTargetAdapter(root=path.parent, database_name="absent.db")
    with pytest.raises(TargetUnavailable):
        adapter.check_connection()
    assert not (path.parent / "absent.db").exists()


def test_factory_creates_sqlite_adapter_and_refuses_unimplemented_postgresql(tmp_path, monkeypatch):
    monkeypatch.setenv("AYDA_TARGET_SQLITE_ROOT", str(tmp_path / "targets"))
    create_sample()
    with pytest.raises(FileExistsError):
        create_sample()
    adapter = create_target_adapter(TargetDatabaseSettings(), database_name="sample.db")
    result = adapter.execute_read_only(
        "SELECT category, count(*) FROM products GROUP BY category ORDER BY category",
        TargetDatabaseSettings().limits(),
    )
    assert result.rows[0] == ("Beverages", 2)
    with pytest.raises(TargetProviderNotImplemented):
        create_target_adapter(
            TargetDatabaseSettings(provider="postgresql"), database_name="sample.db"
        )
