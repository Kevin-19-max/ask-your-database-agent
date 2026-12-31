"""Portable, data-free schema contract for the metadata tools and SQL validator."""

import re
from typing import Protocol

from pydantic import BaseModel, ConfigDict

from app.models import Base

IDENTIFIER = re.compile(r"[A-Za-z_][A-Za-z0-9_]{0,62}")
RESERVED = frozenset(table.name.lower() for table in Base.metadata.tables.values()) | {
    "information_schema",
    "pg_catalog",
    "application",
    "sys",
}


def permitted_table(name: str) -> bool:
    return (
        bool(IDENTIFIER.fullmatch(name))
        and name.lower() not in RESERVED
        and not name.lower().startswith(("sqlite_", "pragma_", "pg_", "sys_"))
    )


class Metadata(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Column(Metadata):
    name: str
    data_type: str
    nullable: bool
    primary_key_position: int


class Relationship(Metadata):
    table: str
    column: str
    referenced_table: str
    referenced_column: str


class Table(Metadata):
    name: str
    columns: tuple[Column, ...]
    foreign_keys: tuple[Relationship, ...] = ()


class Schema(Metadata):
    dialect: str
    namespace: str
    tables: tuple[Table, ...]


class SchemaReader(Protocol):
    def read_schema(self) -> Schema: ...
