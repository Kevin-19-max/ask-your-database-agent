# Business Glossary — Ask Your Database Agent

## Target fixture vocabulary (ask_your_database.app)

Canonical definitions the LangGraph agent must use when translating natural
language to SQL. Ambiguity here is the main source of wrong analytics, so every
metric states its exact SQL semantics.

## Status vocabularies

| Entity | Column | Values | Meaning |
|---|---|---|---|
| orders | status | `pending` | Placed, not yet confirmed/fulfilled |
| | | `confirmed` | Accepted, awaiting fulfilment |
| | | `completed` | Fulfilled and settled — **counts toward revenue** |
| | | `cancelled` | Voided — **excluded from revenue** |
| | | `refunded` | Money returned — **excluded from revenue** |
| payments | status | `pending` | Attempt in flight |
| | | `successful` | Captured funds |
| | | `failed` | Declined/errored attempt (order may retry) |
| | | `refunded` | Previously successful, since returned |
| payments | method | `card`, `upi`, `netbanking`, `wallet`, `cod` | cash-on-delivery = `cod` |
| inventory_movements | movement_type | `restock` (+) | Stock in |
| | | `sale` (−) | Fulfilment out — `order_id` always set |
| | | `return` (+) | Stock back after refund — `order_id` set |
| | | `adjustment` (±) | Manual count correction — `order_id` NULL |

## Core metric definitions

### Revenue (a.k.a. "sales", "total sales", "money earned")
> `SUM(orders.total_amount)` **or** `SUM(order_items.quantity * unit_price)`
> for orders whose `status = 'completed'`. Cancelled and refunded orders are
> **excluded**. Pending/confirmed are also excluded (not yet earned).

```sql
SELECT SUM(total_amount) AS revenue
FROM app.orders
WHERE status = 'completed';
```

When line-level detail is needed (e.g. per product), compute from
`order_items` joined to `orders WHERE status='completed'` — never mix
`orders.total_amount` with item-level joins or revenue is double-counted.

### Successful payment total (collections)
> `SUM(payments.amount)` for `payments.status = 'successful'`. This is
> **cash collected**, distinct from revenue: it can differ due to pending
> orders, refunds, and failed retries. Filter by `attempted_at` for the
> payment's own time axis — not `orders.order_date`.

```sql
SELECT SUM(amount) AS collected
FROM app.payments
WHERE status = 'successful';
```

### Average Order Value (AOV)
> Revenue ÷ count of eligible orders — both restricted to `status='completed'`
> (or the caller's explicit status filter). Same filter on numerator and
> denominator.

```sql
SELECT SUM(total_amount) / COUNT(*) AS aov
FROM app.orders
WHERE status = 'completed';
```

### Customer spending
> `SUM(orders.total_amount)` per customer over completed orders, using the
> Revenue definition. Customers with no completed orders spend 0 — use
> `LEFT JOIN` when the question says "all customers".

### Units sold / product performance
> `SUM(order_items.quantity)` or `SUM(quantity * unit_price)` joined to
> `orders WHERE status='completed'`. `unit_price` is the historical price —
> **do not** substitute `products.price`.

## Anti–double-counting rules

1. **Multiple payment attempts**: never join `orders ↔ payments` and then sum
   `orders.total_amount` — one row per attempt inflates totals. Aggregate
   payments in a subquery, or sum `payments.amount` instead.
2. **Order↔items joins**: `orders.total_amount` must be aggregated only at
   order granularity. For item-level math use `quantity * unit_price`.
3. **Successful payments per order**: at most one (enforced by
   `uq_payments_one_open_per_order`), but `failed`+`successful` rows co-exist —
   always filter `payments.status` explicitly.

## Inventory semantics

- `inventory.quantity_on_hand`: current sellable units (one row per product).
- `inventory.reorder_level`: alert threshold — **low stock** means
  `quantity_on_hand < reorder_level`.
- `inventory_movements.quantity_change`: signed delta; negative = stock out.
  `inventory` equals `SUM(quantity_change)`, including opening restock (rule AR-5,
  reconciliation query in QUERY_EXAMPLES.md).
- Seed convention: each product opened with a `restock` of 100 on 2024-12-01.

## Documented assumptions

- Currency is INR throughout (`orders.currency` default `'INR'`).
- No taxes, discounts-per-line, or shipping charges in v1 — `unit_price` is
  the net line price and `total_amount` is the full order value.
- "Last month" / relative dates are evaluated against `order_date`
  (TIMESTAMPTZ, UTC); the agent should render in the user's timezone.
- `refunded` orders contribute a `return` stock movement, not a `sale` reversal.
- `cod` orders count as paid upon completion for revenue purposes even though
  their payment row may simply be `successful`.

## Application persistence vocabulary (ask_your_database_agent.application)

This vocabulary is backend-only. Never give application tables or encrypted history to the schema-discovery agent.

| Entity | Meaning and implemented values |
|---|---|
| users | Account with case-insensitive sign-in identifier and encoded adaptive password hash; not an e-commerce customer |
| workspaces | Isolated authorization scope, fixed owner_id; state `pending_connection` or `active` |
| memberships | Workspace-specific role `owner` or `regular_user`; state `active` or `removed`. Owner membership is protected |
| database_connections | One saved target configuration, separate Owner/read-only credentials, `fallback_opt_in` default false, monotonic configuration version on relevant updates |
| Connection status | `not_configured`, `testing`, `connected`, `failed`, `unavailable`; absent row also means Not Configured |
| invitations | Hash of a random secret; `active` identifies the sole current invitation per workspace. Never store or log the raw key |
| access_requests | `pending` → `approved` or `rejected`; decided requests are immutable. Approval must create/reactivate Regular User membership in the same backend transaction |
| query_records | One independent question and unique request UUID; candidate SQL is optional and encrypted. operation is `select`, `insert`, `update` or `delete` |
| Query status | `in_progress`, `awaiting_confirmation`, `cancelled`, `expired`, `succeeded`, `not_generated`, `blocked`, `denied`, `failed`, `timed_out`, `outcome_unknown` (SRS §9.2) |
| query_results | Encrypted ordered column/row snapshot, stored row count, byte count and truncation metadata. It is not live target data |
| write_confirmations | One encrypted preview per query, bound to Owner/workspace/configuration version and exact statement. decision `pending`, `confirmed`, `cancelled`, `expired` |
| Bulk | Backend-classified write under FR-103; additional typed table-name confirmation is required. Database stores bulk flag/time but cannot verify a human's input |
| audit_events | Restricted operator metadata: actor, workspace, event type, time and correlation UUID; no row data, SQL or secret payload |

`*_encrypted` fields are application-authenticated encryption envelopes, not plaintext, hashes or base64 substitutes. Keys are external. Invitation key_hash is a 32-byte digest; account password_hash is an encoded salted adaptive hash. These are distinct protections. SQL format checks cannot validate cryptographic implementation.

A confirmed decision consumes a token, not proof that a target commit occurred. `outcome_unknown` must be used when a write may have committed. Sample rows are cleared on a decision; backend expiry processing must clear abandoned previews. Safe error_code values are fixed categories, never raw database messages. Retention periods, returning-member history visibility and account/workspace deletion remain unresolved SRS decisions.

