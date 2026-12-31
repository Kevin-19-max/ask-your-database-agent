"""Request-local MCP server and client. No network listener or caller-selected target."""

import re

import anyio
from mcp import Client, types
from mcp.server import Server
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from app.targets.base import TargetDatabaseError, TargetUnavailable
from app.targets.schema import Metadata, Relationship, Schema, SchemaReader, Table

MAX_TABLES = 8
MAX_CONTEXT = 24000


class NoArguments(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Describe(NoArguments):
    table: str = Field(pattern="^[A-Za-z_][A-Za-z0-9_]{0,62}$")


class Related(NoArguments):
    tables: list[str] = Field(min_length=1, max_length=MAX_TABLES)


class Catalog(Metadata):
    namespace: str
    dialect: str
    tables: tuple[str, ...]


class Relationships(Metadata):
    relationships: tuple[Relationship, ...]


TOOLS = {
    "list_tables": (NoArguments, Catalog),
    "describe_table": (Describe, Table),
    "get_relationships": (Related, Relationships),
}


def schema_server(target: SchemaReader) -> Server:
    # Cache only for the lifetime of this one question, never across workspaces or requests.
    snapshot: Schema | None = None

    async def list_tools(context, params):
        return types.ListToolsResult(
            tools=[
                types.Tool(
                    name=name,
                    inputSchema=args.model_json_schema(),
                    outputSchema=output.model_json_schema(),
                )
                for name, (args, output) in TOOLS.items()
            ]
        )

    async def call(context, params):
        nonlocal snapshot
        try:
            args = TOOLS[params.name][0].model_validate(params.arguments or {})
            if snapshot is None:
                snapshot = target.read_schema()
            tables = {t.name: t for t in snapshot.tables}
            if isinstance(args, Describe):
                result = tables[args.table]
            elif isinstance(args, Related):
                selected = set(args.tables)
                if not selected.issubset(tables) or len(selected) != len(args.tables):
                    raise KeyError
                result = Relationships(
                    relationships=tuple(
                        edge
                        for table in snapshot.tables
                        for edge in table.foreign_keys
                        if edge.table in selected or edge.referenced_table in selected
                    )
                )
            else:
                result = Catalog(
                    namespace=snapshot.namespace, dialect=snapshot.dialect, tables=tuple(tables)
                )
        except (KeyError, ValidationError, TargetDatabaseError):
            return types.CallToolResult(
                isError=True,
                content=[types.TextContent(type="text", text="Schema request unavailable.")],
            )
        return types.CallToolResult(content=[], structuredContent=result.model_dump(mode="json"))

    return Server("ayda-schema", on_list_tools=list_tools, on_call_tool=call)


def _tokens(text: str) -> set[str]:
    return {token.removesuffix("s") for token in re.findall("[a-z0-9]+", text.lower())}


async def _read(target: SchemaReader, question: str) -> Schema:
    async with Client(schema_server(target), read_timeout_seconds=5) as client:

        async def tool(name: str, **args):
            response = await client.call_tool(name, args)
            if response.is_error:
                raise TargetUnavailable("schema_unavailable")
            return response.structured_content

        catalog = Catalog.model_validate(await tool("list_tables"))
        if not catalog.tables:
            raise TargetUnavailable("no_tables")
        words = _tokens(question)
        ranked = sorted(catalog.tables, key=lambda name: -len(words & _tokens(name)))
        seeds = ranked[:4]
        edges = Relationships.model_validate(await tool("get_relationships", tables=seeds))
        neighbors = [name for fk in edges.relationships for name in (fk.table, fk.referenced_table)]
        selected = list(dict.fromkeys(seeds + neighbors + ranked))[:MAX_TABLES]
        tables = []
        remaining = MAX_CONTEXT
        for name in selected:
            table = Table.model_validate(await tool("describe_table", table=name))
            size = len(table.model_dump_json())
            if size <= remaining:
                tables.append(table)
                remaining -= size
        if not tables:
            raise TargetUnavailable("schema_too_large")
        names = {t.name for t in tables}
        return Schema(
            dialect=catalog.dialect,
            namespace=catalog.namespace,
            tables=tuple(
                t.model_copy(
                    update={
                        "foreign_keys": tuple(
                            f for f in t.foreign_keys if f.referenced_table in names
                        )
                    }
                )
                for t in tables
            ),
        )


def retrieve_schema(target: SchemaReader, question: str) -> Schema:
    # FastAPI runs the synchronous service in its worker pool. Each MCP session owns its loop.
    try:
        return anyio.run(_read, target, question)
    except Exception:
        # SDK/transport errors may include tool arguments or nested exception groups.
        raise TargetUnavailable("schema_unavailable") from None
