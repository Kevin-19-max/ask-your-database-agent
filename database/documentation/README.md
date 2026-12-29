# Database foundation — SRS v1.1 audit

For safe Windows testing, use the [disposable-cluster verification package](#windows-postgresql-verification-package) below. Never run the SQL test files against an existing database service.

## Two databases, two purposes

| Database | Schema / owner | Consumers | Contents |
|---|---|---|---|
| `ask_your_database` | `app` / `app_owner` | Development target for backend execution and MCP discovery | Eight existing e-commerce fixture tables |
| `ask_your_database_agent` | `application` / `ayda_owner` | Backend persistence only; never the LLM or generated SQL | Ten application entities from SRS §9 |

Existing names are preserved for compatibility. The target fixture is optional and is NOT a schema installed in a customer's database (§5.3). No backend, MCP, ORM, migration runner or initialization implementation currently exists: their checked-in files and configuration files are empty. Documentation examples describe intended integration, not functioning application endpoints.

## Apply order

Use **psql**, as a provisioning administrator able to create databases/roles and SET ROLE to the object owners. These scripts contain psql commands and are not portable SQL-driver migrations. Provisioning authority is not an application credential. PostgreSQL 14+ syntax is used (CREATE OR REPLACE TRIGGER); supported release selection remains OD-14.

Target fixture (optional):

```sh
psql -X -v ON_ERROR_STOP=1 -d postgres -f database/scripts/01_create_database.sql
psql -X -v ON_ERROR_STOP=1 -d ask_your_database -f database/scripts/02_create_schema.sql
psql -X -v ON_ERROR_STOP=1 -d ask_your_database -f database/scripts/03_create_tables.sql
psql -X -v ON_ERROR_STOP=1 -d ask_your_database -f database/scripts/04_create_indexes.sql
psql -X -v ON_ERROR_STOP=1 -d ask_your_database -f database/scripts/05_create_constraints.sql
psql -X -v ON_ERROR_STOP=1 -d ask_your_database -f database/scripts/06_seed_data.sql
psql -X -v ON_ERROR_STOP=1 -d ask_your_database -f database/scripts/07_create_readonly_role.sql
```

06 is development-only and optional. It deliberately aborts on populated fixture tables rather than merging or deleting data. It assumes unused identity sequences. Other scripts can be rerun against the expected structure; IF NOT EXISTS does not reconcile arbitrary schema drift. 03 transfers ownership of existing fixture tables to app_owner, including dependent identity sequences; review this change before applying to an existing installation. 07 revokes and reapplies fixture ACLs, so review custom grants first. Run during a maintenance window: normal CREATE INDEX and ownership changes can lock objects.

Application persistence (independent of 01–07):

```sh
psql -X -v ON_ERROR_STOP=1 -d postgres -f database/scripts/08_create_application_database.sql
psql -X -v ON_ERROR_STOP=1 -d ask_your_database_agent -f database/scripts/09_create_application_schema.sql
```

Do not mount this entire mixed-database directory in docker-entrypoint-initdb.d: database selection must be explicit and seed installation must be opt-in. No working Compose deployment is supplied yet. Connection authentication, host and TLS options must be provisioned externally; do not put passwords on command lines.

## Application persistence contract

- `users`: case-insensitive unique identifier; encoded Argon2id/bcrypt hash only. The prefix CHECK is a format guard, NOT proof of a valid adaptive hash. Backend must use a vetted implementation.
- `workspaces`: fixed creator/Owner, Pending Connection or Active. An insert trigger creates the Owner membership atomically. Owner identity and membership cannot be changed, removed or demoted.
- `memberships`: one role per workspace/user; only owner and regular_user; Active/Removed. Removal retains history. Reapproval can reactivate the Regular User row; historical visibility after rejoining remains OD-18.
- `database_connections`: at most one saved configuration per workspace; valid port; encrypted Owner password; optional paired read-only username/password; fallback defaults false. Replacing read-only credentials resets opt-in. Relevant edits increment configuration_version. Unconfigured workspaces may have no row; report Not Configured for that case.
- `invitations`: 32-byte hash of a cryptographically random invitation key, never the key. At most one active invitation. Backend generates at least 128 random bits and atomically deactivates old/inserts new keys. No proposed seven-day expiry is imposed while OD-08 remains open.
- `access_requests`: one pending request per workspace/user, immutable decided state, decision attributed to workspace Owner. Backend checks Active workspace, key, nonmembership and approval authorization; approval and membership creation share one transaction with row locking. Rejection creates no membership.
- `query_records`: globally unique request UUID for deduplication; encrypted original question and candidate SQL; all eleven §9.2 statuses; timestamps, duration and safe error code. Workspace/requester reference an existing membership, including removed memberships retained for history.
- `query_results`: one encrypted snapshot per record; payload contains ordered column descriptors and ordered row arrays (not dictionaries that lose duplicate column names), typed value encoding, row count, byte count, truncation flag/reason. Limits remain configurable backend responsibilities, not hard-coded proposed numbers.
- `write_confirmations`: immutable workspace/Owner/request/connection-version/statement binding, preview count, encrypted sample and table, bulk marker, expiry and decision timestamps. Owner must also be the query requester. Database rejects repeated decisions, late confirmation and stale connection versions, and clears sample on decision. Backend must compare exact decrypted SQL, validate table-name entry and SQL, atomically consume the token, and never retry target writes. Expiry worker must transition pending expired rows and clear samples; SQL does not run a scheduler. No atomic commit is claimed across the application and target databases.
- `audit_events`: actor/workspace (nullable for pre-authentication failures), event type, server time, correlation UUID. Backend can INSERT but cannot read/update/delete audit records; operators use ayda_auditor. No arbitrary payload field that invites logging tokens/results. Required events must be emitted by backend in the same application transaction as the action.

All timestamps use timestamptz. Restrictive FKs preserve history pending OD-06/07. No destructive erasure job is shipped: an operator must use a reviewed, specifically approved transaction deleting children before parents; Owner membership protection requires a separately reviewed maintenance procedure. Backups and external copies must be included in any erasure policy. Retention is not silently assigned proposed periods.

## Encryption and trust boundaries

Encrypted BYTEA fields contain a backend-produced, versioned authenticated-encryption envelope: algorithm/version, external key identifier, fresh nonce, ciphertext and authentication tag. Encryption keys must remain in an external secret/key store and never in this database or container images. Bind envelopes to workspace, entity ID and field with associated data. SQL cannot tell ciphertext from arbitrary bytes; encrypt/decrypt and key rotation are unimplemented backend work. Preview samples, target table identifiers and confirmation statements are encrypted too. Question/SQL/result encryption exceeds merely labelling a plaintext TEXT column sensitive.

NFR-003 also requires infrastructure encryption of database volumes, WAL, temporary storage and backups; script changes do not establish it. Sanitized error codes only: raw PostgreSQL errors can reveal data values. Do not send credentials or result rows to the LLM.

## Privileges

| Role | Purpose | Rights |
|---|---|---|
| app_owner | NOLOGIN target fixture owner | DDL during reviewed migrations only |
| ai_readonly | Target credential group | CONNECT, schema USAGE, table SELECT; no sequence privileges |
| ai_target_writer | Target Owner credential group | CONNECT, schema USAGE, SELECT/INSERT/UPDATE/DELETE, sequence USAGE; no TRUNCATE/CREATE |
| ayda_owner | NOLOGIN application owner | Schema migration authority |
| ayda_backend | NOLOGIN service group | SELECT/INSERT/UPDATE on application operational tables; audit INSERT; sequence USAGE |
| ayda_auditor | NOLOGIN operator group | Audit SELECT only |

Provision separate non-superuser LOGIN roles and grant only the appropriate group, using external secret tooling. Existing ai_readonly LOGIN accounts are preserved; no passwords are provisioned by these scripts. NOLOGIN does not invalidate existing login sessions or prevent group membership. A role without a password can still authenticate by certificate, peer or trust rules; pg_hba.conf matters. Group session defaults are not inherited by login members: configure actual logins and explicit execution transactions.

PUBLIC database access/temporary-object privileges and schema CREATE are revoked for managed databases. Fixture ACLs and application schema/table/sequence/function ACLs are explicit. Default privileges are scoped to the actual object creator. New application objects intentionally receive NO automatic backend access: migrations must review grants. No end user gets application SQL credentials. The shared backend role is trusted and can see all workspaces; **there is no RLS policy**, and every API query must enforce workspace and requester scope. Database FKs prevent cross-workspace confirmation links, not unauthorized SELECTs by a compromised backend.

PostgreSQL grants are additive: NOINHERIT and a REVOKE on one role cannot defeat PUBLIC rights elsewhere or SET ROLE memberships. Before accepting a read-only credential, backend must inspect effective privileges across all schemas/tables/views, schema/database CREATE, role memberships, ownership, superuser/bypass attributes and callable functions. The fixture role setup is not a complete arbitrary-cluster credential validator. Generated statements need a PostgreSQL-aware AST validator, function allow-list and explicit READ ONLY transactions for both Regular Users and Owner SELECTs. On read-only credential failure: FAIL, never switch credentials. SQL does not enforce human write confirmation on the external database.

## Requirements traceability matrix

Counts below are **20 grouped database-audit items**, not counts of individual FR/NFR/AC identifiers. Every FR range is mapped; cross-cutting BR/UC/AC requirements inherit the same limitations. Before correction: 0 COMPLIANT, 2 PARTIALLY COMPLIANT, 14 NON-COMPLIANT, 1 NOT APPLICABLE, 3 NOT IMPLEMENTED / NEEDS APPLICATION CODE. After correction: 1 COMPLIANT, 15 PARTIALLY COMPLIANT, 0 NON-COMPLIANT, 1 NOT APPLICABLE, 3 NOT IMPLEMENTED / NEEDS APPLICATION CODE. Post-correction ratings are design/static assessments, **not execution certification**.

| SRS Requirement | Expected Database Support | Existing Implementation | Status | Required Correction |
|---|---|---|---|---|
| AS-04; §5.3; §9 | Separate persistence/target | Before: target only; now independent 08/09 | COMPLIANT | Deploy separately; never expose application DB to agent |
| FR-001–002; NFR-002 | Account identity/hash | users and format guard | PARTIALLY COMPLIANT | Backend adaptive hashing/authentication |
| FR-003–006; NFR-009 | Revocation/expiry/auth checks | No session implementation | NOT IMPLEMENTED / NEEDS APPLICATION CODE | FastAPI authentication and session design |
| FR-007–011; BR-001–002 | Fixed Owner and state | workspaces, automatic protected Owner membership | PARTIALLY COMPLIANT | Backend Active-state and Owner API gates |
| FR-012–023 | Connection storage/status | Port/pair constraints, check time, error code | PARTIALLY COMPLIANT | Backend test-before-save, SSRF/DNS/TLS, superuser refusal, cleanup |
| FR-019; NFR-003; §9.4 | Encrypted sensitive content | BYTEA envelopes; no key column | PARTIALLY COMPLIANT | Backend authenticated encryption + infra encrypted storage/backups |
| FR-024–031 | Hashed/rotatable key, pending uniqueness | invitations, partial unique indexes | PARTIALLY COMPLIANT | Backend randomness, replacement transaction, generic errors and key validation |
| FR-032–037 | Final Owner decisions | Owner FK and immutable decision trigger | PARTIALLY COMPLIANT | Backend approval/membership transaction and concurrency tests |
| FR-038–041 | Roles, removal, immutable Owner | memberships checks and triggers | PARTIALLY COMPLIANT | Backend authorized member management/rechecks |
| FR-042–062; FR-065–066 | Stateless agent + safe SQL | Backend/MCP empty | NOT IMPLEMENTED / NEEDS APPLICATION CODE | LangGraph, metadata tools, parser/validator and protocol controls |
| FR-063–071; §7.4 | Credential/transaction protection | SELECT and CRUD fixture groups, limits/defaults | PARTIALLY COMPLIANT | Backend live RBAC, READ ONLY, one-command protocol, timeout controls |
| FR-072–075 | Dedup/status/persistence gate | Unique request UUID, statuses | PARTIALLY COMPLIANT | Backend lock/claim, bounded concurrency, no write retry, Outcome Unknown |
| FR-076–085; §9.2 | Capped typed results, complete history | Encrypted snapshot and status metadata | PARTIALLY COMPLIANT | Backend cap while fetching, typed serialization; frontend safe table rendering |
| FR-086–092; NFR-004 | Scoped immutable-user history | Workspace/requester FK and pagination indexes | PARTIALLY COMPLIANT | Backend predicates on every list/detail/result; no user mutation endpoints |
| FR-093–104; §9.1 | Bound expiring single-use preview | Confirmation constraints/guard, sample cleanup on decision | PARTIALLY COMPLIANT | Backend preview, bulk check, audit, expiry worker, exact SQL and row-count rollback |
| FR-105–112; BR-015 | Paired credential, explicit fallback | Versioned configuration, opt-in false/reset | PARTIALLY COMPLIANT | Backend effective-rights validation, no failure fallback, both-mode tests |
| FR-104; NFR-008,010 | Restricted audit/no secret logs | Audit metadata only; append-only service grants | PARTIALLY COMPLIANT | Backend event emission/sanitization and log scan |
| NFR-001,021,029; §5.2 | TLS, backup/restore, Docker | Configuration empty | PARTIALLY COMPLIANT | Infrastructure deployment, secret injection, TLS and restore drills |
| §9.3; OD-06/07/18 | Retention/deletion/rejoining policy | Restrictive preservation, unresolved decisions | NOT APPLICABLE | Stakeholder decisions before automated erasure/retention |
| AC-001–036; NFR-006 | Release verification | Rollback smoke tests supplied, not executed | NOT IMPLEMENTED / NEEDS APPLICATION CODE | Execute DB tests and full adversarial/API/integration suite |

Other reviewed requirements are not SQL-script defects: NFR-005 parameterization (backend), NFR-007 rate limits (backend/gateway), NFR-011–016 performance/pools (backend/infrastructure benchmarks), NFR-017–020 recovery/cleanup (execution workers), NFR-022–024 scale/concurrency configuration (backend/infrastructure), NFR-025–028 modularity/coverage/contracts/log correlation (application/CI), NFR-030–033 usability/accessibility (frontend). Sections 5, 8 and 10 remain application interface, workflow and failure-handling obligations. Section 12 future scope is excluded. Open decisions in §13 are not silently adopted as mandatory requirements; notably OD-02/04/05/11/13–18 still need resolution.

## Windows PostgreSQL verification package

### Safety model and prerequisites

Use `tests/verify_database.ps1`; do not point the SQL test files at an existing service. The runner accepts **no host, existing data-directory, production database or production credential arguments**. It creates a new private cluster in a GUID-named `ayda-pg-verification-*` directory under the current user's temporary directory, restricts its Windows ACL to that user, initializes SCRAM authentication, and binds a dynamically selected port on 127.0.0.1. A port collision aborts startup; it never falls back to an existing server. SQL guards compare the private server marker and data directory before mutations. Included SQL test files are guarded too. These guards prevent accidental use, not deliberate tampering by an administrator.

Prerequisites:

- Windows, **Windows PowerShell 5.1 or PowerShell 7**, and your organization's permission to execute the repository's `.ps1` file. Run as a normal developer account, not an elevated service account.
- A full PostgreSQL **16+ installation**, with `postgres.exe`, `initdb.exe`, `pg_ctl.exe` and `psql.exe` from the same major release and installation directory. Use a currently supported, patched release. This is the verification-runner baseline; the SQL uses PostgreSQL 14+ trigger syntax, and the product's supported-version decision remains OD-14. No version compatibility is claimed from unexecuted tests.
- Permission to launch local child processes, bind a loopback port, create a temporary directory and set its ACL. No Windows service, Docker, backend, Python, external database or pre-existing application role is required.
- Enough disk space for a disposable PostgreSQL cluster. Do not run on a host whose security policy forbids local database processes.

Environment/configuration:

| Setting | Required? | Treatment |
|---|---|---|
| `AYDA_PG_BIN` | Optional | PostgreSQL bin directory; alternative to `-PgBin`. If both absent, runner looks for psql.exe on PATH |
| Existing `PG*` variables | No | Temporarily cleared, then restored in finally; explicit private connection parameters are always used |
| `PGPASSWORD`, `AYDA_VERIFICATION_PASSWORD` | Generated internally | Random per-run test-only credential; never supply production values. An ACL-protected initdb password file is deleted after initialization and on normal failure cleanup |
| `PGSSLMODE=disable` | Internal/private only | Applies only to this temporary loopback cluster. Does not weaken deployed database TLS requirements |
| `PGCONNECT_TIMEOUT=5`, `PGAPPNAME`, `PGCLIENTENCODING=UTF8` | Internal | Bounded connection attempt, identification and encoding |
| `verification_token`, `verification_data_dir` | Internal psql variables | Runner-generated safety identities, not application encryption keys |

The password is supplied via the process environment and an initdb password file, not command-line arguments. It is temporary authentication material, not an application credential. Normal output logs do not contain result snapshots or the generated password. Forced process termination can skip cleanup; see below.

### Exact PowerShell commands

From a PowerShell terminal at the repository root:

```powershell
Set-Location 'C:\ask-your-database-agent'

# No PostgreSQL required; does not start a server or create a cluster.
& .\tests\verify_database.ps1 -StaticOnly

# Complete live run, retaining the stopped cluster and logs for inspection.
& .\tests\verify_database.ps1 -PgBin 'C:\Program Files\PostgreSQL\16\bin'

# Alternative: configure the binary location for this shell, then run.
$env:AYDA_PG_BIN = 'C:\Program Files\PostgreSQL\16\bin'
& .\tests\verify_database.ps1

# Complete live run with explicit removal of this run's stopped cluster/logs.
& .\tests\verify_database.ps1 -RemoveArtifacts
```

Use your actual installation directory; the `16` directory above is an example, not auto-installation. Choose ONE live-run form; each invocation creates a fresh cluster. No production username, password, server or port is needed. Do not use `-SingleTransaction` / `psql -1` for the bootstrap: scripts 01 and 08 issue CREATE DATABASE outside a transaction.

If PowerShell reports that script execution is disabled, **stop and use your organization's approved signing/execution-policy process**. This package does not change execution policy or recommend bypass flags. Syntax-only parsing can still be requested without running the script:

```powershell
$tokens = $null
$parseErrors = $null
$null = [System.Management.Automation.Language.Parser]::ParseFile(
    (Join-Path (Get-Location) 'tests\verify_database.ps1'),
    [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count) { $parseErrors; throw 'PowerShell syntax errors' }
'PowerShell syntax parsed; no script, SQL or PostgreSQL tests executed.'
```

A successful static run checks the PowerShell parser, nine-file manifest, psql fail-fast directives and 8/10 entity declaration counts. It does **not** parse PostgreSQL SQL or prove constraints/permissions.

### Bootstrap dependencies verified by inspection

| Step | Initial database | Dependency / behavior |
|---|---|---|
| 01_create_database.sql | postgres | Creates app_owner and target database; cannot run in one enclosing transaction |
| 02_create_schema.sql | ask_your_database | Requires 01; creates/hardens app schema |
| 03_create_tables.sql | ask_your_database | Requires 02; tables/FKs created parent-first; transfers existing fixture ownership to app_owner |
| 04_create_indexes.sql | ask_your_database | Requires 03; includes partial payment uniqueness |
| 05_create_constraints.sql | ask_your_database | Requires 03; normally follows 04; table-scoped constraint guards |
| 06_seed_data.sql | ask_your_database | Requires tables/indexes/constraints; fresh fixture with unused identities; once only |
| 07_create_readonly_role.sql | ask_your_database | Requires 01–05, not seed data; creates target credential groups and grants |
| 08_create_application_database.sql | postgres | Independent of 01–07; creates ayda groups and separate application database |
| 09_create_application_schema.sql | ask_your_database_agent | Requires 08; checks current database; ten entities, functions/triggers, grants |

The runner executes this exact numbered sequence, with explicit database selection for every invocation and fail-fast native exit-code checks. It uses a private initdb administrator, avoiding ambiguity about CREATEDB/CREATEROLE versus SET ROLE/ownership privileges. Database scripts contain fixed database and cluster-role names, so merely changing PGDATABASE or choosing disposable database names in an existing cluster is NOT isolation. Scripts 02–07 are not general wrong-database guards; the runner supplies that protection. Do not mount all nine files blindly into a single Docker initialization connection.

Seed installation must happen before smoke tests: identity allocations are not rolled back even when row mutations are rolled back. Seed rerun is deliberately rejected, not silently skipped or made into a migration. IF NOT EXISTS in other scripts is safe for the expected structure, not a schema-drift reconciliation mechanism.

### Roles and database prerequisites

The runner creates all databases and roles inside its own fresh cluster:

| Role | Type | Verification use |
|---|---|---|
| ayda_verify_admin | LOGIN superuser, private test cluster only | initdb bootstrap, endpoint checks, SET ROLE assertions, snapshots and role provisioning |
| app_owner | NOLOGIN | Target database/schema/table/identity-sequence creator |
| ai_readonly | NOLOGIN group on fresh bootstrap | Target SELECT-only credential privileges |
| ai_target_writer | NOLOGIN group | Target CRUD and identity sequence USAGE; not DDL/TRUNCATE |
| ayda_owner | NOLOGIN | Application database/schema/table creator |
| ayda_backend | NOLOGIN group | Operational table access and audit INSERT only |
| ayda_auditor | NOLOGIN group | Audit SELECT only |
| ayda_verify_reader | LOGIN, INHERIT, non-superuser | Real connection with ai_readonly membership only |
| ayda_verify_writer | LOGIN, INHERIT, non-superuser | Real connection with ai_target_writer membership only |

Test-only LOGIN roles use the generated temporary credential. They are not runtime application roles and are never provisioned in an existing installation. Group session settings are not inherited by login members. LOGIN-01 deliberately requests READ WRITE to prove the reader's ACL restrictions independently; LOGIN-03 explicitly starts READ ONLY using the writer credential to test the fallback transaction protection independently. Neither replaces backend credential-selection tests.

### Test files and execution phases

- `tests/database_foundation.sql`: guarded administrator dispatcher; opens a transaction in each database and rolls back all row/schema assertions.
- `tests/database_verification_guard.sql`: verifies private cluster identity before included tests can mutate anything.
- `tests/database_test_helpers.sql`: SECURITY INVOKER assertions; exact expected SQLSTATE checks with optional trigger-message checks. Unexpected errors and unexpected success both fail; no swallowed assertion exceptions.
- `tests/database_target_tests.sql`: target schema, seeds, reconciliation, ACLs, future object defaults and integrity constraints.
- `tests/database_application_tests.sql`: creates instances of all ten application entities; validates ownership, invitations, requests, credentials, history/results, confirmation lifecycle and audit boundaries.
- `tests/database_login_permissions.sql`: separate authenticated reader/writer sessions, independent of administrator SET ROLE tests.
- `tests/verify_database.ps1`: bootstrap, SQL suite, login probes, rejected-seed check, bootstrap rerun and repeated suite.

After the first suite, the runner commits synthetic canary rows covering all ten application entities in the private application database (including separate read-result and pending-write records). It snapshots all 18 application/target tables and their schema sequences **in memory**. It expects seed rerun to exit with psql script error code 3 and the populated-fixture guard message, then requires unchanged target data/sequences. It reruns 01–05/07–09, requires unchanged data/sequences in both databases, and repeats all smoke/login tests. Connection refusal is checked as the expected database permission failure, not accepted merely because any network/authentication error occurred.

Only a completed live run, including shutdown, prints `LIVE VERIFICATION PASSED`. Other errors terminate the script. No installed Windows PostgreSQL service is started, stopped or modified.

### Requirements-to-test traceability

These are **database-support tests**, not claims of end-to-end SRS acceptance. All live rows below were NOT RUN at package authoring time.

| Test ID | Requirement / concern | Assertions supplied | Not established by this test |
|---|---|---|---|
| TGT-01, APP-01 | AS-04; §5.3; §9.1 | Separate schemas/databases; exact 8/10 entities; PK/FK counts and validated constraints; correct database/schema/table/sequence owners; nonprivileged groups | Network/service separation in deployment |
| TGT-02 | Optional target fixture, not an SRS-mandated business schema | Seed counts including derived item/payment/movement counts, 10 customers without orders, 5 never-ordered products, order totals, stock reconciliation, open-payment uniqueness | NL2SQL accuracy or business lifecycle correctness |
| TGT-03, LOGIN-01/02/04 | FR-063,069,070,105–107; BR-006,008 | Effective SELECT-only rights on every fixture table; CRUD writer; denied DDL/TRUNCATE/sequence advancement; real login authentication/membership; reader denied application DB CONNECT | Backend role checks or arbitrary external-cluster credential validation |
| TGT-04, APP-10 | §5.3, §7.4 least privilege | Future target table/sequence/function defaults; application future objects require reviewed explicit grants; no target role application-schema USAGE | All future migrations remain safe |
| TGT-05 | Fixture integrity | Positive quantities, FK rejection, one open payment constraint | Application order/inventory services |
| APP-02 | FR-001,007,008; NFR-002; §9.1 | Unique case-insensitive identifier, hash prefix guard, Pending Connection default, automatic Owner membership | Real password hashing, account/session authentication, validation before activation |
| APP-03 | FR-038–041; BR-001 | Owner removal/demotion/transfer and member promotion rejected; owner-role DELETE trigger; Regular User removal supported | Authorization of removal endpoints or next-request revocation |
| APP-04 | FR-024–026; §9.1 | Digest length, unique digest, one active invitation, replacement leaves one active hash | Randomness, URL generation, secret handling and old-key API refusal |
| APP-05 | FR-029–037 | One pending request, workspace Owner decider FK, required decision time, final decision immutable, reapplication supported; rejection no membership; approval/membership transaction example | Pending-workspace/Owner/member request refusal, backend authorization or concurrent decision races |
| APP-06 | FR-013,105,109,111 | Valid port, paired read-only credential fields, fallback default false, explicit opt-in, credential-add/remove reset, configuration version change and stable health-check version | Encryption, credential tests, no failure-triggered fallback in backend |
| APP-07 | FR-073,083–085; §9.2 | Request UUID uniqueness, requester/workspace membership FK, all 11 statuses, invalid status rejection, encrypted result and truncation metadata support | Exactly-once external execution, runtime status transitions, result caps, history RBAC |
| APP-08 | FR-094,097,099,102; §9.1 | Immutable stored statement, expired confirmation rejection, final single-use decisions, cancellation, stale configuration rejection, cross-workspace binding, bulk timestamp requirement, sample cleanup | Human approval, preview count accuracy, typed table-name check, exact decrypted SQL, affected-count rollback or automatic expiry scheduling |
| APP-09 | FR-104; NFR-010; §9.1 | Backend INSERT-only audit, operator read, forbidden mutation/account access, nullable pre-authentication actor/workspace support | Required audit events actually emitted, safe application logs |
| LOGIN-03 | FR-067,110; AC-013/036 database layer | Writer credential cannot INSERT within explicit READ ONLY transaction | End-to-end fallback selection or full acceptance criteria |
| RERUN-01/02 | Deployment/bootstrap safety, not a new SRS feature | Expected seed guard failure; all managed table data/sequence values preserved; remaining scripts rerun; assertions repeated | Arbitrary legacy schema migration, custom-grant preservation, concurrent deployment safety |

### Cleanup, failures and diagnostics

Default behavior is to stop the private cluster in finally and retain artifacts for diagnosis. The console prints the exact directory. `verification.log` contains command output; `postgres.log` contains server diagnostics. No real user/target data should ever be loaded. Even a failed run can advance sequences; never copy its cluster into a development or production installation.

`-RemoveArtifacts` is explicit authorization to remove only the fresh GUID directory created by that invocation, after its marker matches and pg_ctl confirms shutdown. It cannot select an existing data directory. Removal includes logs, so omit the flag while diagnosing failures. Environment values are restored on normal completion/failure. A killed shell or machine crash may leave the private process and directory; do not delete a running cluster.

Manual cleanup of a retained run, after reviewing its printed path:

```powershell
$pgBin = 'C:\Program Files\PostgreSQL\16\bin'
$run = Read-Host 'Paste the exact ayda-pg-verification-* artifacts directory printed by the runner'
$leaf = Split-Path -Leaf $run
if ($leaf -notmatch '^ayda-pg-verification-([a-f0-9]{32})$') { throw 'Not a verifier directory' }
$runId = $Matches[1]
$marker = Join-Path $run 'verification-owner.txt'
if (-not (Test-Path -LiteralPath $marker)) { throw 'Verifier ownership marker missing' }
if ([IO.File]::ReadAllText($marker) -cne $runId) { throw 'Verifier ownership marker mismatch' }
$data = Join-Path $run 'data'
& "$pgBin\pg_ctl.exe" -D $data status
$status = $LASTEXITCODE
if ($status -eq 0) {
    & "$pgBin\pg_ctl.exe" -D $data -m fast -w stop
    if ($LASTEXITCODE -ne 0) { throw 'Stop failed; do not delete the directory' }
} elseif ($status -ne 3) { throw 'Could not establish stopped status; inspect manually' }
Remove-Item -LiteralPath $run -Recurse -Force -Confirm
```

This cleanup deletes only that disposable cluster, not database objects in an existing PostgreSQL server. No DROP DATABASE/role cleanup against a shared server is necessary or supplied. Missing/invalid markers and ambiguous shutdown require manual investigation, not forced deletion.

### Evidence, current results and known limitations

All nine bootstrap scripts and the original smoke tests were inspected. Static review verified their intended database selection, FK creation order, object-creator/default-grant relationship and transaction boundaries. This package changes tests and documentation only, not backend implementation or bootstrap SQL.

At authoring time PostgreSQL tools were unavailable on PATH and no PostgreSQL installation was found in the common Program Files location. PowerShell syntax was parsed using the installed System.Management.Automation parser without errors. Attempting to run `verify_database.ps1 -StaticOnly` was blocked by this machine's execution policy; the complete static-mode runner was therefore **not executed**. No policy change or bypass was used.

**PostgreSQL bootstrap, SQL parsing, SQL assertions, authenticated login probes, rerun checks and cleanup lifecycle have NOT been executed.** The package must be run on a permitted Windows host with PostgreSQL before any of those tests can be reported as passed.

Remaining limitations:

- No multi-session race/deadlock tests for competing decisions, configuration updates or write execution. Single-session token reuse and stale-version tests are not a concurrency proof.
- No authentication/RBAC API, validator, LangGraph or MCP tests; no backend components were implemented. In particular there is no database RLS, and the trusted backend service role can access multiple workspaces.
- Synthetic password hashes and one-byte ciphertext stand-ins test SQL structure only, not adaptive hash correctness, encryption authentication, external key storage or secret rotation.
- An elapsed expiry does not itself erase preview samples; the tests explicitly apply the expiry decision, just as a future worker must.
- No guarantee of exactly-once target execution or atomicity across two databases. UUID uniqueness and token consumption are only persistence support.
- No confirmation semantics, function allow-list, SSRF/TLS enforcement, resource/load limits, backup/restore, retention or deployment security certification. Unresolved SRS decisions remain unresolved.
- No arbitrary schema-drift/upgrade testing. The rerun tests exercise the expected freshly bootstrapped schema plus synthetic data. Original fixture inventory/order lifecycle conventions are not a substitute for an e-commerce service.
- The package has not been exercised on Windows/PostgreSQL combinations; parser success is not runtime compatibility evidence.

**Verdict: verification package prepared; live verification pending.** Do not describe the database foundation as execution-verified or production-ready until the private-cluster run and the later application/security suites pass.
