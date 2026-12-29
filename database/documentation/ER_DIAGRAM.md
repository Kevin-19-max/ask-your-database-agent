# Entity–Relationship Diagram

## Target test database: ask_your_database

Schema `app` — optional e-commerce fixture, not application persistence.

```mermaid
erDiagram
    customers ||--o{ orders : "places"
    categories ||--o{ products : "groups"
    products ||--o{ order_items : "sold in"
    orders ||--o{ order_items : "contains"
    orders ||--o{ payments : "paid by (attempts)"
    products ||--o| inventory : "stocked as"
    products ||--o{ inventory_movements : "moves"
    orders ||--o{ inventory_movements : "drives (sale/return)"

    customers {
        BIGINT customer_id PK
        TEXT full_name
        TEXT email UK
        TEXT phone
        TEXT city
        TEXT state
        TEXT country "default India"
        TEXT postal_code
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    categories {
        BIGINT category_id PK
        TEXT name UK
        TEXT description
        TIMESTAMPTZ created_at
    }

    products {
        BIGINT product_id PK
        TEXT sku UK
        TEXT name
        TEXT description
        BIGINT category_id FK
        NUMERIC price "current list price"
        NUMERIC cost
        BOOLEAN is_active
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    orders {
        BIGINT order_id PK
        BIGINT customer_id FK
        TEXT status "pending|confirmed|completed|cancelled|refunded"
        TIMESTAMPTZ order_date
        NUMERIC total_amount "= SUM(items)"
        TEXT currency "default INR"
        TEXT shipping_city
        TEXT notes
        TIMESTAMPTZ created_at
        TIMESTAMPTZ updated_at
    }

    order_items {
        BIGINT order_item_id PK
        BIGINT order_id FK
        BIGINT product_id FK
        INTEGER quantity
        NUMERIC unit_price "price snapshot at order time"
        TIMESTAMPTZ created_at
    }

    payments {
        BIGINT payment_id PK
        BIGINT order_id FK
        NUMERIC amount
        TEXT method "card|upi|netbanking|wallet|cod"
        TEXT status "pending|successful|failed|refunded"
        TEXT transaction_ref UK "nullable, partial UK"
        TIMESTAMPTZ attempted_at
        TIMESTAMPTZ created_at
    }

    inventory {
        BIGINT inventory_id PK
        BIGINT product_id FK_UK "1:1 with products"
        INTEGER quantity_on_hand
        INTEGER reorder_level
        TIMESTAMPTZ updated_at
    }

    inventory_movements {
        BIGINT movement_id PK
        BIGINT product_id FK
        BIGINT order_id FK "NULL unless order-driven"
        TEXT movement_type "restock|sale|return|adjustment"
        INTEGER quantity_change "signed delta"
        TIMESTAMPTZ movement_date
        TEXT notes
        TIMESTAMPTZ created_at
    }
```

## Notes

- `order_items` has a composite `UNIQUE (order_id, product_id)` — one line per
  product per order.
- `payments` allows many attempts per order; a partial unique index guarantees
  at most one `pending`/`successful` attempt per order.
- `inventory_movements.order_id` is set for `sale` and `return` movements and
  `NULL` for manual `restock`/`adjustment` in fixture conventions (only sale requires an order by constraint).

## Application database: ask_your_database_agent

Schema `application`; implemented by 09_create_application_schema.sql. Columns below are the actual principal keys and stored attributes, not a proposed target business model.

```mermaid
erDiagram
    users ||--o{ workspaces : owns
    users ||--o{ memberships : holds
    workspaces ||--|{ memberships : includes_owner
    workspaces ||--o| database_connections : configures
    workspaces ||--o{ invitations : issues
    workspaces ||--o{ access_requests : receives
    users ||--o{ access_requests : submits
    workspaces ||--o{ access_requests : owner_decides
    memberships ||--o{ query_records : submits
    query_records ||--o| query_results : stores
    query_records ||--o| write_confirmations : previews
    workspaces ||--o{ write_confirmations : owner_confirms
    users o|--o{ audit_events : actor
    workspaces o|--o{ audit_events : scope
    users {
        bigint user_id PK
        text sign_in_identifier UK
        text password_hash
        timestamptz created_at
    }
    workspaces {
        bigint workspace_id PK
        bigint owner_id FK
        text name
        text state
        timestamptz created_at
    }
    memberships {
        bigint workspace_id PK,FK
        bigint user_id PK,FK
        text role
        text state
        timestamptz joined_at
        timestamptz removed_at
    }
    database_connections {
        bigint workspace_id PK,FK
        bigint configuration_version
        text host
        integer port
        text database_name
        text owner_username
        bytea owner_password_encrypted
        text readonly_username
        bytea readonly_password_encrypted
        boolean fallback_opt_in
        text status
        timestamptz last_checked_at
        text error_code
    }
    invitations {
        bigint invitation_id PK
        bigint workspace_id FK
        bytea key_hash UK
        boolean active
        timestamptz created_at
    }
    access_requests {
        bigint access_request_id PK
        bigint workspace_id FK
        bigint user_id FK
        text status
        timestamptz requested_at
        timestamptz decided_at
        bigint decider_id FK
    }
    query_records {
        bigint query_record_id PK
        uuid request_id UK
        bigint workspace_id FK
        bigint user_id FK
        bytea question_encrypted
        bytea sql_encrypted
        text operation
        text status
        text error_code
        timestamptz submitted_at
        timestamptz execution_started_at
        timestamptz execution_finished_at
        bigint duration_ms
    }
    query_results {
        bigint query_record_id PK,FK
        bytea result_encrypted
        bigint row_count
        bigint stored_bytes
        boolean truncated
        text truncation_reason
    }
    write_confirmations {
        uuid confirmation_id PK
        bigint query_record_id FK,UK
        bigint workspace_id FK
        bigint owner_id FK
        bigint configuration_version
        bytea statement_encrypted
        text operation
        bytea target_table_encrypted
        bigint previewed_count
        bytea sample_encrypted
        boolean bulk
        timestamptz bulk_confirmed_at
        timestamptz created_at
        timestamptz expires_at
        text decision
        timestamptz decided_at
    }
    audit_events {
        bigint audit_event_id PK
        bigint actor_id FK
        bigint workspace_id FK
        text event_type
        timestamptz occurred_at
        uuid correlation_id
    }
```

Composite FKs bind query records to workspace memberships, decision makers to the workspace Owner, and confirmations to the same workspace/Owner/requester. Connection configuration_version is a snapshot checked on confirmation, not a FK to a mutable version. Results inherit scope from their parent record rather than duplicating workspace_id. Audit actor/workspace can be NULL for pre-authentication failures. One active invitation and one pending request per applicant/workspace are partial unique indexes; one protected Owner membership is created by trigger. No database sessions table is implemented: authentication/session persistence remains a backend design task.

