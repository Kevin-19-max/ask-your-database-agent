# Ask Your Database Agent

The SRS baseline is `Ask Your Database Agent - SRS.md`, version 1.1 (draft).
The simplified V1 is a **local demo**: one workspace, one configured SQLite target and predefined
users. Follow [the SQLite setup](#local-development-with-sqlite-powershell) for React and FastAPI.
PostgreSQL remains the default application database provider; scripts 08/09 are unchanged.

**Not production-ready:** anyone with access to the demo can choose the Owner. Keep both servers
on `127.0.0.1`. Only use sample data. Question text, SQL and result snapshots are **not encrypted**.
There is no real authentication, public registration, password recovery, invitation flow, workspace
creation UI, connection management, write execution, LangGraph, MCP or PostgreSQL target adapter.

## Database boundaries

- `ask_your_database_agent.application` is backend persistence. Provision it independently with
  scripts 08 and 09 using `psql` as a provisioning administrator; see
  [database setup and verification](database/documentation/README.md).
- `ask_your_database.app` is an optional e-commerce target fixture (scripts 01–07).
  Customer workspace databases are external targets, not ORM-managed application schemas.
- Only `AYDA_APP_DB_*` environment variables configure the application pool. There is no
  generic `DATABASE_URL` or credential fallback. `AYDA_APP_DB_PROVIDER` selects `postgresql`
  (default) or `sqlite`. The PostgreSQL database name is deliberately fixed to match scripts 08/09.
- Target databases are configured separately with `AYDA_TARGET_*` and accessed only through
  `backend/app/targets/` adapters. The application database is never used as a query target.
- Provision a separate non-superuser LOGIN role (example name: `ayda_service`) with inherited
  membership in `ayda_backend`, using external administrative secret tooling. The group itself
  is NOLOGIN. Do not use `postgres`, `ayda_owner`, auditor or target credentials for the backend.
  Deployment must enforce least privilege and separate network/credential access.

## PostgreSQL application database (PowerShell)

Requires Python 3.11+ with venv/pip and reachable PostgreSQL provisioned with 08/09.
No schema creation, migrations, bootstrap, seed insertion or target SQL occurs on startup.

From the repository root:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".\backend[dev]"
$env:AYDA_APP_DB_HOST = Read-Host 'Application PostgreSQL host'
$env:AYDA_APP_DB_USER = Read-Host 'Application service LOGIN role'
$secret = Read-Host 'Application database password' -AsSecureString
$env:AYDA_APP_DB_PASSWORD = [System.Net.NetworkCredential]::new('', $secret).Password
$env:AYDA_APP_DB_SSLMODE = 'verify-full'
$env:AYDA_APP_DB_SSLROOTCERT = Read-Host 'PostgreSQL CA certificate path'
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Use the actual CA and matching server hostname. `verify-full` is the default; certificate and
hostname validation failures must be fixed rather than silently downgraded. Only for an explicitly
approved local disposable server without TLS, set `AYDA_APP_DB_SSLMODE=disable`.
Clear `AYDA_APP_DB_PASSWORD` from the shell after stopping the server; deployed secrets should be
injected by a secret manager. Never put passwords on command lines or in committed files.
`.env.example` lists settings, but the backend does **not** automatically load dotenv files.
Environment variables must be injected explicitly. Do not pass a secret env file to Uvicorn.

`/health/live` reports process liveness; `/health/ready` verifies connectivity, the expected database
name and existence of all ten mapped tables without reading application rows. Startup performs the
same check and fails closed. Database failures from the readiness endpoint return HTTP 503.
This is not full schema/ACL validation; use database verification too. A view or drifted table can
still satisfy the shallow existence probe. No business endpoints are registered.

## Local development with SQLite (PowerShell)

SQLite lets backend work continue without PostgreSQL. It is for local development and automated
tests only. Run every command from the repository root.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".\backend[dev]"

# Application database: SQLite file in the git-ignored data\ directory
$env:AYDA_APP_DB_PROVIDER = 'sqlite'
$env:AYDA_APP_DB_SQLITE_PATH = 'data\ask_your_database_agent.db'   # optional; this is the default

# Create or upgrade the schema (explicit; the server never creates or migrates the database)
.\.venv\Scripts\python.exe -m app.database.sqlite_migrations upgrade
.\.venv\Scripts\python.exe -m app.database.sqlite_migrations status

# Enable V1 for this shell. Seed once, on an empty development database only.
$env:AYDA_ENVIRONMENT = 'development'
$env:AYDA_DEV_PERSONAS = 'true'
./.venv/Scripts/python.exe -m app.seed

# Configure one target. Run the sample creation command only once.
$env:AYDA_TARGET_SQLITE_DATABASE = 'sample.db'
$env:AYDA_TARGET_SQLITE_ROOT = 'data\targets'                     # optional; this is the default
.\.venv\Scripts\python.exe -m app.targets.sample

# Start FastAPI, then check http://127.0.0.1:8000/health/ready
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

In another PowerShell window, with Node and npm available, run:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api/v1` to FastAPI on port 8000. The normal
production build disables demo selection. The [frontend guide](frontend/README.md) also describes
an explicit offline mock mode, separate from the V1 demo.

On later runs, set the same environment variables and start both servers. Skip the seed and
sample commands: they refuse to overwrite existing data. The seed is one transaction, reads
`database/seeds/v1_demo.json` (or `--file PATH`) and never runs on startup. It creates one Owner,
three Regular Users and three Applicants, two already pending and one ready to request access.

Relative paths resolve against the current directory, so start the server from the repository
root. Environment variables are set for the current PowerShell window only. To switch back to
PostgreSQL, run `Remove-Item Env:AYDA_APP_DB_PROVIDER` (or set it to `postgresql`) and configure
the PostgreSQL variables shown above.

| Variable | Default | Purpose |
|---|---|---|
| `AYDA_APP_DB_PROVIDER` | `postgresql` | `postgresql` or `sqlite` |
| `AYDA_APP_DB_SQLITE_PATH` | `data/ask_your_database_agent.db` | Application database file |
| `AYDA_APP_DB_SQLITE_BUSY_TIMEOUT_MS` | `5000` | Wait for a competing writer before returning 503 |
| `AYDA_APP_DB_POOL_*` | as PostgreSQL | Also bound the SQLite connection pool |
| `AYDA_ENVIRONMENT` | `production` | `development`, `test` or `production` |
| `AYDA_DEV_PERSONAS` | `false` | Only allowed in development; no sign-in or real credentials |
| `AYDA_TARGET_SQLITE_DATABASE` | unset | Filename only, e.g. `sample.db`, separate from the application DB |
| `AYDA_TARGET_PROVIDER` | `sqlite` | `sqlite`; `postgresql` is planned and refused |
| `AYDA_TARGET_SQLITE_ROOT` | `data/targets` | Only directory target files may be opened from |
| `AYDA_TARGET_STATEMENT_TIMEOUT_MS` | `30000` | Target query time limit |
| `AYDA_TARGET_MAX_ROWS` / `AYDA_TARGET_MAX_BYTES` | `1000` / `5242880` | Result caps (truncated, flagged) |

### Using the demo

1. On the Desk, choose **Which products are in stock?** and run it. The four examples map to fixed
   server-side SELECTs against the sample schema. No raw SQL is accepted for execution. Unmatched
   questions are saved as `not_generated` without executing anything. There is no general NL-to-SQL.
2. Switch personas in the side rail or **Index** drawer. Applicants can request access or refresh
   their status. As the Owner, open **Workspace > Access requests** to approve or reject. Approval
   creates membership in the same transaction; rejection permits a new request.
3. Switch back to an approved user. They can ask read-only questions and see their own history.
   The Owner sees all workspace history. Opening a snapshot does not run the query again.

### V1 contract

The default `IdentityProvider` resolves nobody. Only when both development settings are enabled does
`X-AYDA-Dev-Persona` select an existing sign-in identifier. It is not proof of identity. The server
loads active membership for each protected operation. Replace this provider with verified sessions
before a pilot. Never expose demo users or persona headers as production authentication.

| Endpoint under `/api/v1` | Access and behavior |
|---|---|
| `GET /dev/personas` | Development selector only; otherwise 404 |
| `GET /me` | Identity, role, own latest request, workspace only for members |
| `GET /workspace` | Members: connection status and sample questions; only Owner receives provider and database label |
| `GET /workspace/members` | Owner: membership states and roles |
| `GET /workspace/access-requests` | Owner: optional `status` filter |
| `POST /workspace/access-requests/{id}/approve` or `/reject` | Owner: decide one pending request |
| `POST /access-requests`, `GET /access-requests/mine` | Create a request as an applicant or read your own latest status |
| `POST /queries` | Member: JSON `{"question":"Which products are in stock?"}`; synchronous, returns the recorded outcome |
| `GET /queries?limit=20&before=42`, `GET /queries/{id}` | Role-scoped summaries and detail; use `next_before` for the next page |

See `/docs` for response models. Unknown identities get 401, forbidden roles 403, out-of-scope
history details 404 and duplicate pending requests 409. Errors include a correlation ID.

The workflow commits the question before execution, then stores status, timing, SQL when available,
error code and capped typed results. `PlaintextHistoryCodec` prefixes values with `plain:v1:` in the
existing `*_encrypted` columns so a future migration can distinguish these **unencrypted** rows.
Only development/test permit that codec. Encryption and existing-data migration remain deferred.

### How SQLite support works

- `app/database/sqlite.py` opens the file with `mode=rw` (the server never creates a missing
  database), registers PostgreSQL-compatible `btrim()`, and sets `foreign_keys=ON`,
  `busy_timeout`, `case_sensitive_like=ON` (PostgreSQL `LIKE` semantics), `recursive_triggers=OFF`,
  WAL journalling and `synchronous=FULL` on every connection. Each transaction starts with
  `BEGIN IMMEDIATE`, so a competing writer waits for the busy timeout and then receives a sanitized
  `application_database_busy` 503 instead of a lock-upgrade failure.
- The same models serve both providers. Dialect variants keep PostgreSQL DDL unchanged: identity
  keys become `INTEGER PRIMARY KEY AUTOINCREMENT` (never reused), UUIDs use the generic `Uuid`
  type, partial indexes carry `sqlite_where`, timestamps are stored as UTC text with fixed
  microsecond precision and returned time-zone aware, and the `application` schema is removed
  with `schema_translate_map`.
- Schema changes are ordered SQL files in `backend/app/database/sqlite_migrations/`, tracked with
  `PRAGMA user_version` and applied in one transaction each. Alembic was not adopted: PostgreSQL
  is provisioned by the authoritative psql scripts 08/09, and a second migration system would
  create a competing source of truth. Add a new numbered file for every SQLite schema change and
  make the equivalent change in the PostgreSQL scripts.
- Readiness on SQLite verifies foreign-key enforcement, `recursive_triggers=OFF`, the schema
  version and every mapped table and trigger, without reading application rows.

### Read-only target access

`app/targets/` keeps customer databases separate from application persistence. The SELECT-only
MVP applies, in order: backend workspace authorization (`WorkspaceAuthorizer`, active membership in
the application database), a conservative lexical policy (one statement, must start with
`SELECT`/`WITH`, no DML/DDL/transaction/`INTO` keywords), and then SQLite's own enforcement:
`mode=ro` handle, `PRAGMA query_only=ON`, an authorizer that permits only SELECT, column reads and
an allowlist of functions (blocking `sqlite_*`/`pragma_*` tables, `load_extension`, `randomblob`,
`zeroblob`, …), ATTACH disabled, `trusted_schema=OFF`, a progress-handler time limit, and row/byte
caps. Target files are addressed by name only and must sit directly inside `AYDA_TARGET_SQLITE_ROOT`.
Error messages omit SQL, driver text and filesystem paths. Only the backend selects a target.

### SQLite limitations (compared with PostgreSQL)

- No roles, grants or row-level permissions. The PostgreSQL service-role restrictions (including
  INSERT-only audit with no SELECT) cannot be expressed; anyone with OS access to the file can read
  or modify everything. Authorization is entirely in the backend.
- Script 09 triggers are reproduced as SQLite triggers, but SQLite cannot modify `NEW` values. The
  connection version bump and fallback reset run as `AFTER UPDATE` triggers. Two corrections that
  PostgreSQL applies automatically are **rejected** instead and must be supplied by the backend:
  set `fallback_opt_in = false` when adding or replacing read-only credentials, and set
  `sample_encrypted = NULL` when deciding a write confirmation.
- Column types are not strictly enforced (type affinity), `lower()` and the case-insensitive
  sign-in index fold ASCII only, and `func.now()` in ad-hoc queries renders `CURRENT_TIMESTAMP` in a
  different text format. Use Python UTC datetimes for comparisons.
- No application-database statement or lock timeout other than the busy timeout; no TLS, network
  access or connection limits. Writes are serialized: one writer at a time across all workers.
- SQLite and PostgreSQL SQL dialects differ. SQL generated for one target dialect must not be sent to
  the other, and tests passing on SQLite do not prove PostgreSQL behaviour.

### Preparing for PostgreSQL

Remain PostgreSQL-specific and still required before deployment: scripts 08/09 (schema, triggers,
roles, grants), TLS settings, server-side statement/lock/idle timeouts, the readiness query using
`current_database()`/`to_regclass`, and a live PostgreSQL integration suite. The PostgreSQL target
adapter (read-only role, `statement_timeout`, `default_transaction_read_only`, TLS, allowed
destinations) is planned behind the same `TargetDatabaseAdapter` interface. When PostgreSQL becomes
available: provision 08/09, unset `AYDA_APP_DB_PROVIDER` (or set it to `postgresql`), set the
PostgreSQL variables, and run the live verification described below. Data in the SQLite file is not
migrated automatically.

## Persistence architecture

- `backend/app/settings.py`: immutable Pydantic settings, secret password, secure TLS default,
  validated connection/pool/time limits and URL construction without DSN string interpolation.
- `backend/app/database/`: one Psycopg 3 synchronous SQLAlchemy 2.0 engine per FastAPI lifespan,
  bounded QueuePool, pre-ping, recycle-on-checkout, rollback-on-return, session factory, safe errors,
  correlation context and JSON lifecycle/error logging. SQL/parameters/raw exceptions are not logged.
  Recycling is not a background idle-connection reaper. Each worker has its own configured pool.
- `backend/app/models/`: all ten tables, actual column types/defaults, ALWAYS identity keys,
  timestamp time zones, checks, unique constraints, fourteen restrictive FKs and named indexes.
  Enum-like fields remain TEXT + CHECK, not PostgreSQL enum types. The existing history BYTEA/BLOB columns store versioned plaintext in the demo.
- `backend/app/repositories/`: readiness, scoped workspace, request and history access, and insert-only audit persistence.
  Audit uses an inline Core INSERT without RETURNING/identity retrieval, because the service cannot
  SELECT audit data. Do not use ORM `add(AuditEvent(...))` or generic audit read/update repositories.
- `backend/app/services/`: readiness, authorization, membership decisions, SELECT workflow and scoped history.
- `backend/app/main.py`: lazy settings at startup, threadpool lifecycle probes/disposal, health routes
  and safe database error envelopes with server-generated correlation IDs. AnyIO is pinned explicitly
  for cancellation-shielded disposal. Startup and shutdown SQLAlchemy failures are sanitized.

Synchronous SQLAlchemy + Psycopg 3 is intentional: no pre-existing async architecture existed.
Use synchronous FastAPI routes/dependencies or explicitly offload blocking work from async code.
Sessions belong to a single operation, never concurrent tasks or a shared global variable. The
session context owns one transaction: commit on successful exit, rollback on exception/cancellation,
close on every exit. SQLAlchemy failures also trigger best-effort session invalidation, including
rollback/close failures. Failed pool disposal remains retryable while rejecting new sessions.
Repositories never commit and operations are never automatically retried. FastAPI must drain active
requests before lifespan shutdown: engine disposal closes checked-in connections, not checked-out
sessions. No wrapper can guarantee cleanup if the driver, network or process fails irrecoverably;
these failure paths require live verification. Connection loss during application commit may have
an uncertain outcome; the error does not assert
rollback or permit retry. Always treat writes as potentially committed when reconciling failures.

For future routes, inject `Depends(get_application_session, scope="function")` so commit failure
is handled before sending a success response. Materialize safe response DTOs while the session is
open; sessions expire objects on commit. Never return ORM entities directly. Sensitive columns are
deferred with raiseload and relationships are view-only with lazy loading disabled. These are
accidental-disclosure safeguards, **not authorization**: future repositories must enforce trusted
workspace/requester predicates and endpoint authorization on every business access. No generic
unscoped CRUD repository or public credential endpoint is supplied.

Script 09 remains authoritative for triggers, roles and grants. SQLAlchemy metadata alone cannot
recreate them; **never call `Base.metadata.create_all()` as provisioning**. Workspace insertion must
let the trigger create the Owner membership. Connection-version/fallback updates and confirmation
sample clearing remain database-owned; models mark trigger-updated values as server-generated.
Refresh deliberately when reading changed trigger-managed values. Ownership, request/confirmation
immutability and restrictive history preservation remain enforced by PostgreSQL, not ORM cascades.

## Tests and current verification status

From the repository root after installation:

```powershell
.\.venv\Scripts\python.exe -m pytest backend/tests -v
.\.venv\Scripts\python.exe -m ruff check backend
.\.venv\Scripts\python.exe -m ruff format --check backend
```

Tests never touch existing data: SQLite tests create migrated databases in pytest's temporary
directory, and the conftest fixture clears `AYDA_APP_DB_*`/`AYDA_TARGET_*` from the environment.

The PostgreSQL-oriented unit tests use PostgreSQL compilation, real unbound SQLAlchemy session
transaction events, and mocks. They cover model imports/mappers and exact composite relationship joins,
script-09 table/column/type/nullability/server-default/identity/check/index/unique-constraint parity,
all fourteen FK targets, absence of Python-side defaults, sensitive-column loading, connection
settings, transaction events and cleanup, invalidation/disposal failures, log/output sanitization,
audit INSERT shape without SELECT/RETURNING, and FastAPI startup/shutdown/cancellation/error handling.
The schema normalizer preserves case and whitespace inside quoted literals; it is a comparison aid
for this checked-in DDL, not a general PostgreSQL parser. No-connection transaction-event tests do
not exercise DBAPI commit/rollback. Unit tests do not prove actual privileges, PostgreSQL
transactions, triggers, TLS or connectivity.

The SQLite tests run against real SQLite files: migration (idempotency, rollback on failure,
refusal of newer schemas), model-to-schema compatibility (columns, keys, all foreign keys, unique and
partial indexes), foreign-key, unique and CHECK enforcement, every trigger equivalent, UTC
timestamps, commit/rollback, busy-lock handling, readiness, FastAPI startup/dependency/shutdown,
workspace authorization denials, the SQL policy, and the read-only target adapter (each database
layer is tested independently, plus timeout, truncation and path-escape cases).

Actual status on this development host (Python 3.13.17, SQLite 3.50.4, Windows):

- `python -m pytest backend/tests`: **244 passed** (including V1 API, seed and history tests).
  One pre-existing test parsed `timestamptz,` with its trailing comma; the test parser was fixed.
- `python -m ruff check backend`: passed.
- `python -m ruff format --check backend`: the new files are formatted; pre-existing files were
  never ruff-formatted and still report differences. They were not mass-reformatted.
- SQLite end-to-end smoke test: migration CLI, sample target creation, Uvicorn startup and
  `/health/ready` returned 200. Browser smoke covered a request, approval, read-only SELECT,
  requester isolation and an Owner reopening a stored snapshot through the Vite proxy.
- Existing `tests/verify_database.ps1 -StaticOnly`: not rerun. Previously blocked by Windows
  script execution policy; no policy bypass or policy change was attempted.
- Live PostgreSQL bootstrap/SQL tests and SQLAlchemy integration tests: **NOT RUN**; no PostgreSQL
  installation is available. SQLite results do not substitute for them.

The existing disposable-cluster SQL verification procedure is in
`database/documentation/README.md`; run it only on a permitted host. It verifies SQL support,
not the new ORM's live integration. A future PostgreSQL-backed ORM suite must verify trigger
refreshes, service-login grants, audit INSERT without SELECT, actual commit/rollback and pool cleanup.
Strict review found and corrected import-time NameError risks in composite relationship definitions:
annotation-only class attributes must be resolved lazily, not referenced before declarative class
construction finishes. The DDL itself required no change. Model imports, mapper configuration and
script-09 parity tests now execute and pass; live PostgreSQL behaviour remains unverified.

Authentication development is not signed off for PostgreSQL deployment until a real PostgreSQL
service-login smoke test establishes mapping, grants, audit
INSERT without RETURNING, commit/rollback cleanup and trigger behavior. Further live tests must
exercise rollback/close failures, connection loss, pool exhaustion/recovery, TLS hostname/CA
rejection and graceful shutdown with checked-out sessions. Never infer those results from mocks.
