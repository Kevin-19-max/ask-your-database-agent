"""Fixed SQLite metadata operations. No rows, DDL, defaults or free-form comments leave here."""

import sqlite3
import time
from collections import defaultdict

from app.targets.base import TargetUnavailable
from app.targets.schema import IDENTIFIER, Column, Relationship, Schema, Table, permitted_table


def _affinity(declared: str) -> str:
    text = declared.upper()
    if "INT" in text:
        return "INTEGER"
    if any(token in text for token in ("CHAR", "CLOB", "TEXT")):
        return "TEXT"
    if not text or "BLOB" in text:
        return "BLOB"
    if any(token in text for token in ("REAL", "FLOA", "DOUB")):
        return "REAL"
    return "NUMERIC"


def _metadata_only(action, name, argument, database, source):
    if (
        action == sqlite3.SQLITE_PRAGMA
        and database == "main"
        and name in {"table_list", "table_xinfo", "foreign_key_list"}
    ):
        return sqlite3.SQLITE_OK
    return sqlite3.SQLITE_DENY


def discover(connection: sqlite3.Connection) -> Schema:
    connection.set_authorizer(_metadata_only)
    deadline = time.monotonic() + 3
    connection.set_progress_handler(lambda: int(time.monotonic() >= deadline), 500)
    tables: dict[str, Table] = {}
    # PRAGMA arguments cannot be bound: use only catalog names passing the identifier allowlist.
    for _, name, kind, count, without_rowid, strict in connection.execute("PRAGMA main.table_list"):
        if kind != "table" or not permitted_table(name) or count > 128:
            continue
        if len(tables) >= 256 or time.monotonic() >= deadline:
            raise TargetUnavailable("schema_limit")
        rows = connection.execute(f'PRAGMA main.table_xinfo("{name}")').fetchall()
        if not rows or any(not IDENTIFIER.fullmatch(row[1]) or row[6] for row in rows):
            continue
        keys = sum(bool(row[5]) for row in rows)
        columns = tuple(
            Column(
                name=col,
                data_type=_affinity(dtype),
                primary_key_position=pk,
                nullable=not (
                    required
                    or (
                        pk
                        and (strict or without_rowid or (keys == 1 and dtype.upper() == "INTEGER"))
                    )
                ),
            )
            for _, col, dtype, required, _, pk, _ in rows
        )
        tables[name.lower()] = Table(name=name, columns=columns)
    edges = defaultdict(list)
    for table in tables.values():
        for _, seq, parent, col, ref, *_ in connection.execute(
            f'PRAGMA main.foreign_key_list("{table.name}")'
        ):
            target = tables.get(parent.lower())
            if not target:
                continue
            source = next((c.name for c in table.columns if c.name.lower() == col.lower()), None)
            dest = next(
                (
                    c.name
                    for c in target.columns
                    if (c.name.lower() == ref.lower() if ref else c.primary_key_position == seq + 1)
                ),
                None,
            )
            if source and dest:
                edges[table.name].append(
                    Relationship(
                        table=table.name,
                        column=source,
                        referenced_table=target.name,
                        referenced_column=dest,
                    )
                )
            if len(edges[table.name]) > 64 or time.monotonic() >= deadline:
                raise TargetUnavailable("schema_limit")
    return Schema(
        dialect="sqlite",
        namespace="main",
        tables=tuple(
            t.model_copy(update={"foreign_keys": tuple(edges[t.name])})
            for t in sorted(tables.values(), key=lambda t: t.name)
        ),
    )
