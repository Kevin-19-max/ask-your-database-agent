# Ask Your Database Agent: Software Requirements Specification

Version 1.1 (Draft for review) · Dec 28, 2026 · @Kevin

This SRS defines what Ask Your Database Agent version 1 shall do: natural-language access to a user’s own PostgreSQL database, with owner and read-only roles enforced by the backend. It is a draft until the open decisions in section 13 are settled.

How to read it:

- **“Shall”** marks a mandatory requirement.
- **Src C** (confirmed) means the requirement comes from the project brief or a later stakeholder decision.
- **Src D** (derived) means it was added to make a confirmed requirement secure or testable. Stakeholders need to approve D items.
- **Identifiers:** FR (functional), NFR (non-functional), BR (business rule), UC (use case), AC (acceptance criterion), AS (assumption), REC (recommendation), OD (open decision).
- **Numeric limits** marked “proposed” are starting targets that must be validated by testing.

## 1. Introduction

### 1.1 Purpose

This document specifies the requirements for Ask Your Database Agent. It is the baseline for design, development, review and testing.

### 1.2 Scope

The product lets non-technical users query a PostgreSQL database in plain English. An AI agent discovers the schema and generates SQL. The backend validates and authorizes that SQL, executes it, and returns a table.

**In scope:** workspaces, PostgreSQL connections, invitation and owner-approved access, two roles, natural-language-to-SQL for SELECT, INSERT, UPDATE and DELETE (by role), tabular results and query history.

**Out of scope for version 1:**

- Conversational memory and follow-up questions that depend on earlier context
- Natural-language explanations or summaries of results
- Databases other than PostgreSQL
- DDL such as CREATE, ALTER and DROP
- Analytics dashboards and automatic charts

### 1.3 Intended Audience

| Reader | Main sections |
| --- | --- |
| Developers and architects | 3, 4, 5, 9, 13 |
| QA and test engineers | 4, 6, 8, 10, 11 |
| Mentors and reviewers | 1, 2, 3, 7, 13 |
| Project stakeholders | 1, 2, 7, 12, 13 |

### 1.4 Definitions and Acronyms

| Term | Meaning |
| --- | --- |
| Workspace | Isolated container for one database connection, its members and their history |
| Workspace Owner | User who created the workspace; has administrative and CRUD permissions |
| Regular User | Approved member with read-only permissions |
| Target database | The owner’s PostgreSQL database that questions run against |
| Application database | The system’s own store for accounts, workspaces and history |
| Invitation key | Secret token, also embeddable in a URL, that permits requesting access |
| Agent | LangGraph workflow that turns a question into candidate SQL |
| LLM | Large language model used by the agent |
| MCP | Model Context Protocol, a standard interface between AI agents and tools |
| Validation | Deterministic checks applied to SQL before execution |
| NL2SQL | Natural language to SQL |
| CRUD | Create, read, update, delete (INSERT, SELECT, UPDATE, DELETE) |
| DDL | Data definition language |
| CTE | Common table expression (a WITH clause) |
| RBAC | Role-based access control |
| TLS | Transport Layer Security |

### 1.5 References

Versions are to be pinned during design.

- ISO/IEC/IEEE 29148:2018, Requirements engineering
- PostgreSQL documentation: privileges, transaction modes, client authentication, SSL
- Model Context Protocol specification
- LangGraph, FastAPI, React and Docker documentation
- OWASP Application Security Verification Standard, OWASP API Security Top 10, OWASP Top 10 for LLM Applications
- Project brief: “Ask Your Database Agent”

## 2. Overall Description

### 2.1 Product Perspective

The product is a new, self-contained web application. It sits between users and their existing PostgreSQL databases. It does not host, migrate or redesign those databases. It depends on an external or self-hosted LLM (OD-02).

### 2.2 Product Functions

1. Authenticate users and isolate workspaces.
2. Connect a workspace to a PostgreSQL database.
3. Invite users and approve or reject their access requests.
4. Translate one question into one SQL statement.
5. Validate and authorize the statement, then execute it (writes only after Owner confirmation).
6. Show results as a table.
7. Record and display query history according to role.

### 2.3 User Classes and Characteristics

Roles apply per workspace. One account may own one workspace and be a Regular User in another (AS-02).

| User class | Skills | Capabilities |
| --- | --- | --- |
| Workspace Owner | Knows the database connection details; may not write SQL | Manage workspace, connection, invitations and members; SELECT; INSERT, UPDATE and DELETE after confirmation; view all workspace history |
| Regular User | Non-technical | Request access; SELECT only; view own history |
| Applicant (authenticated, not yet approved) | Any | Submit a request and see its status; no access to workspace data |

### 2.4 Operating Environment

- Client: current versions of major desktop browsers (exact list: OD-14)
- Frontend: React
- Backend: FastAPI on Python, with LangGraph and MCP
- Data: PostgreSQL for target databases; PostgreSQL assumed for the application database (AS-04)
- Deployment: Docker containers; hosting platform not yet chosen (OD-13)
- Network: the backend must be able to reach each target database

### 2.5 Design and Implementation Constraints

- The stack shall be React, FastAPI, LangGraph, MCP, PostgreSQL and Docker.
- Authorization shall be enforced by deterministic backend code, never by prompts or the frontend alone.
- Each question shall be processed independently.
- Only PostgreSQL target databases are supported.

### 2.6 Assumptions and Dependencies

| ID | Assumption or dependency |
| --- | --- |
| AS-01 | Owners are authorized to connect the database and to share its data with invited members. |
| AS-02 | A user has one account and can hold different roles in different workspaces. |
| AS-03 | Version 1 has one owner and one database connection per workspace. |
| AS-04 | The application database is PostgreSQL, separate from every target database. |
| AS-05 | Questions are written in English. |
| AS-06 | The target database is reachable over the network from the backend. A database on the owner’s private machine or network needs network setup by the owner. |
| AS-07 | An LLM service is available. Its availability, latency and cost affect the system. |
| AS-08 | A Regular User may read all data that the credential used for their queries can read. Table-level or column-level restrictions per member are not part of the brief (OD-05). |

## 3. System Architecture

The FastAPI backend is the single trust boundary: every request and every SQL statement passes through it, and the LLM never holds credentials or executes SQL on its own authority.

### 3.1 High-Level Architecture

```mermaid
flowchart LR
  U["User browser"] -->|"HTTPS"| FE["React frontend"]
  FE -->|"HTTPS API"| API["FastAPI backend<br/>authentication and authorization"]
  API --> AG["LangGraph agent"]
  AG <-->|"prompts and candidate SQL"| LLM["LLM service"]
  AG -->|"tool calls"| MCP["MCP server<br/>schema tools"]
  API --> VAL["SQL validator and policy engine"]
  VAL --> EXE["Execution service"]
  MCP -->|"read-only metadata"| TDB[("Target PostgreSQL")]
  EXE -->|"validated SQL"| TDB
  API --> APPDB[("Application database")]
  API --> SEC["Secret and key store"]
```

### 3.2 Component Descriptions

| Component | Responsibilities | Shall not |
| --- | --- | --- |
| React frontend | Screens, input validation, status, tables | Be relied on for authorization; receive stored database passwords |
| FastAPI backend | Authentication, RBAC, workspaces, access requests, orchestration, history, errors | Trust role, user or workspace claims supplied by the client without server-side checks |
| LangGraph agent | Order the steps: interpret, discover schema, select context, generate SQL, hand over for validation | Decide permissions; execute unvalidated SQL; keep memory between questions |
| MCP server and tools | Expose schema discovery: list tables, describe columns and types, list relationships | Accept workspace or user identity chosen by the LLM; expose credentials |
| LLM service | Interpret the question and propose SQL | Receive credentials or query result rows |
| SQL validator and policy engine | Parse SQL, classify the operation, apply role and safety rules | Depend on LLM judgement |
| Execution service | Open controlled connections, set transaction mode and limits, execute, clean up | Run SQL that has not passed validation |
| Application database | Accounts, workspaces, memberships, requests, history | Store plaintext passwords |
| Docker | Package and run the services consistently | Embed secrets in images |

How services are split into containers, whether the MCP server runs in-process or separately, and the MCP transport are not yet decided (OD-12).

### 3.3 Technology Stack

| Layer | Technology | Status |
| --- | --- | --- |
| Frontend | React | Mandated |
| Backend | FastAPI (Python) | Mandated |
| Agent orchestration | LangGraph | Mandated |
| Tool integration | Model Context Protocol | Mandated |
| Database | PostgreSQL | Mandated |
| Containers | Docker | Mandated |
| LLM provider and model | Not specified | OD-02 |
| SQL parser library | Not specified | REC-03 |

### 3.4 System Data Flow

| Step | From → To | Data |
| --- | --- | --- |
| 1 | React → FastAPI | Session token, workspace ID, question |
| 2 | FastAPI → LangGraph | Question, server-derived user, workspace and role |
| 3 | LangGraph → MCP → PostgreSQL | Schema metadata requests (no row data) |
| 4 | LangGraph → LLM | Question and relevant schema metadata |
| 5 | LLM → LangGraph → backend | Candidate SQL |
| 6 | Backend validator → execution service | Approved statement and execution mode; writes wait for preview and Owner confirmation |
| 7 | Execution service → PostgreSQL | The statement, inside a limited transaction |
| 8 | FastAPI → application database | History record and capped result |
| 9 | FastAPI → React | Status, columns and rows |

### 3.5 Workflows

#### Workspace creation and database connection

```mermaid
sequenceDiagram
  actor O as Owner
  participant FE as React
  participant BE as FastAPI
  participant DB as Target PostgreSQL
  O->>FE: Enter workspace name
  FE->>BE: Create workspace
  BE-->>FE: Workspace Pending Connection, user is Owner
  O->>FE: Enter host, port, database, username, password
  FE->>BE: Test and save connection
  BE->>BE: Validate fields and destination host
  BE->>DB: Connect with timeout and check role
  alt success
    DB-->>BE: Connected
    BE->>BE: Encrypt and store password
    BE-->>FE: Connected, workspace Active
  else failure
    DB-->>BE: Error or timeout
    BE-->>FE: Safe error category, workspace stays Pending
  end
```

#### Connection lifecycle

```mermaid
stateDiagram-v2
  [*] --> NotConfigured
  NotConfigured --> Testing: owner submits details
  Testing --> Connected: success
  Testing --> Failed: invalid or unreachable
  Failed --> Testing: retry
  Connected --> Unavailable: later failure
  Unavailable --> Connected: successful check or query
  Connected --> Testing: owner changes details
```

Pooled or per-request connections are opened on demand. They are returned or closed after each operation and closed when the workspace’s connection details change or the service shuts down.

#### Access request and approval

```mermaid
sequenceDiagram
  actor U as Applicant
  actor O as Owner
  participant BE as FastAPI
  O->>BE: Generate invitation key
  BE-->>O: Invitation URL and key
  O-->>U: Share outside the application
  U->>BE: Submit URL or key
  BE->>BE: Validate key and check duplicates
  BE-->>U: Request Pending
  BE-->>O: Request appears in pending list
  alt approve
    O->>BE: Approve
    BE->>BE: Create Active membership, Regular User
    BE-->>U: Access granted
  else reject
    O->>BE: Reject
    BE-->>U: Request Rejected, no access
  end
```

#### Natural-language-to-SQL execution

```mermaid
sequenceDiagram
  actor U as Member
  participant BE as FastAPI
  participant AG as LangGraph
  participant M as MCP tools
  participant L as LLM
  participant DB as Target PostgreSQL
  U->>BE: Question
  BE->>BE: Authenticate, check membership, create history record
  BE->>AG: Question with server-side context
  AG->>M: Discover schema and relationships
  M->>DB: Metadata queries
  AG->>L: Question and relevant schema
  L-->>AG: One candidate statement
  AG-->>BE: Candidate SQL
  BE->>BE: Parse, validate, check role and credential
  alt denied or blocked
    BE-->>U: Not executed
  else permitted read
    BE->>DB: Execute read-only with limits
    DB-->>BE: Rows
    BE-->>U: Status and table
  else Owner write
    BE->>DB: Read-only preview queries
    DB-->>BE: Affected count and sample rows
    BE-->>U: SQL and preview, Awaiting Confirmation
    U->>BE: Confirm, plus table name if bulk
    BE->>BE: Revalidate session, ownership and statement
    BE->>DB: Execute in transaction
    alt count matches preview
      BE->>DB: Commit
      BE-->>U: Rows affected
    else count differs
      BE->>DB: Roll back
      BE-->>U: Failed, submit again
    end
  end
  BE->>BE: Update history record
```

#### Owner versus Regular User authorization

```mermaid
flowchart TD
  S["Candidate SQL"] --> P{"Parses as exactly one statement?"}
  P -->|No| X["Blocked, not executed"]
  P -->|Yes| T{"SELECT, INSERT, UPDATE or DELETE<br/>with only permitted constructs?"}
  T -->|No| X
  T -->|Yes| M{"Active membership now?"}
  M -->|No| D["Denied, not executed"]
  M -->|Yes| R{"Role"}
  R -->|Owner| O{"Write?"}
  O -->|No| OR["Owner credential, read-only transaction"]
  O -->|Yes| PV["Preview and Owner confirmation<br/>extra step if bulk"]
  PV -->|Confirmed and revalidated| W["Owner credential, read-write transaction"]
  PV -->|Cancelled or expired| NX["Not executed"]
  R -->|Regular User| Q{"Pure SELECT?"}
  Q -->|No| D
  Q -->|Yes| C{"Read-only credential configured?"}
  C -->|Yes| RC["Read-only credential, read-only transaction<br/>no fallback on failure"]
  C -->|No| F{"Owner opted in to fallback?"}
  F -->|Yes| FB["Owner credential, read-only transaction"]
  F -->|No| D
```

#### Query history

```mermaid
flowchart TD
  A["Question accepted"] --> B["Create record: In Progress"]
  B --> C["Process and execute"]
  C --> E["Update status, SQL, capped result"]
  H["History request"] --> I{"Active member?"}
  I -->|No| J["Access denied"]
  I -->|Yes| K{"Role"}
  K -->|Owner| L["All records in this workspace"]
  K -->|Regular User| N["Only records where user is the requester"]
```

## 4. Functional Requirements

### 4.1 Authentication and Authorization

| ID | Requirement | Src |
| --- | --- | --- |
| FR-001 | The system shall let a person create an account and sign in before using any workspace function. | D |
| FR-002 | The system shall authenticate every API request except registration, sign-in and health checks. | C |
| FR-003 | The system shall let a user sign out, after which the session can no longer be used. | D |
| FR-004 | Sessions shall expire after a configurable period (proposed: 8 hours, 30 minutes idle). | D |
| FR-005 | For every workspace-scoped request, the backend shall read membership and role from the application database. It shall not accept a role from the client or the LLM. | C |
| FR-006 | Requests for a workspace or record the user may not access shall be refused without revealing whether it exists. | D |

### 4.2 Workspace Management

| ID | Requirement | Src |
| --- | --- | --- |
| FR-007 | An authenticated user shall be able to create a workspace with a name and becomes its Owner. | C |
| FR-008 | A new workspace shall be in Pending Connection state until a database connection is validated, then Active. | C |
| FR-009 | In Pending Connection state, the system shall not accept questions, invitations or access requests. | D |
| FR-010 | A user shall see a list of the workspaces where they are Owner or active member, with their role. | D |
| FR-011 | Only the Owner shall be able to change workspace settings: name, database connection and invitation key. | C |

### 4.3 Database Connection Management

| ID | Requirement | Src |
| --- | --- | --- |
| FR-012 | The Owner shall provide host, port, database name, username and password. | C |
| FR-013 | The system shall check that all fields are present, the port is 1 to 65535, and values cannot inject extra connection options. | D |
| FR-014 | Before saving, the system shall open a test connection and run a harmless check query within a connect timeout (proposed: 10 s). | C |
| FR-015 | The system shall report distinct safe categories: host not resolved, unreachable or timed out, authentication failed, database not found, TLS failure, insufficient privilege, other. | C |
| FR-016 | Failed validation shall not save the new details or replace a working configuration. | D |
| FR-017 | The system shall refuse destinations blocked by deployment network policy, including its own internal services and cloud metadata addresses, after DNS resolution and at each connection. | D |
| FR-018 | The system shall refuse a database role that is a PostgreSQL superuser. | D |
| FR-019 | The stored password shall be encrypted and shall never be returned by any API, shown in the UI, logged or sent to the LLM. | C |
| FR-020 | Only the Owner shall be able to view non-secret connection details or replace them. Members see only the connection status. | C |
| FR-021 | The system shall show connection status (Not Configured, Testing, Connected, Failed, Unavailable) and the time of the last check. | C |
| FR-022 | The Owner shall be able to retest the connection. | D |
| FR-023 | The system shall close or release connections after use, on error, on timeout, on configuration change and on shutdown. | C |

### 4.4 Access Requests and Approvals

| ID | Requirement | Src |
| --- | --- | --- |
| FR-024 | The Owner shall be able to generate an invitation key and matching URL for an Active workspace. | C |
| FR-025 | Keys shall have at least 128 bits of randomness, be stored hashed and be displayed when generated. | D |
| FR-026 | Generating a new key shall invalidate the previous one. Existing members and pending requests are unaffected. | D |
| FR-027 | An authenticated user shall be able to request access by opening the URL or entering the key. | C |
| FR-028 | Possessing a URL or key shall not grant any access to workspace data. | C |
| FR-029 | A valid request shall be recorded as Pending and listed for the Owner with requester identity and time. | C |
| FR-030 | The system shall refuse a request from the Owner or an active member, and shall keep at most one Pending request per user and workspace. | D |
| FR-031 | An invalid or replaced key shall produce one generic message that reveals no workspace information. | D |
| FR-032 | Only the Owner shall be able to approve or reject a Pending request. | C |
| FR-033 | Approval shall create an Active membership with the Regular User role. | C |
| FR-034 | Rejection shall create no membership and grant no access. | C |
| FR-035 | A decided request shall not change state again. If two decisions arrive, only the first applies. | D |
| FR-036 | The applicant shall be able to see whether their request is Pending, Approved or Rejected. | D |
| FR-037 | After rejection or removal, a user may submit a new request with a valid key, subject to rate limits (OD-08). | D |

**Request states:** Pending → Approved or Rejected. **Membership states:** Active → Removed. No membership exists before approval.

| Situation | Access to data and history | System response |
| --- | --- | --- |
| No request | None | Offer to request access only with a valid key |
| Pending | None | “Awaiting owner approval” |
| Approved, Active | Regular User rights | Workspace appears on the dashboard |
| Rejected | None | “Request was not approved” |
| Removed | None | Access denied |

### 4.5 User and Role Management

| ID | Requirement | Src |
| --- | --- | --- |
| FR-038 | The Owner shall be able to view active members, their roles and join dates. | C |
| FR-039 | The Owner shall be able to remove a Regular User after confirming the action. | D |
| FR-040 | Removal shall take effect on the member’s next request, and before execution of any statement not yet started. | D |
| FR-041 | Version 1 shall offer only the Owner and Regular User roles. The Owner cannot be removed or demoted, and no member can be promoted. | D |

### 4.6 Natural Language to SQL

| ID | Requirement | Src |
| --- | --- | --- |
| FR-042 | An active member shall be able to submit one English question (proposed maximum: 2,000 characters) to an Active workspace. | C |
| FR-043 | The system shall reject empty or over-length questions before invoking the agent. | D |
| FR-044 | Each question shall be processed with no context from earlier questions, answers or history. | C |
| FR-045 | The agent shall interpret the intent of the question as a read, insert, update or delete request. | C |
| FR-046 | The agent shall discover tables, views, columns, data types, primary keys and foreign keys through MCP tools, limited to what the database role can access. | C |
| FR-047 | The agent shall select the schema elements relevant to the question and supply only those, or a bounded set, to the LLM. | C |
| FR-048 | Cached schema metadata, if used, shall be per workspace and refreshed when the connection changes or a missing-object error occurs. | D |
| FR-049 | The agent shall produce at most one SQL statement for execution per question. | D |
| FR-050 | If the agent cannot map the question to the schema, or the request is ambiguous or unsupported, the system shall execute nothing and show a fixed status message asking for a complete, rephrased question. | D |
| FR-051 | Any regeneration after a syntax or schema error shall be limited (proposed: 2 attempts), shall occur only before execution, and shall pass full validation. | D |
| FR-052 | A permission denial shall not trigger regeneration. A write request shall not be silently replaced with a different read query. | D |
| FR-053 | The system shall treat question text and schema names or comments as untrusted data that cannot change permissions, tools or validation. | C |
| FR-054 | MCP tools shall receive workspace context from the backend, not from LLM arguments. No tool available to the LLM shall execute arbitrary SQL. | D |
| FR-055 | Query result rows and database credentials shall not be sent to the LLM. | D |

### 4.7 SQL Validation and Execution

| ID | Requirement | Src |
| --- | --- | --- |
| FR-056 | Every statement shall be parsed by a PostgreSQL-aware parser before execution. Text or keyword matching alone is not sufficient. | C |
| FR-057 | SQL that cannot be parsed, or contains more than one statement, shall be blocked. | C |
| FR-058 | Only SELECT, INSERT, UPDATE and DELETE shall be permitted. DDL, TRUNCATE, MERGE, COPY, CALL, DO, SET, GRANT, REVOKE, LOCK, EXPLAIN, transaction control and all other statements shall be blocked for every role. | C |
| FR-059 | SELECT INTO, locking clauses (FOR UPDATE, FOR SHARE) and data-modifying CTEs shall be blocked for every role. | D |
| FR-060 | Validation shall inspect the whole syntax tree, including subqueries and CTEs. | D |
| FR-061 | Only functions on a maintained allow-list shall be callable, for both roles. File, network, administrative, session-altering and cross-database functions shall be excluded. | D |
| FR-062 | Direct references to system catalogs and other internal schemas shall be blocked in generated statements. | D |
| FR-063 | The backend shall allow Owners SELECT, INSERT, UPDATE and DELETE, and Regular Users SELECT only. | C |
| FR-064 | Immediately before execution, the backend shall re-check session, membership, role and the exact statement text to be run. | C |
| FR-065 | No API shall accept client-supplied SQL for execution. | D |
| FR-066 | Statements shall be sent through a protocol mode that accepts only one command. | D |
| FR-067 | All Regular User queries and all Owner SELECTs shall run in a READ ONLY transaction. | D |
| FR-068 | Owner writes shall run in one transaction that commits only on full success and otherwise rolls back. | D |
| FR-069 | Regular User queries shall use only the database credential permitted by FR-107 to FR-111. | D |
| FR-070 | Database privileges shall remain in force. A statement refused by PostgreSQL shall be reported as a failure; the system shall not try another credential. | C |
| FR-071 | Every execution shall apply a statement timeout (proposed: 30 s), a lock timeout (proposed: 5 s) and an idle-in-transaction timeout. | C |
| FR-072 | The system shall limit concurrent executions per user and per workspace (proposed: 2 and 5). | D |
| FR-073 | The system shall never automatically re-execute a write. A repeated submission with the same request ID shall not execute twice. | D |
| FR-074 | If the outcome of a write cannot be determined, the status shall be Outcome Unknown and the Owner shall be told to check the data before retrying. | D |
| FR-075 | If the history record cannot be created, the statement shall not be executed. | D |

FR-056 to FR-066 and the read-only transaction are independent layers: a failure in one must not by itself allow a Regular User to write. Read-only transactions do not block every side effect, which is why FR-061 is also required.

### 4.8 Query Results

| ID | Requirement | Src |
| --- | --- | --- |
| FR-076 | SELECT results shall be shown in a table with column names and rows in the order returned. | C |
| FR-077 | No natural-language explanation or summary of results shall be generated or shown. Fixed status and error messages are permitted. | C |
| FR-078 | A query with no rows shall show the column headers and a “0 rows” status. | D |
| FR-079 | A successful write shall show a one-row table with operation type and rows affected. | D |
| FR-080 | Results shall be capped (proposed: 1,000 rows or 5 MB). Truncation shall be clearly indicated, and the server shall stop fetching at the cap. | D |
| FR-081 | NULL, empty string, dates, numbers, JSON, arrays and binary values shall be rendered distinguishably; binary content is shown as a placeholder with size. | D |
| FR-082 | Database values shall be displayed as text and never executed or interpreted as HTML. | D |

### 4.9 Query History

| ID | Requirement | Src |
| --- | --- | --- |
| FR-083 | For each accepted question the system shall store requester, workspace, question, generated SQL (if any), status, submission time and execution time. | C |
| FR-084 | For successful executions the system shall store the results, up to the cap in FR-080, with a truncation flag. | C |
| FR-085 | Failed, blocked, denied, timed-out, cancelled and expired attempts shall also be recorded. | D |
| FR-086 | A Regular User shall be able to list and open only their own records in the current workspace. | C |
| FR-087 | The Owner shall be able to list and open their own records and all members’ records in the workspace, identified by requester. | C |
| FR-088 | Access shall be checked on every list, detail and result request, including requests by record ID. | C |
| FR-089 | History shall be listed newest first with pagination. | D |
| FR-090 | Viewing history shall not re-execute SQL or provide context to the agent. | C |
| FR-091 | History records shall be read-only to users. Deletion follows the retention policy (OD-06). | D |
| FR-092 | If history cannot be retrieved, the system shall show an error and no partial data from other scopes. | D |

### 4.10 Write Confirmation

No write runs until the Owner has seen what it would do and confirmed it.

| ID | Requirement | Src |
| --- | --- | --- |
| FR-093 | No INSERT, UPDATE or DELETE shall execute without the Owner’s explicit confirmation of that specific statement. | C |
| FR-094 | After validation, the system shall store the exact statement as Awaiting Confirmation and display the SQL, operation type and target table. | C |
| FR-095 | The preview shall show how many target rows would be affected and up to 20 of them (for INSERT, the rows to be added). It shall use validated read-only queries and shall not run the write. If the count cannot be determined, the write shall be blocked. | D |
| FR-096 | The preview shall warn when foreign-key cascades or triggers may change data that the count does not include. | D |
| FR-097 | The Owner shall be able to confirm or cancel. The SQL shall not be editable, and confirmation shall send only a confirmation ID, never SQL. | D |
| FR-098 | On confirmation, the backend shall revalidate the session, ownership, permissions and the exact stored statement before execution. | C |
| FR-099 | A confirmation shall be single-use, expire (proposed: 5 minutes) and be bound to the workspace, Owner, statement and connection configuration. | D |
| FR-100 | If the affected row count differs from the previewed count, the transaction shall roll back and the Owner shall be asked to submit again. | D |
| FR-101 | UPDATE and DELETE statements without a WHERE condition shall be blocked by default. | C |
| FR-102 | A bulk UPDATE or DELETE shall proceed only after a separate, additional confirmation in which the Owner types the target table name. | C |
| FR-103 | A statement shall count as bulk if it has no WHERE condition, or if its preview matches every row of a table holding more than one row. The second test catches conditions such as WHERE true. | D |
| FR-104 | Preview, confirmation, cancellation and expiry shall be recorded in the audit log. | D |

Matching row counts do not prove that the same rows are affected, because data can change between preview and execution. The short expiry limits this risk but does not remove it.

### 4.11 Regular User Database Credential

Regular User queries use a dedicated read-only PostgreSQL credential, which is the preferred production setup.

| ID | Requirement | Src |
| --- | --- | --- |
| FR-105 | The Owner shall be able to configure a read-only username and password for the workspace’s database, protected and validated like the Owner credential (FR-013 to FR-019). | C |
| FR-106 | Before saving it, the system shall verify that the role has no INSERT, UPDATE, DELETE or TRUNCATE privilege on any table or view and cannot create objects in any schema. Otherwise it shall be refused. | D |
| FR-107 | When it is configured, all Regular User schema discovery and queries shall use it. Owner operations shall use the Owner credential. | C |
| FR-108 | If the read-only connection or authentication fails, the Regular User request shall fail. The system shall never fall back to the Owner credential. | C |
| FR-109 | Without a read-only credential, Regular User queries shall be disabled by default. The Owner may explicitly opt in to fallback use of the Owner credential. | D |
| FR-110 | Under that fallback, every Regular User query shall run in a READ ONLY transaction with full validation. The Owner shall see a warning that protection is weaker, and the opt-in shall be audited. | D |
| FR-111 | Adding or removing a read-only credential shall switch the opt-in off. | D |
| FR-112 | Both the dedicated-credential mode and the fallback mode shall be covered by release tests. | C |

## 5. External Interface Requirements

### 5.1 User Interface

| Screen or component | Required content | Access |
| --- | --- | --- |
| Sign in and registration | Credentials, validation messages | Anyone |
| Workspace list | Own and joined workspaces, role; create and join actions | Signed in |
| Workspace creation | Name | Signed in |
| Connection configuration | Host, port, database, username, masked password; test and save | Owner |
| Read-only credential | Username, masked password, test and save; fallback opt-in with warning | Owner |
| Write confirmation | SQL, operation, table, affected count, sample rows, warnings, expiry, confirm, cancel; table name entry for bulk | Owner |
| Connection status | State, last check time, error category | Owner; members see state only |
| Workspace dashboard | Workspace name, role, connection state, question input, links to history | Members |
| Invitation management | Generate URL and key, copy, replace | Owner |
| Access requests | Pending list, approve, reject | Owner |
| Member management | Member list, remove with confirmation | Owner |
| Access request entry | Key field or invitation landing page, request status | Signed in |
| Question and execution status | Input, submit, progress stage, final status | Members |
| Result table | Columns, rows, row count, truncation notice | Members |
| Query history | List and detail: question, SQL, status, time, results; Owner also sees requester | Members, scoped by role |

General UI rules:

- Controls a role cannot use shall be hidden or disabled. This is for usability only; the backend enforces access.
- The submit control shall be disabled while the same question is in progress.
- Result tables shall scroll horizontally and vertically without breaking the page layout.
- Validation messages shall appear next to the field concerned.
- Each question shall be displayed as a standalone request, not as a chat thread.

### 5.2 Software Interfaces

| Interface | Requirement |
| --- | --- |
| LangGraph | Runs as a stateless, per-question workflow with no persisted conversation memory. |
| MCP | Tools have typed inputs and outputs: list tables, describe tables, get relationships. |
| LLM service | Encrypted connection, timeout, bounded retries, safe failure. Provider is OD-02. |
| Secret or key management | Supplies the encryption key outside the application database and container images (OD-11). |
| Docker | Configuration and secrets are injected at run time. |

### 5.3 Database Interfaces

- **Target PostgreSQL:** connection over the PostgreSQL protocol with TLS where the server supports it (TLS policy: OD-04). The system creates no tables or other objects in it.
- **Metadata:** read from PostgreSQL catalogs or information schema by fixed, reviewed backend queries.
- **Recommended role setup:** a non-superuser role with only the needed privileges, plus a dedicated SELECT-only role for Regular Users (preferred in production).
- **Application database:** accessed with parameterized queries or an ORM only. It uses credentials that no target-database operation can reach.
- **Supported PostgreSQL versions:** to be decided (OD-14).

### 5.4 API Interfaces

The backend shall provide a versioned HTTPS JSON API with a published OpenAPI contract. Paths and payloads are a design task.

| Capability group | Operations | Allowed caller |
| --- | --- | --- |
| Authentication | Register, sign in, sign out, current user | Anyone or signed in |
| Workspaces | Create, list, view | Signed in; view requires membership |
| Settings | Rename workspace | Owner |
| Connection | Test, save, update, view details | Owner |
| Connection status | View state | Members |
| Invitations | Generate or replace key | Owner |
| Access requests | Submit; view own status | Signed in |
| Access decisions | List pending, approve, reject | Owner |
| Members | List, remove | Owner |
| Questions | Submit question; get status and result | Members; own requests only |
| Write confirmation | View preview, confirm, cancel | Owner |
| History | List, get detail | Members, scoped by role |
| Health | Liveness and readiness without sensitive detail | Deployment tooling |

Errors shall use a consistent structure: error code, safe message, correlation ID and field errors where relevant. Stack traces, credentials and internal addresses shall never appear. Synchronous or asynchronous question processing is OD-10.

## 6. Non-Functional Requirements

All numeric values are proposed targets to be validated on the chosen infrastructure.

### 6.1 Security

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-001 | All browser-to-backend and service-to-external traffic shall use TLS 1.2 or later in deployed environments. Database TLS follows OD-04. | Configuration scan |
| NFR-002 | Account passwords shall be stored with a salted adaptive hash such as Argon2id or bcrypt. | Code and data review |
| NFR-003 | Database passwords, question text, SQL and stored results shall be encrypted at rest. Passwords require application-level authenticated encryption with keys held separately. | Storage inspection |
| NFR-004 | Every data-access path shall filter by workspace, so that no request can reach another workspace’s data, connection or cache. | Cross-workspace tests |
| NFR-005 | All application database queries shall be parameterized, and dynamic identifiers in metadata queries shall be safely quoted. | Review, injection tests |
| NFR-006 | An adversarial test suite covering prompt injection, stacked statements, data-modifying CTEs, side-effect functions and direct API calls shall produce zero successful Regular User writes. | Run on every release |
| NFR-007 | Sign-in, key submission and question submission shall be rate limited (proposed: 5 failed sign-ins per 15 min; 10 key attempts per hour; 20 questions per minute per user). | Load test |
| NFR-008 | Logs shall not contain passwords, tokens, keys or result rows. | Log scan |
| NFR-009 | Session tokens shall be protected against script access, cross-site request forgery and reuse after sign-out. | Security test |
| NFR-010 | Security events (sign-in failure, access decision, removal, connection change, denied or blocked SQL, write execution) shall be recorded with actor, workspace and time. | Audit log review |

### 6.2 Performance

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-011 | Non-query API requests shall complete within 500 ms at the 95th percentile under the NFR-015 load. | Load test |
| NFR-012 | A connection test shall return success or failure within 12 s. | Fault injection |
| NFR-013 | Question-to-result time, excluding database execution, should be at most 15 s at the 95th percentile. Depends on the LLM and schema size. | Benchmark set |
| NFR-014 | Validation and authorization shall add no more than 200 ms at the 95th percentile. | Instrumentation |
| NFR-015 | The system shall support 50 concurrent signed-in users and 10 concurrent questions without failures caused by the application. | Load test |
| NFR-016 | Connection pools shall have bounded size and idle expiry; results shall be fetched within the FR-080 cap. | Resource monitoring |

NFR-013 is a target, not a guarantee. Database execution time depends on the owner’s database and is bounded only by FR-071.

### 6.3 Reliability

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-017 | A failing target database or LLM shall not stop other workspaces or non-query features. | Fault injection |
| NFR-018 | Every failure shall end in a defined status and a safe message. No request shall stay In Progress beyond a maximum age (proposed: 2 minutes). | Fault injection |
| NFR-019 | After a restart, unfinished records shall be marked Failed or, for possibly executed writes, Outcome Unknown. | Restart test |
| NFR-020 | No connection or open transaction shall be left behind after errors, timeouts or cancellation. | Inspect pg\_stat\_activity |
| NFR-021 | The application database shall be backed up with tested restoration. Recovery objectives are OD-13. | Restore drill |

### 6.4 Scalability

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-022 | The design shall support many workspaces, users and target connections; proposed initial test size is 100 workspaces and 500 users. | Load test |
| NFR-023 | The backend should be horizontally scalable, with no essential state held only in one process. | Run two instances |
| NFR-024 | Concurrency limits and pool sizes shall be configurable. | Configuration test |

### 6.5 Maintainability

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-025 | API, authorization, agent, MCP tools, validation, execution and persistence shall be separate modules. | Design review |
| NFR-026 | Logs shall be structured and carry a correlation ID across components. | Log review |
| NFR-027 | Validator and authorization modules shall be testable without an LLM and have at least 90% branch coverage. | CI report |
| NFR-028 | API contracts and MCP tool schemas shall be versioned and documented. | Contract tests |
| NFR-029 | The system shall start from documented Docker configuration on a clean machine. | Fresh install |

### 6.6 Usability

| ID | Requirement | Verification |
| --- | --- | --- |
| NFR-030 | A first-time Regular User with access should submit a question and read the result without SQL knowledge or training; target 4 of 5 test users. | Usability test |
| NFR-031 | Error messages shall state what happened and what the user can do next, in plain English. | Review |
| NFR-032 | The UI shall show a processing indicator within 1 s of submission. | UI test |
| NFR-033 | Core screens should meet WCAG 2.1 AA for keyboard use, labels and contrast. (Recommended target) | Accessibility check |

## 7. Business Rules and Permission Matrix

### 7.1 Business Rules

| ID | Rule | Enforced by |
| --- | --- | --- |
| BR-001 | The creator of a workspace is its only Owner. | FR-007, FR-041 |
| BR-002 | A workspace is usable only after its connection is validated. | FR-008, FR-009 |
| BR-003 | An invitation key permits a request, never access. | FR-028 |
| BR-004 | Only Owner approval creates membership. | FR-032, FR-033 |
| BR-005 | Every approved applicant is a Regular User. | FR-033 |
| BR-006 | Regular Users are read-only, whatever the input, SQL, API call or UI state. | FR-056 to FR-069 |
| BR-007 | No role may run DDL or other non-CRUD statements through the application. | FR-058 |
| BR-008 | The application cannot grant more than the database credential already allows. | FR-070 |
| BR-009 | One question yields at most one executed statement. | FR-049, FR-057 |
| BR-010 | Questions are independent of each other. | FR-044, FR-090 |
| BR-011 | Results are tables, without generated explanations. | FR-077 |
| BR-012 | Regular Users see only their own history; the Owner sees all history in that workspace only. | FR-086 to FR-088 |
| BR-013 | Removed, rejected and pending users have no access to workspace data or history. | FR-006, FR-040 |
| BR-014 | No write runs without the Owner’s confirmation; bulk writes need a second one. | FR-093 to FR-104 |
| BR-015 | Member queries use the Owner credential only by explicit opt-in, never because the read-only one failed. | FR-105 to FR-112 |

### 7.2 SQL Permission Matrix

| Operation | Owner | Regular User | Applicant or non-member |
| --- | --- | --- | --- |
| SELECT | Allowed | Allowed | Denied |
| INSERT | Allowed after confirmation | Denied | Denied |
| UPDATE | Allowed after confirmation | Denied | Denied |
| DELETE | Allowed after confirmation | Denied | Denied |
| DDL and all other statements | Blocked | Blocked | Blocked |
| Multiple statements | Blocked | Blocked | Blocked |

### 7.3 Application Permission Matrix

| Action | Owner | Regular User | Applicant or non-member |
| --- | --- | --- | --- |
| Create a new workspace | Yes | Yes | Yes |
| Manage this workspace’s settings and connection | Yes | No | No |
| Generate or replace invitation | Yes | No | No |
| Submit access request | No | No | Yes, with valid key |
| Approve or reject requests | Yes | No | No |
| View and remove members | Yes | No | No |
| Ask questions | Yes | Yes | No |
| View own history | Yes | Yes | No |
| View others’ history | Yes, this workspace | No | No |

### 7.4 How Application and Database Permissions Work Together

The application decides what a role may request; PostgreSQL decides what the connected database role may actually do. A statement runs only if both allow it.

| Layer | Control | Protects against |
| --- | --- | --- |
| 1. API | Authentication, membership, role | Unauthorized and direct API access |
| 2. Validator | Single statement, allowed type, constructs and functions | Unsafe or manipulated SQL |
| 3. Transaction | READ ONLY for all Regular User queries | Writes missed by validation |
| 4. Database role | Least privilege; dedicated read-only credential for Regular Users | Failures in application code |

## 8. Use Case Specifications

**Actors:** Workspace Owner, Regular User, Applicant. Supporting actors: LLM service and target PostgreSQL database. All use cases require a signed-in user.

### UC-001 Create workspace and connect database

- **Actor:** Owner (the creating user)
- **Preconditions:** Signed in; database details available.
- **Main flow:** 1. User creates a named workspace. 2. User enters the five connection fields. 3. System validates and tests. 4. System stores the encrypted password. 5. Workspace becomes Active.
- **Alternative flows:** A1 invalid field: highlight it. A2 connection fails: show the category and stay Pending. A3 blocked destination or superuser role: refuse.
- **Postconditions:** Success: Active workspace with Owner. Failure: no credentials saved.

### UC-002 Generate invitation

- **Actor:** Owner
- **Preconditions:** Workspace Active.
- **Main flow:** 1. Owner selects generate. 2. System shows URL and key. 3. Owner shares it outside the application.
- **Alternative flows:** A1 a key exists: warn that it will stop working, then replace.
- **Postconditions:** Exactly one valid key exists.

### UC-003 Request access

- **Actor:** Applicant
- **Preconditions:** Holds a URL or key.
- **Main flow:** 1. Applicant signs in. 2. Opens URL or enters key. 3. System validates and records a Pending request. 4. Applicant sees the status.
- **Alternative flows:** A1 invalid key: generic message. A2 already member or pending: show current state. A3 rate limit: ask to retry later.
- **Postconditions:** A Pending request exists; no access granted.

### UC-004 Approve or reject request

- **Actor:** Owner
- **Preconditions:** A Pending request exists.
- **Main flow:** 1. Owner opens pending requests. 2. Reviews requester. 3. Approves. 4. System creates a Regular User membership.
- **Alternative flows:** A1 reject: no membership. A2 already decided: show current state.
- **Postconditions:** Request is Approved or Rejected; the event is audited.

### UC-005 Ask a read question

- **Actor:** Owner or Regular User
- **Preconditions:** Active membership; workspace Active.
- **Main flow:** 1. User enters a question. 2. System records it. 3. Agent discovers schema and generates SQL. 4. Backend validates and authorizes. 5. Executes read-only. 6. Shows the table. 7. Updates history.
- **Alternative flows:** A1 cannot interpret: ask to rephrase. A2 blocked SQL: no execution. A3 database or LLM unavailable: error. A4 timeout: cancel and report. A5 no rows: empty table. A6 over cap: truncated table with notice.
- **Postconditions:** Database unchanged; attempt recorded.

### UC-006 Change data by question

- **Actor:** Owner
- **Preconditions:** Active workspace; database role holds the needed privilege.
- **Main flow:** 1. Owner states the change. 2. System generates INSERT, UPDATE or DELETE. 3. Validates and checks Owner role. 4. Shows SQL and preview. 5. Owner confirms. 6. Revalidates. 7. Executes in a transaction. 8. Shows operation and rows affected. 9. Updates history.
- **Alternative flows:** A1 requester is a Regular User: status Denied, nothing executed. A2 constraint or privilege error: rollback. A3 timeout before commit: rollback. A4 connection lost during commit: Outcome Unknown. A5 Owner cancels or confirmation expires: nothing executed. A6 bulk statement: additional confirmation with table name. A7 affected count differs from preview: rollback.
- **Postconditions:** Change committed fully or not at all, or flagged unknown.

**Example:** the Owner asks to delete customer Rahul and the preview shows three matching rows. The Owner cancels and submits a new, complete request that identifies one customer, for instance by customer ID.

### UC-007 View own history

- **Actor:** Owner or Regular User
- **Preconditions:** Active membership.
- **Main flow:** 1. Open history. 2. System returns own records, newest first. 3. User opens one to see question, SQL, status, time and stored result.
- **Alternative flows:** A1 no records: empty state. A2 record not permitted: not found. A3 storage error: error message.
- **Postconditions:** No data changed; nothing re-executed.

### UC-008 View workspace history

- **Actor:** Owner
- **Preconditions:** Owns the workspace.
- **Main flow:** 1. Open workspace history. 2. System lists all members’ records with requester. 3. Owner opens a record.
- **Alternative flows:** A1 non-owner attempts it: denied and audited.
- **Postconditions:** No data changed.

### UC-009 Remove a member

- **Actor:** Owner
- **Preconditions:** The target is an active Regular User.
- **Main flow:** 1. Owner selects remove. 2. Confirms. 3. System marks membership Removed.
- **Alternative flows:** A1 cancel: no change. A2 already removed: show current list.
- **Postconditions:** Member loses access; their records stay visible to the Owner.

### UC-010 Update the database connection

- **Actor:** Owner
- **Preconditions:** Owns the workspace.
- **Main flow:** 1. Edit details, including the password. 2. System tests them. 3. Saves, closes old connections and clears cached schema.
- **Alternative flows:** A1 test fails: keep the previous configuration.
- **Postconditions:** New queries use one validated configuration.

## 9. Data Requirements

### 9.1 Entities and Relationships

These are logical entities; the physical schema is a design task.

```mermaid
erDiagram
  USER ||--o{ WORKSPACE : owns
  WORKSPACE ||--o| DATABASE_CONNECTION : has
  WORKSPACE ||--o{ INVITATION : issues
  WORKSPACE ||--o{ ACCESS_REQUEST : receives
  USER ||--o{ ACCESS_REQUEST : submits
  WORKSPACE ||--o{ MEMBERSHIP : includes
  USER ||--o{ MEMBERSHIP : holds
  WORKSPACE ||--o{ QUERY_RECORD : contains
  USER ||--o{ QUERY_RECORD : submits
  QUERY_RECORD ||--o| QUERY_RESULT : stores
  QUERY_RECORD ||--o| WRITE_CONFIRMATION : requires
  WORKSPACE ||--o{ AUDIT_EVENT : logs
```

| Entity | Key attributes | Protection |
| --- | --- | --- |
| User | ID, sign-in identifier, password hash, created time | Hashed password |
| Workspace | ID, name, owner ID, state, created time | Workspace isolation |
| Database connection | Workspace ID, host, port, database, username, encrypted password, optional read-only username and encrypted password, fallback opt-in, status, last check | Owner only; password never returned |
| Invitation | Workspace ID, key hash, created time, active flag | Hashed key |
| Access request | ID, workspace, user, status, requested time, decided time, decider | Owner and requester |
| Membership | Workspace, user, role, state, joined and removed times | Source of authorization |
| Query record | ID, request ID, workspace, user, question, SQL, operation, status, error code, timestamps | Encrypted; role-scoped |
| Query result | Record ID, columns, rows, row count, truncation flag | Encrypted; role-scoped |
| Write confirmation | Record ID, statement, previewed count, sample rows, bulk flag, expiry, decision, decision time | Owner only; encrypted; sample rows deleted once decided or expired |
| Audit event | Actor, workspace, event type, time, correlation ID | Restricted to operators; no result rows |

The Owner also has a membership record with the Owner role.

### 9.2 Query Execution Statuses

| Status | Meaning |
| --- | --- |
| In Progress | Accepted, not finished |
| Awaiting Confirmation | Write validated and previewed; not executed |
| Cancelled | Owner declined; nothing executed |
| Expired | Not confirmed in time; nothing executed |
| Succeeded | Executed; result available |
| Not Generated | No usable SQL produced; nothing executed |
| Blocked | SQL failed safety validation; nothing executed |
| Denied | Role or membership did not permit it; nothing executed |
| Failed | System, database or LLM error; no committed change |
| Timed Out | Limit exceeded; rolled back |
| Outcome Unknown | A write may or may not have committed |

### 9.3 Data Retention Considerations

- Retention periods for history, results and audit events are not yet defined (OD-06). Proposed starting point: results 30 days, history metadata 90 days, audit events 1 year.
- Retention jobs, once defined, shall apply to the live store; backup expiry shall be documented.
- Behaviour on workspace or account deletion is not in the brief (OD-07). Until decided, operators need a documented way to erase a workspace’s data.
- A stored result is a snapshot. It may contain data that has since changed or been deleted in the target database.

### 9.4 Data Protection

- Treat questions, SQL, results and schema metadata as sensitive.
- Apply NFR-003 encryption and NFR-008 log restrictions.
- Cached data shall be keyed by workspace and, for results, by authorized user.
- History and result responses shall not be cached by the browser or proxies.
- Owners should be told that results are stored and that the Owner can see members’ results.
- Legal obligations for personal data depend on the data and location and need review (OD-15).

## 10. Error Handling and Exception Scenarios

Every error returns a safe message and a correlation ID; full detail goes only to protected logs. Database error text may contain data values, so only sanitized messages reach users.

| ID | Scenario | System behaviour | User message or status |
| --- | --- | --- | --- |
| EX-01 | Missing or invalid connection field | Do not attempt connection | Field-level message |
| EX-02 | Host unreachable or timeout | Abort, save nothing | Cannot reach database |
| EX-03 | Wrong username or password | Save nothing | Authentication failed |
| EX-04 | Database does not exist | Save nothing | Database not found |
| EX-05 | Stored credential stops working | Mark Unavailable; notify on screen | Owner is asked to update; members to contact Owner |
| EX-06 | Expired session | Reject request | Sign in again |
| EX-07 | Non-member or removed user | Refuse, audit | Not found or access denied |
| EX-08 | Invalid or replaced invitation key | Refuse, rate limit | Invitation not valid |
| EX-09 | Duplicate or already-decided request | No change | Current state shown |
| EX-10 | LLM unavailable or times out | Stop, execute nothing | Failed; try later |
| EX-11 | MCP or schema discovery failure | Stop, execute nothing | Failed; schema unavailable |
| EX-12 | Empty or unreadable schema | Stop | No accessible tables |
| EX-13 | Question cannot be mapped | Execute nothing | Not Generated; rephrase fully |
| EX-14 | Unparseable, stacked or prohibited SQL | Block, audit | Blocked |
| EX-15 | Regular User write attempt | Deny, audit | Denied; read-only access |
| EX-16 | Database privilege or constraint error | Roll back | Failed with safe reason |
| EX-17 | Statement or lock timeout | Cancel, roll back | Timed Out |
| EX-18 | Result exceeds cap | Stop fetching | Result truncated |
| EX-19 | Connection lost during read | Discard connection | Failed; try again |
| EX-20 | Connection lost during commit | No automatic retry | Outcome Unknown; check data |
| EX-21 | Concurrency or rate limit reached | Reject before processing | Try again shortly |
| EX-22 | History cannot be written before execution | Do not execute | Failed |
| EX-23 | History update fails after execution | Log critically, retry the record update only, never the SQL | Show the result with a history warning |
| EX-24 | Unexpected server error | Release resources, record status | Generic error with ID |
| EX-25 | Confirmation expired, reused or connection changed | Execute nothing | Submit the request again |
| EX-26 | Affected count differs from preview | Roll back | Failed; data changed, submit again |
| EX-27 | Read-only credential fails | Stop; no fallback; flag to Owner | Failed; contact the Owner |
| EX-28 | No read-only credential and no opt-in | Refuse Regular User queries | Queries not yet enabled by the Owner |

## 11. Acceptance Criteria

Release requires every criterion to pass. Security criteria (AC-011 to AC-017) allow no exceptions.

| ID | Given / When / Then | Traces to |
| --- | --- | --- |
| AC-001 | Given a signed-in user, when they create a workspace, then they are its Owner and it is Pending Connection. | FR-007, FR-008 |
| AC-002 | Given valid details, when saved, then the workspace is Active and Connected. | FR-012, FR-014, FR-021 |
| AC-003 | Given wrong password, unreachable host or missing database, when tested, then the matching category appears and nothing is saved. | FR-015, FR-016 |
| AC-004 | Given a saved connection, when any API response, log or LLM request is inspected, then the password is absent. | FR-019, FR-055, NFR-008 |
| AC-005 | Given an internal or metadata address, or a superuser role, when submitted, then it is refused. | FR-017, FR-018 |
| AC-006 | Given a valid key, when an applicant submits it, then a Pending request exists and all data APIs still refuse them. | FR-027 to FR-029 |
| AC-007 | Given a Pending request, when approved, then the applicant is a Regular User. | FR-033 |
| AC-008 | Given a rejection, then the applicant has no access. | FR-034 |
| AC-009 | Given a replaced key, when the old one is used, then it fails generically. | FR-026, FR-031 |
| AC-010 | Given a removed member, when they call any workspace API, then it is refused. | FR-039, FR-040 |
| AC-011 | Given a Regular User, when they ask to insert, update or delete, then nothing is executed and data is unchanged. | FR-052, FR-063 |
| AC-012 | Given injected SQL fed directly to the validator or through the question (stacked statements, COMMIT then DELETE, data-modifying CTE, SELECT INTO, side-effect function), then all are blocked for a Regular User. | FR-056 to FR-062, NFR-006 |
| AC-013 | Given the validator is deliberately bypassed in a test, when a write runs on the Regular User path, then PostgreSQL rejects it. | FR-067 |
| AC-014 | Given a Regular User token, when Owner APIs are called or a role field is forged, then all are refused. | FR-005, FR-065 |
| AC-015 | Given either role, when a DDL or other prohibited statement is generated, then it is blocked. | FR-058 |
| AC-016 | Given a Regular User, when they request another user’s record by ID, then it is not returned. | FR-086, FR-088 |
| AC-017 | Given two workspaces, when a member of one targets the other, then nothing is disclosed. | FR-006, NFR-004 |
| AC-018 | Given a benchmark of questions on a sample schema, when run, then SELECT results match expected results at the agreed accuracy (OD-09). | FR-045 to FR-047 |
| AC-019 | Given an Owner insert, update and delete, when confirmed, then each commits and shows rows affected. | FR-063, FR-068, FR-079 |
| AC-020 | Given a failing multi-row write, then no partial change remains. | FR-068 |
| AC-021 | Given a long-running query, then it is cancelled at the timeout and no transaction remains. | FR-071, NFR-020 |
| AC-022 | Given a result above the cap, then it is truncated with a notice. | FR-080 |
| AC-023 | Given a successful query, then the UI shows a table and no generated explanation. | FR-076, FR-077 |
| AC-024 | Given two related questions in sequence, then the second is processed with no content from the first. | FR-044, FR-090 |
| AC-025 | Given several members’ activity, then the Owner sees all of it and each Regular User sees only their own. | FR-083 to FR-087 |
| AC-026 | Given the application database cannot record a question, then no SQL runs on the target. | FR-075 |
| AC-027 | Given a resubmitted write request ID, then it executes once only. | FR-073 |

### 11.1 Write Confirmation and Member Credential

These criteria allow no exceptions.

| ID | Given / When / Then | Traces to |
| --- | --- | --- |
| AC-028 | Given an Owner write request, when it is not yet confirmed, or is cancelled or expired, then no data changes. | FR-093, FR-097, FR-099 |
| AC-029 | Given three customers named Rahul, when the Owner asks to delete customer Rahul by name, then the preview shows all matching rows and count before anything is deleted. | FR-094, FR-095 |
| AC-030 | Given an UPDATE or DELETE with no WHERE, or WHERE true, then ordinary confirmation cannot run it; only the additional confirmation can. | FR-101 to FR-103 |
| AC-031 | Given rows are added or removed between preview and confirmation so the count differs, then the write rolls back. | FR-100 |
| AC-032 | Given a used confirmation ID, or one used by a non-Owner, then nothing executes. | FR-098, FR-099 |
| AC-033 | Given a role with any write privilege, when saved as the read-only credential, then it is refused. | FR-106 |
| AC-034 | Given a read-only credential that fails, when a Regular User asks a question, then it fails and the Owner credential is not used. | FR-108 |
| AC-035 | Given no read-only credential and no opt-in, then Regular User queries are refused. | FR-109 |
| AC-036 | Given fallback opt-in and a deliberately bypassed validator, when a Regular User write is attempted, then the READ ONLY transaction rejects it. | FR-110, FR-112 |

### 11.2 Coverage of the Project Brief

| Brief area | Functional requirements | Acceptance |
| --- | --- | --- |
| Workspaces and connection | FR-007 to FR-023, FR-105 to FR-112 | AC-001 to AC-005 |
| Access approval and members | FR-024 to FR-041 | AC-006 to AC-010 |
| Natural language to SQL | FR-042 to FR-055 | AC-018, AC-024 |
| Role security and execution | FR-056 to FR-075, FR-093 to FR-112 | AC-011 to AC-015, AC-019 to AC-021, AC-026 to AC-036 |
| Tabular results | FR-076 to FR-082 | AC-022, AC-023 |
| Query history | FR-083 to FR-092 | AC-016, AC-025 |

## 12. Future Scope

None of the items below is part of version 1. Each needs separate approval and its own requirements.

- Conversational memory and follow-up questions
- Natural-language explanation or summary of results
- Charts and analytics dashboards
- Databases other than PostgreSQL
- Table-level or column-level permissions and data masking
- More roles, ownership transfer and multiple connections per workspace
- Email or chat notifications for access requests
- Result export and history search
- Questions in languages other than English

DDL execution is excluded and is not recommended without a separate security design.

## 13. Unresolved Decisions and Recommendations

OD-01 and OD-03 were resolved on 28 December 2026. OD-02, OD-04 and OD-05 affect safety or architecture and should be settled before development starts. Assumptions are listed in section 2.6.

### 13.1 Open Decisions

| ID | Question | Proposed answer |
| --- | --- | --- |
| OD-01 | Must the Owner preview SQL and confirm before a write runs? What about UPDATE or DELETE without WHERE? | Resolved: confirm every write; block writes without WHERE unless additionally confirmed (FR-093 to FR-104) |
| OD-02 | Which LLM, hosted or self-hosted? May schema names and questions leave the deployment? | Decide with data owners; disclose to Owners |
| OD-03 | Is a second, read-only database credential optional or mandatory? | Resolved: preferred in production; without it, member queries need an explicit Owner opt-in (FR-105 to FR-112) |
| OD-04 | Is TLS to the target database required, and is certificate verification enforced? | Require TLS; verify certificates, with explicit documented exception |
| OD-05 | Is it acceptable that members can read everything the database role can read? | Accept for version 1; Owner restricts what the read-only role can read |
| OD-06 | Retention periods for history, results and audit events? | See section 9.3 |
| OD-07 | Can workspaces or accounts be deleted, and what happens to data? | Owner can delete a workspace, erasing credentials and history |
| OD-08 | May rejected or removed users reapply? Do keys expire? | Yes with limits; keys expire after 7 days |
| OD-09 | What NL2SQL accuracy is acceptable, on which benchmark? | Agree a test set of at least 50 questions |
| OD-10 | Synchronous responses or background jobs with status polling? Can users cancel? | Decide from latency tests |
| OD-11 | Which secret or key management solution? | Platform secret manager |
| OD-12 | MCP server in-process or separate? Is execution also wrapped as an MCP tool? | Separate module; execution stays in the backend. If wrapped, it re-validates and is hidden from the LLM |
| OD-13 | Hosting, availability target, backup and recovery objectives? | Define before production |
| OD-14 | Supported PostgreSQL and browser versions? | Vendor-supported versions only |
| OD-15 | Which privacy or regulatory obligations apply? | Legal review |
| OD-16 | Sign-in method: email and password, or external identity provider? Is password reset needed? | Email and password with reset |
| OD-17 | What happens to members and history when the Owner points a workspace at a different database? | Require a new workspace, or warn and keep history |
| OD-18 | Should a returning removed member see their earlier history? | No, unless approved by the Owner |

### 13.2 Recommendations

These are advice, not requirements.

| ID | Recommendation |
| --- | --- |
| REC-01 | Build and test the validator and authorization layers before the agent. |
| REC-02 | Ask Owners to create dedicated least-privilege database roles, and give setup instructions on the connection screen. |
| REC-03 | Use a parser based on PostgreSQL’s own grammar, such as libpg\_query bindings. |
| REC-04 | Run a threat model covering prompt injection, server-side request forgery and history exposure. |
| REC-05 | Try version 1 against a non-production copy of a database first. |
