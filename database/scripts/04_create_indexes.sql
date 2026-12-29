-- ============================================================================
-- 04_create_indexes.sql
-- Ask Your Database Agent — Indexes
--
-- PHILOSOPHY
--   * Every foreign key gets a supporting index (PostgreSQL does NOT create
--     them automatically) — needed for joins AND for fast parent-key checks
--     on DELETE/UPDATE.
--   * Indexes are added only where a documented query pattern exists
--     (see QUERY_EXAMPLES.md). No speculative or redundant indexes.
--   * UNIQUE indexes double as constraints where noted.
--   * CONCURRENTLY is NOT used so the script can run inside one transaction
--     on a fresh database; for live systems run these individually with
--     CREATE INDEX CONCURRENTLY.
--
-- EXECUTION
--   psql -U postgres -d ask_your_database -f 04_create_indexes.sql
-- ============================================================================

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE app_owner;
SET LOCAL search_path = pg_catalog, app;

-- ----------------------------------------------------------------------------
-- products
-- ----------------------------------------------------------------------------
-- FK support + dominant filter "products in a category".
CREATE INDEX IF NOT EXISTS idx_products_category_id
    ON app.products (category_id);

-- Partial: catalog browsing almost always filters is_active = TRUE.
-- Justified partial index — excludes the (presumed small) inactive tail.
CREATE INDEX IF NOT EXISTS idx_products_active_category
    ON app.products (category_id, price)
    WHERE is_active;

-- ----------------------------------------------------------------------------
-- orders
-- ----------------------------------------------------------------------------
-- FK support + the single most common analytical pattern:
-- "a customer's orders" and "customer spending".
CREATE INDEX IF NOT EXISTS idx_orders_customer_id
    ON app.orders (customer_id);

-- Date-range analytics: monthly revenue, "orders last month", trends.
-- status is included so scans of a date slice can filter status cheaply.
CREATE INDEX IF NOT EXISTS idx_orders_order_date
    ON app.orders (order_date, status);

-- Status dashboards: pending/cancelled/refunded queues.
CREATE INDEX IF NOT EXISTS idx_orders_status
    ON app.orders (status);

-- Composite for the headline metric: completed revenue over time.
-- Partial index keeps it small (completed is one of five statuses).
CREATE INDEX IF NOT EXISTS idx_orders_completed_date
    ON app.orders (order_date)
    INCLUDE (total_amount, customer_id)
    WHERE status = 'completed';

-- ----------------------------------------------------------------------------
-- order_items
-- ----------------------------------------------------------------------------
-- FK support on order_id is already covered by the UNIQUE(order_id, product_id)
-- constraint's backing index (order_id is the leading column) — no duplicate.
--
-- Product performance: "top products by units/revenue", "products never
-- ordered" (anti-join on product_id).
CREATE INDEX IF NOT EXISTS idx_order_items_product_id
    ON app.order_items (product_id);

-- ----------------------------------------------------------------------------
-- payments
-- ----------------------------------------------------------------------------
-- FK support + "all payment attempts for an order" in attempt order.
CREATE INDEX IF NOT EXISTS idx_payments_order_id
    ON app.payments (order_id, attempted_at);

-- Payment analysis by status ("failed payments", "successful totals").
CREATE INDEX IF NOT EXISTS idx_payments_status
    ON app.payments (status);

-- Method mix analysis ("revenue by payment method").
CREATE INDEX IF NOT EXISTS idx_payments_method
    ON app.payments (method)
    WHERE status = 'successful';

-- INTEGRITY via unique index (documented — not a duplicate of 05):
-- at most ONE successful (or pending) payment per order. A refunded payment
-- is a completed attempt and does not block a new attempt; failed attempts
-- never block retries.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_open_per_order
    ON app.payments (order_id)
    WHERE status IN ('pending', 'successful');

-- Lookup of gateway references (support/reconciliation).
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_transaction_ref
    ON app.payments (transaction_ref)
    WHERE transaction_ref IS NOT NULL;

-- ----------------------------------------------------------------------------
-- inventory
-- ----------------------------------------------------------------------------
-- product_id UNIQUE constraint already covers the FK — no extra index.
-- Low-stock report: products below reorder level. Partial because the
-- predicate is the report's WHERE clause.
CREATE INDEX IF NOT EXISTS idx_inventory_low_stock
    ON app.inventory (product_id)
    WHERE quantity_on_hand < reorder_level;

-- ----------------------------------------------------------------------------
-- inventory_movements
-- ----------------------------------------------------------------------------
-- FK support + "movement history for a product".
CREATE INDEX IF NOT EXISTS idx_inventory_movements_product
    ON app.inventory_movements (product_id, movement_date);

-- FK support + "what stock changed because of this order".
CREATE INDEX IF NOT EXISTS idx_inventory_movements_order
    ON app.inventory_movements (order_id)
    WHERE order_id IS NOT NULL;

-- Time-series of stock events by type.
CREATE INDEX IF NOT EXISTS idx_inventory_movements_type_date
    ON app.inventory_movements (movement_type, movement_date);

COMMIT;
