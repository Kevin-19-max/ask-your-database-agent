# Analytical Query Examples

## Target fixture: ask_your_database.app

Reference SQL for the Text-to-SQL evaluation dataset. All queries respect the
definitions in `BUSINESS_GLOSSARY.md` (revenue = completed orders only, no
double counting across payment attempts).

Schema: `app`. Timezone note: `order_date` is `TIMESTAMPTZ`; examples use
`date_trunc` on the stored value — wrap in `AT TIME ZONE 'Asia/Kolkata'` when
user-facing grouping by Indian calendar days is required.

---

## Customers

### Q1 — Top 5 customers by total spending last month
```sql
SELECT c.customer_id, c.full_name, c.city,
       SUM(o.total_amount) AS total_spent
FROM app.customers c
JOIN app.orders o ON o.customer_id = c.customer_id
WHERE o.status = 'completed'
  AND o.order_date >= date_trunc('month', now()) - interval '1 month'
  AND o.order_date <  date_trunc('month', now())
GROUP BY c.customer_id, c.full_name, c.city
ORDER BY total_spent DESC
LIMIT 5;
```

### Q2 — Customers who have never placed an order
```sql
SELECT c.customer_id, c.full_name, c.city
FROM app.customers c
LEFT JOIN app.orders o ON o.customer_id = c.customer_id
WHERE o.order_id IS NULL
ORDER BY c.customer_id;
```

### Q3 — Customer count and total spending per city
```sql
SELECT c.city,
       COUNT(DISTINCT c.customer_id)          AS customers,
       COALESCE(SUM(o.total_amount)
                FILTER (WHERE o.status = 'completed'), 0) AS completed_spent
FROM app.customers c
LEFT JOIN app.orders o ON o.customer_id = c.customer_id
GROUP BY c.city
ORDER BY completed_spent DESC;
```

### Q4 — Customers with more than 3 completed orders, ranked by recency
```sql
SELECT c.customer_id, c.full_name,
       COUNT(*)              AS completed_orders,
       MAX(o.order_date)     AS last_order_date
FROM app.customers c
JOIN app.orders o ON o.customer_id = c.customer_id AND o.status = 'completed'
GROUP BY c.customer_id, c.full_name
HAVING COUNT(*) > 3
ORDER BY last_order_date DESC;
```

## Orders & revenue

### Q5 — Total revenue (completed orders only)
```sql
SELECT SUM(total_amount) AS revenue
FROM app.orders
WHERE status = 'completed';
```

### Q6 — Monthly revenue trend
```sql
SELECT date_trunc('month', order_date) AS month,
       COUNT(*)        AS completed_orders,
       SUM(total_amount) AS revenue
FROM app.orders
WHERE status = 'completed'
GROUP BY 1
ORDER BY 1;
```

### Q7 — Average order value by month (AOV)
```sql
SELECT date_trunc('month', order_date)      AS month,
       SUM(total_amount) / COUNT(*)         AS aov
FROM app.orders
WHERE status = 'completed'
GROUP BY 1
ORDER BY 1;
```

### Q8 — Order count per status
```sql
SELECT status, COUNT(*) AS orders
FROM app.orders
GROUP BY status
ORDER BY orders DESC;
```

### Q9 — Revenue per day for the last 30 days
```sql
SELECT order_date::date AS day,
       SUM(total_amount) AS revenue
FROM app.orders
WHERE status = 'completed'
  AND order_date >= now() - interval '30 days'
GROUP BY 1
ORDER BY 1;
```

### Q10 — Orders above the overall AOV
```sql
SELECT order_id, customer_id, order_date, total_amount
FROM app.orders
WHERE status = 'completed'
  AND total_amount > (SELECT AVG(total_amount)
                      FROM app.orders WHERE status = 'completed')
ORDER BY total_amount DESC;
```

## Products & categories

### Q11 — Top 10 products by units sold
```sql
SELECT p.product_id, p.name, p.sku,
       SUM(oi.quantity)                          AS units_sold,
       SUM(oi.quantity * oi.unit_price)          AS product_revenue
FROM app.order_items oi
JOIN app.orders   o ON o.order_id   = oi.order_id AND o.status = 'completed'
JOIN app.products p ON p.product_id = oi.product_id
GROUP BY p.product_id, p.name, p.sku
ORDER BY units_sold DESC
LIMIT 10;
```

### Q12 — Revenue by category
```sql
SELECT c.name AS category,
       SUM(oi.quantity * oi.unit_price) AS revenue
FROM app.order_items oi
JOIN app.orders    o ON o.order_id    = oi.order_id AND o.status = 'completed'
JOIN app.products  p ON p.product_id  = oi.product_id
JOIN app.categories c ON c.category_id = p.category_id
GROUP BY c.name
ORDER BY revenue DESC;
```

### Q13 — Products that were never ordered (dead stock candidates)
```sql
SELECT p.product_id, p.sku, p.name, p.price
FROM app.products p
LEFT JOIN app.order_items oi ON oi.product_id = p.product_id
WHERE oi.order_item_id IS NULL
ORDER BY p.product_id;
```

### Q14 — Average selling price vs current list price per product
```sql
SELECT p.product_id, p.name,
       p.price                                AS current_price,
       ROUND(AVG(oi.unit_price), 2)           AS avg_sold_price
FROM app.products p
JOIN app.order_items oi ON oi.product_id = p.product_id
GROUP BY p.product_id, p.name, p.price
ORDER BY avg_sold_price DESC;
```

## Payments

### Q15 — Collected amount by payment method (successful only)
```sql
SELECT method,
       COUNT(*)      AS successful_payments,
       SUM(amount)   AS collected
FROM app.payments
WHERE status = 'successful'
GROUP BY method
ORDER BY collected DESC;
```

### Q16 — Payment success rate by method
```sql
SELECT method,
       COUNT(*) FILTER (WHERE status = 'successful') * 100.0 / COUNT(*) AS success_pct,
       COUNT(*) AS attempts
FROM app.payments
GROUP BY method
ORDER BY success_pct;
```

### Q17 — Orders with failed payment attempts (retry analysis)
```sql
SELECT o.order_id, o.status AS order_status,
       COUNT(*) FILTER (WHERE p.status = 'failed')     AS failed_attempts,
       COUNT(*) FILTER (WHERE p.status = 'successful') AS successful_attempts
FROM app.orders o
JOIN app.payments p ON p.order_id = o.order_id
GROUP BY o.order_id, o.status
HAVING COUNT(*) FILTER (WHERE p.status = 'failed') > 0
ORDER BY failed_attempts DESC, o.order_id;
```

### Q18 — Daily collections vs daily revenue (payment date vs order date)
```sql
SELECT d.day,
       SUM(d.revenue)   AS revenue_by_order_date,
       SUM(d.collected) AS collected_by_attempt_date
FROM (
    SELECT o.order_date::date AS day, o.total_amount AS revenue, 0::numeric AS collected
    FROM app.orders o WHERE o.status = 'completed'
    UNION ALL
    SELECT p.attempted_at::date, 0::numeric, p.amount
    FROM app.payments p WHERE p.status = 'successful'
) d
GROUP BY d.day
ORDER BY d.day;
```

## Inventory

### Q19 — Products below reorder level (low stock)
```sql
SELECT p.sku, p.name,
       i.quantity_on_hand, i.reorder_level
FROM app.inventory i
JOIN app.products p ON p.product_id = i.product_id
WHERE i.quantity_on_hand < i.reorder_level
ORDER BY i.quantity_on_hand;
```

### Q20 — Units sold vs current stock per product
```sql
SELECT p.product_id, p.name,
       i.quantity_on_hand,
       COALESCE(s.units_sold, 0) AS units_sold
FROM app.products p
JOIN app.inventory i ON i.product_id = p.product_id
LEFT JOIN (
    SELECT oi.product_id, SUM(oi.quantity) AS units_sold
    FROM app.order_items oi
    JOIN app.orders o ON o.order_id = oi.order_id AND o.status = 'completed'
    GROUP BY oi.product_id
) s ON s.product_id = p.product_id
ORDER BY units_sold DESC;
```

### Q21 — Net stock movement per product by type (last 90 days)
```sql
SELECT p.name,
       m.movement_type,
       SUM(m.quantity_change) AS net_change
FROM app.inventory_movements m
JOIN app.products p ON p.product_id = m.product_id
WHERE m.movement_date >= now() - interval '90 days'
GROUP BY p.name, m.movement_type
ORDER BY p.name, m.movement_type;
```

### Q22 — Inventory reconciliation (AR-5): on-hand vs movement ledger
```sql
SELECT i.product_id,
       i.quantity_on_hand,
       COALESCE(SUM(m.quantity_change), 0) AS ledger_balance,
       i.quantity_on_hand - (COALESCE(SUM(m.quantity_change), 0)) AS drift
FROM app.inventory i
LEFT JOIN app.inventory_movements m ON m.product_id = i.product_id
GROUP BY i.product_id, i.quantity_on_hand
HAVING i.quantity_on_hand <> COALESCE(SUM(m.quantity_change), 0);
-- Expected: 0 rows. The opening 'restock' of 100 is the ledger baseline.
```

## Multi-table / composite

### Q23 — Top 3 customers per state by spending
```sql
SELECT state, full_name, total_spent
FROM (
    SELECT c.state, c.full_name,
           SUM(o.total_amount) AS total_spent,
           ROW_NUMBER() OVER (PARTITION BY c.state
                              ORDER BY SUM(o.total_amount) DESC) AS rn
    FROM app.customers c
    JOIN app.orders o ON o.customer_id = c.customer_id AND o.status = 'completed'
    GROUP BY c.state, c.full_name
) t
WHERE rn <= 3
ORDER BY state, total_spent DESC;
```

### Q24 — Full order detail: customer, items, and latest payment status
```sql
SELECT o.order_id, c.full_name, o.order_date, o.status, o.total_amount,
       COUNT(oi.order_item_id) AS line_count,
       lp.status AS latest_payment_status
FROM app.orders o
JOIN app.customers c   ON c.customer_id = o.customer_id
LEFT JOIN app.order_items oi ON oi.order_id = o.order_id
LEFT JOIN LATERAL (
    SELECT p.status
    FROM app.payments p
    WHERE p.order_id = o.order_id
    ORDER BY p.attempted_at DESC
    LIMIT 1
) lp ON TRUE
GROUP BY o.order_id, c.full_name, o.order_date, o.status,
         o.total_amount, lp.status
ORDER BY o.order_date DESC
LIMIT 50;
```

## Application database examples (backend only)

Run only against ask_your_database_agent. `$1` etc. are driver bind parameters, NOT psql string interpolation. Caller identity and workspace must come from authenticated backend context. These examples do not replace endpoint authorization. Return safe projections; never SELECT * on credentials. Decrypt authorized encrypted payloads only inside backend code, never in LLM tools.

### Role-scoped history, newest first

```sql
SELECT q.query_record_id, q.user_id, q.question_encrypted, q.sql_encrypted,
       q.status, q.submitted_at, q.execution_started_at, q.duration_ms
FROM application.query_records AS q
JOIN application.memberships AS m
  ON m.workspace_id = q.workspace_id AND m.user_id = $2
WHERE q.workspace_id = $1 AND m.state = 'active'
  AND (m.role = 'owner' OR q.user_id = $2)
ORDER BY q.submitted_at DESC, q.query_record_id DESC
LIMIT $3 OFFSET $4;
```

Bound and validate page sizes. For large histories use the same ordering keys for keyset pagination.

### Result lookup with full scope check, including direct record IDs

```sql
SELECT r.result_encrypted, r.row_count, r.stored_bytes, r.truncated, r.truncation_reason
FROM application.query_results AS r
JOIN application.query_records AS q USING (query_record_id)
JOIN application.memberships AS m
  ON m.workspace_id = q.workspace_id AND m.user_id = $2
WHERE q.workspace_id = $1 AND q.query_record_id = $3 AND m.state = 'active'
  AND (m.role = 'owner' OR q.user_id = $2);
```

### Claim a write confirmation exactly once

Inside one backend application transaction: authenticate, lock and check the workspace/connection, inspect the stored immutable statement and preview, revalidate SQL/ownership/expiry/bulk entry, then issue the following conditional update. Execute no target write if no row is returned. Keep connection configuration stable through execution using the application's locking protocol. Record the audit event in the same application transaction. Persist the claim before target execution; an interrupted cross-database operation needs reconciliation, not automatic SQL retry.

```sql
UPDATE application.write_confirmations AS c
SET decision = 'confirmed', decided_at = clock_timestamp(),
    bulk_confirmed_at = CASE WHEN c.bulk THEN clock_timestamp() ELSE NULL END
FROM application.workspaces AS w, application.database_connections AS d,
     application.memberships AS m
WHERE c.confirmation_id = $1 AND c.workspace_id = $2 AND c.owner_id = $3
  AND w.workspace_id = c.workspace_id AND w.owner_id = $3 AND w.state = 'active'
  AND m.workspace_id = w.workspace_id AND m.user_id = $3
  AND m.role = 'owner' AND m.state = 'active'
  AND d.workspace_id = c.workspace_id AND d.configuration_version = c.configuration_version
  AND c.decision = 'pending' AND c.expires_at > clock_timestamp()
  AND (NOT c.bulk OR $4::boolean)
RETURNING c.query_record_id, c.statement_encrypted, c.previewed_count;
```

`$4` must be derived by backend comparison with the exact decrypted target table name, never trusted as a client-provided confirmation boolean. The trigger clears sample_encrypted. Single use in this database does not create atomicity with the target database.

### Expire abandoned previews

Backend worker transaction (also update the corresponding query status and INSERT an audit event per changed row):

```sql
UPDATE application.write_confirmations
SET decision = 'expired', decided_at = clock_timestamp()
WHERE decision = 'pending' AND expires_at <= clock_timestamp()
RETURNING confirmation_id, query_record_id, workspace_id, owner_id;
```

No periodic worker is implemented by SQL. Do not confuse expiration processing with a settled history-retention policy.

