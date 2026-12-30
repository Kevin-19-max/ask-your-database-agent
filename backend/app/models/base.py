from datetime import datetime, timezone
from typing import Annotated, Any

from sqlalchemy import BigInteger, DateTime, Identity, Integer, MetaData
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import DeclarativeBase, mapped_column
from sqlalchemy.sql.functions import FunctionElement
from sqlalchemy.types import TypeDecorator


class SQLiteUTCDateTime(TypeDecorator[datetime]):
    """SQLite storage for timestamptz: UTC text with fixed microsecond precision.

    SQLite has no time zone type; SQLAlchemy would otherwise silently drop offsets. Naive
    values are treated as UTC, matching the PostgreSQL session time zone (UTC).
    """

    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is not None:
            value = value.astimezone(timezone.utc)
        return value.replace(tzinfo=None)

    def process_result_value(self, value: datetime | None, dialect: Any) -> datetime | None:
        return None if value is None else value.replace(tzinfo=timezone.utc)


class utc_now(FunctionElement[datetime]):
    """Transaction timestamp default: now() on PostgreSQL, UTC text on SQLite."""

    type = DateTime(timezone=True)
    name = "now"
    inherit_cache = True


@compiles(utc_now)
def _compile_utc_now(element: utc_now, compiler: Any, **kw: Any) -> str:
    return "now()"


@compiles(utc_now, "sqlite")
def _compile_utc_now_sqlite(element: utc_now, compiler: Any, **kw: Any) -> str:
    # Same layout SQLAlchemy writes for SQLite DATETIME, so text comparison orders correctly.
    return "strftime('%Y-%m-%d %H:%M:%f000', 'now')"


TimestampType = DateTime(timezone=True).with_variant(SQLiteUTCDateTime(), "sqlite")
IdentityType = BigInteger().with_variant(Integer(), "sqlite")

BigInt = Annotated[int, mapped_column(BigInteger)]
# SQLite only auto-assigns keys for INTEGER PRIMARY KEY; tables using this key also set
# sqlite_autoincrement so identifiers are never reused, like PostgreSQL identity columns.
IdentityKey = Annotated[int, mapped_column(IdentityType, Identity(always=True), primary_key=True)]
Timestamp = Annotated[datetime, mapped_column(TimestampType)]
CreatedAt = Annotated[datetime, mapped_column(TimestampType, server_default=utc_now())]
SQLITE_IDENTITY = {"sqlite_autoincrement": True}


class Base(DeclarativeBase):
    metadata = MetaData(schema="application")
