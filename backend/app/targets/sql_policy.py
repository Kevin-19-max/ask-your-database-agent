"""Conservative lexical prefilter, dialect-aware AST allowlist and schema resolution."""

import re

import sqlglot
from sqlglot import exp
from sqlglot.optimizer.qualify import qualify
from sqlglot.optimizer.scope import traverse_scope

from app.targets.base import TargetQueryRejected
from app.targets.schema import Schema, permitted_table

ALLOWED_FUNCTIONS = frozenset(
    {
        # aggregates and window functions
        "avg",
        "count",
        "group_concat",
        "max",
        "min",
        "string_agg",
        "sum",
        "total",
        "row_number",
        "rank",
        "dense_rank",
        "percent_rank",
        "cume_dist",
        "ntile",
        "lag",
        "lead",
        "first_value",
        "last_value",
        "nth_value",
        # scalar
        "abs",
        "coalesce",
        "ifnull",
        "iif",
        "nullif",
        "length",
        "lower",
        "upper",
        "trim",
        "ltrim",
        "rtrim",
        "substr",
        "substring",
        "replace",
        "instr",
        "round",
        "sign",
        "char",
        "unicode",
        "quote",
        "typeof",
        "like",
        "glob",
        "likely",
        "unlikely",
        "concat",
        "concat_ws",
        "octet_length",
        # date and time
        "date",
        "time",
        "datetime",
        "julianday",
        "strftime",
        "unixepoch",
        "timediff",
        # math (when compiled in)
        "ceil",
        "ceiling",
        "floor",
        "trunc",
        "mod",
        "pow",
        "power",
        "sqrt",
        "exp",
        "ln",
        "log",
        "log10",
        "log2",
        "pi",
    }
)
MAX_SQL_LENGTH = 100_000
ALLOWED_FIRST_KEYWORDS = frozenset({"SELECT", "WITH"})
FORBIDDEN_KEYWORDS = frozenset(
    {
        "INSERT",
        "UPDATE",
        "DELETE",
        "MERGE",
        "UPSERT",
        "CREATE",
        "DROP",
        "ALTER",
        "TRUNCATE",
        "ATTACH",
        "DETACH",
        "PRAGMA",
        "VACUUM",
        "REINDEX",
        "GRANT",
        "REVOKE",
        "INTO",
        "COPY",
        "CALL",
        "EXECUTE",
        "BEGIN",
        "COMMIT",
        "ROLLBACK",
        "SAVEPOINT",
    }
)
_DOLLAR_TAG = re.compile(r"\$([A-Za-z_][A-Za-z0-9_]*)?\$")
_WORD = re.compile(r"[A-Za-z_][A-Za-z0-9_$]*")


def _scan(sql: str) -> tuple[list[str], list[int]]:
    """Return unquoted words and semicolon offsets, skipping literals and comments."""
    words: list[str] = []
    semicolons: list[int] = []
    i, n = 0, len(sql)
    while i < n:
        ch = sql[i]
        if ch in "'\"`":
            end = i + 1
            while True:
                end = sql.find(ch, end)
                if end < 0:
                    raise TargetQueryRejected("unterminated_literal")
                if end + 1 < n and sql[end + 1] == ch:
                    end += 2
                    continue
                break
            i = end + 1
        elif ch == "[":
            end = sql.find("]", i + 1)
            if end < 0:
                raise TargetQueryRejected("unterminated_literal")
            i = end + 1
        elif sql.startswith("--", i):
            end = sql.find("\n", i)
            i = n if end < 0 else end + 1
        elif sql.startswith("/*", i):
            end = sql.find("*/", i + 2)
            if end < 0:
                raise TargetQueryRejected("unterminated_comment")
            i = end + 2
        elif ch == "$" and (tag := _DOLLAR_TAG.match(sql, i)):
            end = sql.find(tag.group(0), tag.end())
            if end < 0:
                raise TargetQueryRejected("unterminated_literal")
            i = end + len(tag.group(0))
        elif ch == ";":
            semicolons.append(i)
            i += 1
        elif word := _WORD.match(sql, i):
            words.append(word.group(0).upper())
            i = word.end()
        else:
            i += 1
    return words, semicolons


def _prefilter(sql: str) -> str:
    """Return the single statement without a trailing semicolon, or raise TargetQueryRejected."""
    if not isinstance(sql, str) or not sql.strip():
        raise TargetQueryRejected("empty")
    if len(sql) > MAX_SQL_LENGTH or "\x00" in sql:
        raise TargetQueryRejected("too_long_or_invalid")
    words, semicolons = _scan(sql)
    if semicolons:
        tail = sql[semicolons[0] + 1 :]
        if len(semicolons) > 1 or _strip_comments(tail).strip():
            raise TargetQueryRejected("multiple_statements")
        sql = sql[: semicolons[0]]
    if not words or words[0] not in ALLOWED_FIRST_KEYWORDS:
        raise TargetQueryRejected("not_select")
    if FORBIDDEN_KEYWORDS.intersection(words):
        raise TargetQueryRejected("forbidden_keyword")
    return sql.strip()


def _strip_comments(fragment: str) -> str:
    fragment = re.sub(r"/\*.*?\*/", "", fragment, flags=re.S)
    return re.sub(r"--[^\n]*", "", fragment)


# Reject unfamiliar constructs by default, including locks, INTO, parameter placeholders,
# table-valued functions, commands and nested mutations. Parser aliases need explicit handling.
_NODES = frozenset(
    """select from table tablealias column identifier literal star alias where
join group having order ordered distinct limit offset subquery with cte union intersect except
paren and or not eq neq gt gte lt lte between in is null boolean exists like glob escape
add sub mul div mod neg dpipe datatype datatypeparam case if cast window windowspec
currentdate currenttime currenttimestamp tsordstotimestamp timetostr""".split()
)
_MAX_NODES = 512


def _check_nodes(tree: exp.Expr, sql: str, generated: bool) -> None:
    if not isinstance(tree.unnest(), exp.Select):
        raise TargetQueryRejected("not_select")
    for node in tree.walk():
        if isinstance(node, exp.Select) and not node.expressions:
            raise TargetQueryRejected("invalid_select")
        if isinstance(node, exp.Table):
            if (
                not isinstance(node.this, exp.Identifier)
                or node.db
                or node.catalog
                or not permitted_table(node.name)
            ):
                raise TargetQueryRejected("operation_not_permitted")
        if isinstance(node, exp.Column) and (node.db or node.catalog):
            raise TargetQueryRejected("operation_not_permitted")
        if generated and isinstance(node, exp.With) and node.args.get("recursive"):
            raise TargetQueryRejected("recursive_cte")
        if node.key in _NODES:
            continue
        if isinstance(node, exp.Func):
            # Check the spelling in the original statement, not only SQLGlot's normalized name.
            name = node.name if isinstance(node, exp.Anonymous) else node.sql_name()
            if "start" in node.meta:
                name = sql[node.meta["start"] : node.meta["end"] + 1]
            if name.lower() in ALLOWED_FUNCTIONS:
                continue
        raise TargetQueryRejected("operation_not_permitted")


def _resolve_columns(tree: exp.Expr, schema: Schema) -> None:
    tables = {
        t.name.lower(): {c.name.lower(): c.data_type for c in t.columns} for t in schema.tables
    }
    physical = [
        source
        for scope in traverse_scope(tree)
        for _, source in scope.selected_sources.values()
        if isinstance(source, exp.Table)
    ]
    if not physical or any(table.name.lower() not in tables for table in physical):
        raise TargetQueryRejected("unknown_table")
    # Qualify a disposable tree for name resolution only. Never execute rewritten SQL.
    qualify(
        tree,
        dialect=schema.dialect,
        schema=tables,
        validate_qualify_columns=True,
        max_nodes=_MAX_NODES,
    )


def validate_read_only_sql(sql: str, schema: Schema | None = None) -> str:
    statement = _prefilter(sql)
    if schema is not None and schema.dialect != "sqlite":
        raise TargetQueryRejected("unsupported_dialect")
    try:
        statements = sqlglot.parse(statement, read="sqlite", max_nodes=_MAX_NODES)
        if len(statements) != 1 or statements[0] is None:
            raise TargetQueryRejected("multiple_statements")
        tree = statements[0]
        _check_nodes(tree, statement, schema is not None)
        if schema is not None:
            _resolve_columns(tree, schema)
    except TargetQueryRejected:
        raise
    except Exception:
        # Parse, scope and complexity failures all fail closed. Parser diagnostics contain SQL.
        raise TargetQueryRejected("invalid_sql") from None
    return statement
