"""Target (customer) database access, kept separate from the application database.

Only the SQLite development adapter exists. The PostgreSQL target adapter is planned and is
deliberately not stubbed. Schema discovery belongs to MCP; nothing here is exposed to an LLM.
"""
