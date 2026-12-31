import pytest

from app.targets.base import TargetQueryRejected
from app.targets.sql_policy import MAX_SQL_LENGTH, validate_read_only_sql


@pytest.mark.parametrize(
    "sql, expected",
    [
        ("SELECT 1", "SELECT 1"),
        ("  select name from products;  ", "select name from products"),
        ("SELECT 1; -- trailing comment", "SELECT 1"),
        ("WITH t AS (SELECT 1 AS x) SELECT x FROM t", "WITH t AS (SELECT 1 AS x) SELECT x FROM t"),
        ("(SELECT 1)", "(SELECT 1)"),
        ("SELECT 'a;b', \"delete\" FROM t", "SELECT 'a;b', \"delete\" FROM t"),
        ("SELECT 'it''s; DROP TABLE x' AS v", "SELECT 'it''s; DROP TABLE x' AS v"),
        ("SELECT /* ; insert */ 1", "SELECT /* ; insert */ 1"),
        ("SELECT replace(name, 'a', 'b') FROM t", "SELECT replace(name, 'a', 'b') FROM t"),
    ],
)
def test_single_select_statements_are_accepted(sql, expected):
    assert validate_read_only_sql(sql) == expected


@pytest.mark.parametrize(
    "sql, reason",
    [
        ("", "empty"),
        ("   ", "empty"),
        ("INSERT INTO t VALUES (1)", "not_select"),
        ("UPDATE t SET x = 1", "not_select"),
        ("DELETE FROM t", "not_select"),
        ("REPLACE INTO t VALUES (1)", "not_select"),
        ("CREATE TABLE t (x INTEGER)", "not_select"),
        ("DROP TABLE t", "not_select"),
        ("ALTER TABLE t ADD COLUMN y", "not_select"),
        ("PRAGMA writable_schema = ON", "not_select"),
        ("ATTACH DATABASE 'x.db' AS x", "not_select"),
        ("EXPLAIN SELECT 1", "not_select"),
        ("SELECT 1; SELECT 2", "multiple_statements"),
        ("SELECT 1; DROP TABLE t", "multiple_statements"),
        ("SELECT 1;;", "multiple_statements"),
        ("WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d", "forbidden_keyword"),
        ("SELECT * INTO new_table FROM t", "forbidden_keyword"),
        ("SELECT * FROM t FOR UPDATE", "forbidden_keyword"),
        ("SELECT 'unterminated", "unterminated_literal"),
        ("SELECT 1 /* open", "unterminated_comment"),
        ("SELECT $$ open", "unterminated_literal"),
        ("SELECT 1\x00", "too_long_or_invalid"),
    ],
)
def test_non_select_multiple_and_malformed_statements_are_rejected(sql, reason):
    with pytest.raises(TargetQueryRejected) as caught:
        validate_read_only_sql(sql)
    assert caught.value.reason == reason
    assert str(caught.value) == "The query was rejected by the read-only policy."


def test_oversized_sql_is_rejected():
    with pytest.raises(TargetQueryRejected) as caught:
        validate_read_only_sql("SELECT " + "1," * MAX_SQL_LENGTH + "1")
    assert caught.value.reason == "too_long_or_invalid"


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM products FOR SHARE",
        "SELECT * FROM main.products",
        "SELECT * FROM information_schema.tables",
        "SELECT * FROM pg_catalog.pg_class",
        "SELECT * FROM users",
        "SELECT * FROM query_records",
        "SELECT * FROM pragma_table_info('products')",
        "SELECT readfile('other.db') FROM products",
        "SELECT load_extension('test') FROM products",
        "SELECT * FROM products WHERE id IN (SELECT id FROM memberships)",
        "SELECT name FROM products; /* end */ SELECT name FROM products",
        "WITH t AS (UPDATE products SET name = NULL RETURNING name) SELECT name FROM t",
        "SELECT FROM products",
        "SELECT name FROM products WHERE name = ?",
        "SELECT name FROM products UNION SELECT name FROM users",
        "SELECT randomblob(100) FROM products",
    ],
)
def test_ast_denies_unsupported_shapes(sql):
    with pytest.raises(TargetQueryRejected):
        validate_read_only_sql(sql)
