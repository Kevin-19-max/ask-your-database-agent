# Ask Your Database Agent

The SRS baseline is `Ask Your Database Agent - SRS.md`, version 1.1 (draft).
The backend currently implements only the application database integration foundation.
Authentication, authorization endpoints, encryption services, target connections, SQL execution,
LangGraph and MCP are not implemented. Do not expose this foundation as a complete product.

## Database boundaries

- `ask_your_database_agent.application` is backend persistence. Provision it independently with
  scripts 08 and 09 using `psql` as a provisioning administrator; see
  [database setup and verification](database/documentation/README.md).
- `ask_your_database.app` is an optional e-commerce target fixture (scripts 01–07).
  Customer workspace databases are external targets, not ORM-managed application schemas.
- Only `AYDA_APP_DB_*` environment variables configure the application pool. There is no
  generic `DATABASE_URL`, workspace engine factory, target session dependency or credential
  fallback. The application database name is deliberately fixed to match scripts 08/09.
- Provision a separate non-superuser LOGIN role (example name: `ayda_service`) with inherited
  membership in `ayda_backend`, using external administrative secret tooling. The group itself
  is NOLOGIN. Do not use `postgres`, `ayda_owner`, auditor or target credentials for the backend.
  Deployment must enforce least privilege and separate network/credential access.

## Install and run (PowerShell)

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

## Persistence architecture

- `backend/app/settings.py`: immutable Pydantic settings, secret password, secure TLS default,
  validated connection/pool/time limits and URL construction without DSN string interpolation.
- `backend/app/database/`: one Psycopg 3 synchronous SQLAlchemy 2.0 engine per FastAPI lifespan,
  bounded QueuePool, pre-ping, recycle-on-checkout, rollback-on-return, session factory, safe errors,
  correlation context and JSON lifecycle/error logging. SQL/parameters/raw exceptions are not logged.
  Recycling is not a background idle-connection reaper. Each worker has its own configured pool.
- `backend/app/models/`: all ten tables, actual column types/defaults, ALWAYS identity keys,
  timestamp time zones, checks, unique constraints, fourteen restrictive FKs and named indexes.
  Enum-like fields remain TEXT + CHECK, not PostgreSQL enum types. BYTEA remains opaque encrypted
  envelopes; this task does not implement encryption/decryption or pretend arbitrary bytes are secure.
- `backend/app/repositories/`: fixed readiness metadata query and insert-only audit persistence.
  Audit uses an inline Core INSERT without RETURNING/identity retrieval, because the service cannot
  SELECT audit data. Do not use ORM `add(AuditEvent(...))` or generic audit read/update repositories.
- `backend/app/services/`: readiness orchestration; no business workflows yet.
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

Unit tests use PostgreSQL compilation, real unbound SQLAlchemy session transaction events, and
mocks, never SQLite. They cover model imports/mappers and exact composite relationship joins,
script-09 table/column/type/nullability/server-default/identity/check/index/unique-constraint parity,
all fourteen FK targets, absence of Python-side defaults, sensitive-column loading, connection
settings, transaction events and cleanup, invalidation/disposal failures, log/output sanitization,
audit INSERT shape without SELECT/RETURNING, and FastAPI startup/shutdown/cancellation/error handling.
The schema normalizer preserves case and whitespace inside quoted literals; it is a comparison aid
for this checked-in DDL, not a general PostgreSQL parser. No-connection transaction-event tests do
not exercise DBAPI commit/rollback. Unit tests do not prove actual privileges, PostgreSQL
transactions, triggers, TLS or connectivity.

Actual status on this development host:

- `python -m pytest backend/tests`: could not start (Python absent; exit 9009). No unit pass count.
- `python -m ruff check backend` and `python -m ruff format --check backend`: both could not
  start (exit 9009). No lint or formatting success is claimed.
- Existing `tests/verify_database.ps1 -StaticOnly`: blocked by Windows script execution policy.
  No policy bypass or policy change was attempted.
- Live PostgreSQL bootstrap/SQL tests and SQLAlchemy integration tests: **NOT RUN**; no PostgreSQL
  connection or usable PostgreSQL installation was available. No SQLite substitute was used.

The existing disposable-cluster SQL verification procedure is in
`database/documentation/README.md`; run it only on a permitted host. It verifies SQL support,
not the new ORM's live integration. A future PostgreSQL-backed ORM suite must verify trigger
refreshes, service-login grants, audit INSERT without SELECT, actual commit/rollback and pool cleanup.
Strict review found and corrected import-time NameError risks in composite relationship definitions:
annotation-only class attributes must be resolved lazily, not referenced before declarative class
construction finishes. The DDL itself required no change. Model/schema parity after those fixes is
source-reviewed only; imports and runtime compatibility remain unverified on this host.

Authentication development is not signed off until Python import/unit/lint checks execute
successfully and a real PostgreSQL service-login smoke test establishes mapping, grants, audit
INSERT without RETURNING, commit/rollback cleanup and trigger behavior. Further live tests must
exercise rollback/close failures, connection loss, pool exhaustion/recovery, TLS hostname/CA
rejection and graceful shutdown with checked-out sessions. Never infer those results from mocks.
