# Ask Your Database Agent — Frontend

React 19 + TypeScript (strict) + Vite 8 + Tailwind CSS v4. Design concept: **the Proof Sheet** — every
question is a numbered sheet showing how plain English becomes checked SQL and then a table.

## Local V1 demo

Start the SQLite demo backend first (see the [root setup instructions](../README.md#local-development-with-sqlite-powershell)).
`npm run dev` defaults to `api` and proxies `/api/v1` to `127.0.0.1:8000`. Keep both servers on loopback.
The persona selector is **not authentication**. It uses the server's predefined users; switching remounts
all workspace state and query caches. Only the selected demo identifier is kept in tab session storage.
The production API build does not offer sign-in or persona selection. There is no fallback to mocks.

Ask a standalone question or use one of the four suggestions. Configure Azure OpenAI **only in the
backend shell**, never through `VITE_*`. The question and limited schema metadata go to Azure.
The synchronous API reports the final outcome, not a stream of stages. The Proof Sheet shows
validation separately from execution; failed generation does not imply a database query ran.
Missing Azure settings produce an error, not a fallback to preset SQL.
History is **plaintext**; only use sample data. History filters apply to loaded pages (100 records each).
Owner: Workspace > Access requests to approve/reject. Applicant: request access or refresh status.
Regular users see only their own queries. The Connection screen is status-only for every role.

## Commands (run in `frontend/`; on Windows PowerShell use `npm.cmd` / `npx.cmd`)

```
npm install
npm run dev        # http://127.0.0.1:5173
npm run lint
npm run build      # tsc -b && vite build
npm test           # vitest run (jsdom + Testing Library)
```

## Architecture

```
src/
  types/domain.ts          Domain model (SRS 9.1/9.2): query statuses, typed cell values, previews
  services/contracts/      Service interfaces + typed ServiceError — the only API the UI knows
  App.tsx                  Selects API demo or explicit mock preview
  services/api/            Development identity, HTTP client and FastAPI service adapter
  services/mock/           Fixtures, scenarios, in-memory state and latency — never imported by UI
  services/AppProvider.tsx Persona/workspace context + TanStack Query client
  hooks/                   Query/mutation hooks; every workspace key starts with ["ws", workspaceId]
  components/              layout · ui · query · results · history · database
  pages/                   Thin route components
```

- TanStack Query for service state; mutations never retry. Switching persona clears the whole cache;
  switching workspace removes every `["ws", …]` query.
- In mock mode only, credential test/save calls go directly to the service (not through cached mutations); passwords are
  cleared from the form after saving and never written to storage, URLs or logs.
- The UI never infers permissions, bulk status or safety from SQL text; it renders what the service reports.

## Optional mock preview (not V1)

For the previous offline design prototype, set `$env:VITE_AYDA_SERVICE_MODE = 'mock'` before
`npm run dev`. Remove that variable and restart Vite to return to V1. Everything below is simulated;
no API, credential storage or real writes are involved. Do not enter real passwords.

Use the **Demo persona** switcher (side rail / navigation drawer). It is not authentication.

| Persona | Who | Access |
|---|---|---|
| Owner | Amara Osei | Northwind Trading (connected), Acme Field Ops (no connection — first-use states) |
| Regular | Jonas Weber | Read-only member of Northwind Trading |
| Applicant | Lena Fischer | Opens `/join/NWD-7K4P-9Q2X-DEMO`; request appears in the Owner's access requests |

Recognised questions (anything else returns **Not Generated**):

| Question | Scenario |
|---|---|
| What was our monthly revenue this year? | Read · 12 rows |
| Show me the top 10 customers by revenue. | Read |
| Which products have low inventory? | Read |
| How many orders were cancelled last month? | Read · 1 row |
| Show me the highest-selling product categories. | Read |
| List recent orders with all shipping details. | Wide 12-column result with NULLs |
| Show product descriptions for our specialty items. | Long text, empty string, NULL |
| Show the system telemetry counters. | Large numeric values (precision preserved) |
| List all orders placed in the last year. | 200 rows (client paging, search, sort) |
| Show orders shipped to Antarctica. | Empty result |
| Run a custom administrative script on the database. | Blocked by validation |
| Calculate revenue using the archive replica. | Execution failure (with correlation ID) |
| Build a complete cross-product sales report. | Timed out |
| Delete the customer with ID RATTC who has closed their account. | Owner DELETE → preview → type DELETE; Regular → Denied |
| Add a new supplier called Cascade Roasters in Portland, USA. | INSERT |
| Increase the reorder level of Ipoh Coffee to 30. | UPDATE |
| Delete every row in the audit staging table. | Bulk DELETE (extra step + typed table name) |
| Update the freight surcharge using the short-lived preview. | Confirmation expires after 12 s |
| Delete the draft invoices created yesterday. | Count mismatch → rolled back |
| Archive last quarter's telemetry into the warehouse table. | Outcome Unknown (no retry offered) |

Connection test inputs (deterministic): host `*.invalid`/`unknown` → not resolved; `unreachable` or
`10.0.0.99` → unreachable; `slow` → timed out; `tls` → TLS failure; `localhost`/`127.0.0.1`/`169.254.169.254`
→ destination not allowed; user `postgres` → superuser refused; password `wrong` → authentication failed;
database `missing` → not found; user `limited` (or containing `writer` for the read-only credential) →
insufficient privileges. Anything else passes.
