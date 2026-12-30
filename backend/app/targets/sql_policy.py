"""Dialect-independent first gate for generated SQL (read-only MVP).

This lexical check is deliberately conservative and is NOT sufficient on its own: each
adapter must also enforce read-only access in the database itself (for SQLite: read-only
open mode, query_only and an authorizer allowlist evaluated by SQLite's own parser).
"""

import re

from app.targets.base import TargetQueryRejected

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


def validate_read_only_sql(sql: str) -> str:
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
