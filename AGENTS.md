# Project working conventions

- Baseline: root SRS v1.1 draft. Unresolved decisions are not approved requirements.
- Application persistence is `ask_your_database_agent.application` (scripts 08/09).
  `ask_your_database.app` (01–07) is an optional target fixture, never application persistence.
- Backend: Python 3.11+, SQLAlchemy 2.0 synchronous Psycopg 3, Pydantic Settings.
  Configure only via `AYDA_APP_DB_*`; dotenv is not automatically loaded. See root README.
- Install from root: `python -m pip install -e "./backend[dev]"` in a virtual environment.
- Unit tests: `python -m pytest backend/tests -v`.
  Lint: `python -m ruff check backend`; format check: `python -m ruff format --check backend`.
- Run: `python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000`.
- Never bootstrap with ORM create_all or execute the psql scripts through SQLAlchemy.
  Script 09 owns triggers/grants, automatic Owner membership and server-managed connection versions.
- Audit persistence must use the inline Core insert repository; the service has no audit SELECT
  permission, including RETURNING. Do not use generic CRUD or ORM identity retrieval for audit rows.
- Use function-scoped session dependencies so commit completes before a success response. Never
  return ORM models directly, log raw database errors/DSNs/parameters, or share sessions across tasks.
- No target engines, authentication, encryption services, LangGraph, MCP or query execution are
  implemented. Future business repositories must enforce trusted workspace/requester scope.
- Database SQL verification is Windows-only via `tests/verify_database.ps1`, using its own disposable
  cluster. Do not run SQL assertion files against an existing service. Never bypass execution policy.
- On the implementation host Python and PostgreSQL tools were unavailable and the static PowerShell
  runner was policy-blocked. Unit/lint/live integration results remain unverified; consult the root
  README and report actual execution results rather than assuming tests passed.
- Composite ORM relationships referencing annotation-only class attributes must resolve them lazily
  with callables. Bare class-body references can raise NameError before SQLAlchemy builds the mapper.
- Disposal assumes graceful request draining; engine.dispose does not close checked-out sessions.
  No-connection SQLAlchemy transaction-event tests remain unit tests, not PostgreSQL integration.
