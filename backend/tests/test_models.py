import re
from pathlib import Path

from sqlalchemy import CheckConstraint, DateTime, LargeBinary, Text, UniqueConstraint
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import configure_mappers
from sqlalchemy.schema import CreateIndex, CreateTable

from app.models import AccessRequest, Base, DatabaseConnection, WriteConfirmation

SQL = (Path(__file__).resolve().parents[2] / "database/scripts/09_create_application_schema.sql").read_text(encoding="utf-8")
TABLES = dict(re.findall(
    r"CREATE TABLE IF NOT EXISTS application\.(\w+) \((.*?)^\);", SQL, re.M | re.S
))


def normalized(value):
    parts = re.split(r"('(?:''|[^'])*')", str(value))
    return "".join(
        part if index % 2 else re.sub(r"\s+", "", part).lower()
        for index, part in enumerate(parts)
    )


def test_schema_comparison_preserves_quoted_literal_case_and_whitespace():
    assert normalized("state IN ('active')") == normalized("STATE  IN ( 'active' )")
    assert normalized("state = 'Active'") != normalized("state = 'active'")
    assert normalized("state = 'active '") != normalized("state = 'active'")


def check_expressions(body):
    expressions = []
    for match in re.finditer(r"CHECK\s*\(", body):
        start = match.end()
        depth = 1
        end = start
        while depth:
            if body[end] == "(":
                depth += 1
            elif body[end] == ")":
                depth -= 1
            end += 1
        expressions.append(normalized(body[start:end - 1]))
    return sorted(expressions)


def test_all_ten_model_mappers_and_tables_compile_for_postgresql():
    configure_mappers()
    assert len(TABLES) == len(Base.metadata.tables) == 10
    assert set(TABLES) == {table.name for table in Base.metadata.tables.values()}
    for table in Base.metadata.sorted_tables:
        assert table.schema == "application"
        assert "CREATE TABLE application." in str(CreateTable(table).compile(dialect=postgresql.dialect()))


def test_columns_types_nullability_primary_keys_defaults_and_identity_match_script_09():
    for name, body in TABLES.items():
        table = Base.metadata.tables[f"application.{name}"]
        declarations = dict(re.findall(
            r"^    (\w+) ((?:bigint|integer|text|timestamptz|bytea|boolean|uuid)\b[^\n]*)",
            body, re.M,
        ))
        assert set(table.c.keys()) == set(declarations), name
        composite_pk = re.search(r"PRIMARY KEY \(([^)]+)\)", body)
        primary_keys = set(composite_pk.group(1).split(", ")) if composite_pk else {
            column for column, ddl in declarations.items() if "PRIMARY KEY" in ddl
        }
        assert {column.name for column in table.primary_key} == primary_keys
        for column_name, ddl in declarations.items():
            column = table.c[column_name]
            assert column.default is None
            assert column.onupdate is None
            assert column.nullable == ("NOT NULL" not in ddl and column_name not in primary_keys)
            expected_type = ddl.split()[0].rstrip(",").upper().replace("TIMESTAMPTZ", "TIMESTAMP WITH TIME ZONE")
            assert str(column.type.compile(dialect=postgresql.dialect())) == expected_type
            if isinstance(column.type, DateTime):
                assert column.type.timezone
            if "GENERATED ALWAYS AS IDENTITY" in ddl:
                assert column.identity is not None and column.identity.always
            else:
                assert column.identity is None
                default = re.search(r"DEFAULT (now\(\)|false|true|1|'[^']*')", ddl)
                if default:
                    assert normalized(column.server_default.arg) == normalized(default.group(1))
                else:
                    assert column.server_default is None
            if column_name.endswith("_encrypted"):
                assert isinstance(column.type, LargeBinary)
        expected_checks = check_expressions(body)
        actual_checks = sorted(
            normalized(constraint.sqltext)
            for constraint in table.constraints if isinstance(constraint, CheckConstraint)
        )
        assert actual_checks == expected_checks, name


def test_all_fourteen_foreign_keys_are_restrictive_and_composites_are_preserved():
    foreign_keys = [fk for table in Base.metadata.tables.values() for fk in table.foreign_key_constraints]
    assert len(foreign_keys) == 14
    assert all(fk.ondelete == "RESTRICT" for fk in foreign_keys)
    assert all(fk.onupdate is None and fk.deferrable is None and fk.initially is None for fk in foreign_keys)
    actual = {
        (fk.table.name, tuple(fk.column_keys), tuple(element.target_fullname for element in fk.elements))
        for fk in foreign_keys
    }
    assert actual == {
        ("workspaces", ("owner_id",), ("application.users.user_id",)),
        ("memberships", ("workspace_id",), ("application.workspaces.workspace_id",)),
        ("memberships", ("user_id",), ("application.users.user_id",)),
        ("database_connections", ("workspace_id",), ("application.workspaces.workspace_id",)),
        ("invitations", ("workspace_id",), ("application.workspaces.workspace_id",)),
        ("access_requests", ("workspace_id",), ("application.workspaces.workspace_id",)),
        ("access_requests", ("user_id",), ("application.users.user_id",)),
        ("query_results", ("query_record_id",), ("application.query_records.query_record_id",)),
        ("audit_events", ("actor_id",), ("application.users.user_id",)),
        ("audit_events", ("workspace_id",), ("application.workspaces.workspace_id",)),
        ("access_requests", ("workspace_id", "decider_id"),
         ("application.workspaces.workspace_id", "application.workspaces.owner_id")),
        ("query_records", ("workspace_id", "user_id"),
         ("application.memberships.workspace_id", "application.memberships.user_id")),
        ("write_confirmations", ("workspace_id", "owner_id"),
         ("application.workspaces.workspace_id", "application.workspaces.owner_id")),
        ("write_confirmations", ("workspace_id", "query_record_id", "owner_id"),
         ("application.query_records.workspace_id", "application.query_records.query_record_id",
          "application.query_records.user_id")),
    }


def test_unique_constraints_match_script_09():
    actual = {
        (table.name, tuple(column.name for column in constraint.columns))
        for table in Base.metadata.tables.values()
        for constraint in table.constraints
        if isinstance(constraint, UniqueConstraint)
    }
    assert actual == {
        ("workspaces", ("workspace_id", "owner_id")),
        ("invitations", ("key_hash",)),
        ("query_records", ("request_id",)),
        ("query_records", ("workspace_id", "query_record_id", "user_id")),
        ("write_confirmations", ("query_record_id",)),
    }


def test_named_indexes_match_script_including_partial_and_expression_indexes():
    expected = {
        normalized(match.replace(" IF NOT EXISTS", ""))
        for match in re.findall(r"CREATE (?:UNIQUE )?INDEX IF NOT EXISTS [^;]+", SQL)
    }
    actual = {
        normalized(CreateIndex(index).compile(dialect=postgresql.dialect()))
        for table in Base.metadata.tables.values() for index in table.indexes
    }
    assert actual == expected


def test_text_checks_remain_text_and_trigger_updated_values_are_marked():
    for table in Base.metadata.tables.values():
        for name in ("status", "state", "role", "decision", "operation"):
            if name in table.c:
                assert isinstance(table.c[name].type, Text)
    assert DatabaseConnection.__table__.c.configuration_version.server_onupdate is not None
    assert DatabaseConnection.__table__.c.fallback_opt_in.server_onupdate is not None
    assert {
        (table.name, column.name)
        for table in Base.metadata.tables.values() for column in table.c
        if column.server_onupdate is not None
    } == {
        ("database_connections", "configuration_version"),
        ("database_connections", "fallback_opt_in"),
        ("write_confirmations", "sample_encrypted"),
    }


def test_composite_relationships_resolve_after_class_construction_with_exact_join_pairs():
    configure_mappers()
    expected = [
        (AccessRequest.__mapper__.relationships["deciding_workspace"], {
            ("workspace_id", "workspace_id"), ("decider_id", "owner_id"),
        }),
        (WriteConfirmation.__mapper__.relationships["workspace"], {
            ("workspace_id", "workspace_id"), ("owner_id", "owner_id"),
        }),
        (WriteConfirmation.__mapper__.relationships["query_record"], {
            ("workspace_id", "workspace_id"), ("query_record_id", "query_record_id"),
            ("owner_id", "user_id"),
        }),
    ]
    for relationship, pairs in expected:
        assert {(local.name, remote.name) for local, remote in relationship.local_remote_pairs} == pairs


def test_relationships_are_explicit_read_only_and_never_implicitly_load_secrets():
    configure_mappers()
    for mapper in Base.registry.mappers:
        for relationship in mapper.relationships:
            assert relationship.viewonly
            assert relationship.lazy == "raise"
        for attribute in mapper.column_attrs:
            if attribute.key.endswith("_encrypted") or attribute.key in {"password_hash", "key_hash"}:
                assert attribute.deferred and attribute.raiseload
