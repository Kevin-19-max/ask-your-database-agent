# Project working conventions

- Baseline: root SRS v1.1 draft. Unresolved decisions are not approved requirements.
- Application persistence is `ask_your_database_agent.application` (scripts 08/09).
  `ask_your_database.app` (01–07) is an optional target fixture, never application persistence.
- Backend: Python 3.11+, SQLAlchemy 2.0 synchronous Psycopg 3, Pydantic Settings.
  Application DB settings use `AYDA_APP_DB_*`; dotenv is not automatically loaded. See root README.
- `AYDA_APP_DB_PROVIDER=sqlite` is for local development/tests only (default stays `postgresql`).
  SQLite schema = numbered SQL files in `backend/app/database/sqlite_migrations/` applied with
  `python -m app.database.sqlite_migrations upgrade`; never on startup, never via create_all.
  Every SQLite schema change needs the matching change in PostgreSQL scripts 08/09 and vice versa.
  SQLite cannot modify NEW in triggers: the backend must set `fallback_opt_in=false` when adding
  read-only credentials and `sample_encrypted=NULL` when deciding a confirmation.
- Target databases live behind `backend/app/targets/` (`AYDA_TARGET_*`); never mix them with the
  application database. SELECT-only: lexical prefilter, SQLGlot AST and schema checks, then
  database-enforced read-only layers. `ReadOnlyQueryService` owns execution and history.
  The PostgreSQL target adapter is planned; do not stub it with fake behaviour.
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
- V1 `/api/v1`: one workspace and one target. Resolve identity through `IdentityProvider` and
  authorize per request. Development personas are not authentication. Never expose them remotely.
  `python -m app.seed` is explicit, development-only, for an empty database. Use sample data only:
  history is plaintext in development/test; production authentication and encryption are deferred.
  Examples are suggestions only. LangGraph uses request-local MCP metadata tools and a backend
  Azure OpenAI provider. Never give the model execution tools or accept SQL from clients.
  Tests use offline HTTP responses unless explicitly run with `--live-azure` (billable).
- Database SQL verification is Windows-only via `tests/verify_database.ps1`, using its own disposable
  cluster. Do not run SQL assertion files against an existing service. Never bypass execution policy.
- Python 3.13 is available in `.venv`; unit/SQLite tests and ruff check run and pass. PostgreSQL is
  not installed and the static PowerShell runner was policy-blocked, so live PostgreSQL results
  remain unverified. Report actual execution results rather than assuming tests passed.
- `ruff format --check` fails on pre-existing files that were never formatted; format only files
  you create or substantially rewrite rather than mass-reformatting.
- Shell heredocs in this environment can truncate long inputs and collapse backslashes; verify
  written files (e.g. `wc -l`, `tail`) and use the file editor for content with backslashes.
- Composite ORM relationships referencing annotation-only class attributes must resolve them lazily
  with callables. Bare class-body references can raise NameError before SQLAlchemy builds the mapper.
- Frontend (`frontend/`): React 19 + TS strict + Vite 8 + Tailwind v4 (`@theme` in `src/index.css`).
  Commands inside `frontend/`: `npm run lint`, `npm run build`, `npm test` (Vitest + jsdom). Node was not
  installed system-wide on the implementation host; a portable Node 26 LTS was used from `~/.local/node`.
  Vite dev uses the local V1 API by default. Explicit `VITE_AYDA_SERVICE_MODE=mock` is the isolated
  simulated preview. Use service contracts and hooks in UI code, not mock internals.
- Disposal assumes graceful request draining; engine.dispose does not close checked-out sessions.
  No-connection SQLAlchemy transaction-event tests remain unit tests, not PostgreSQL integration.
