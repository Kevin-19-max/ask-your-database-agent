-- ============================================================================
-- 05_create_constraints.sql
-- Ask Your Database Agent — Additional constraints (post-table phase)
--
-- SCOPE
--   Only constraints that could NOT be declared inline in
--   03_create_tables.sql belong here:
--     * constraints that reference objects created later in the script order
--       (none needed — all FKs were resolvable at table creation), and
--     * intra-table rules added as a separate migration step.
--   Cross-table invariants are intentionally NOT implemented as CHECK
--   constraints — PostgreSQL CHECK constraints must be immutable and cannot
--   query other tables. They are documented below as application-level rules.
--
-- EXECUTION
--   psql -U postgres -d ask_your_database -f 05_create_constraints.sql
-- ============================================================================

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE app_owner;
SET LOCAL search_path = pg_catalog, app;

-- ----------------------------------------------------------------------------
-- Temporal sanity (intra-row, safe as CHECK)
-- ----------------------------------------------------------------------------
-- updated_at should never precede created_at on tables carrying both columns.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.customers'::regclass AND conname = 'customers_updated_after_created') THEN
        ALTER TABLE app.customers ADD CONSTRAINT customers_updated_after_created
            CHECK (updated_at >= created_at);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.products'::regclass AND conname = 'products_updated_after_created') THEN
        ALTER TABLE app.products ADD CONSTRAINT products_updated_after_created
            CHECK (updated_at >= created_at);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.orders'::regclass AND conname = 'orders_updated_after_created') THEN
        ALTER TABLE app.orders ADD CONSTRAINT orders_updated_after_created
            CHECK (updated_at >= created_at);
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- Order status lifecycle (intra-row where possible)
-- ----------------------------------------------------------------------------
-- An order in a terminal state must carry a non-zero total... EXCEPT cancelled
-- orders which may be zero only before items are added. Enforced instead by
-- application rule AR-3 below — kept here as a non-enforced documentation note.

-- ----------------------------------------------------------------------------
-- CROSS-TABLE RULES — enforced by the APPLICATION / TRANSACTIONS, not the DB
-- ----------------------------------------------------------------------------
-- AR-1  orders.total_amount must equal SUM(order_items.quantity * unit_price)
--       of its items. Checked in the same transaction that writes items.
--       Verification query:
--         SELECT o.order_id
--         FROM orders o
--         JOIN order_items oi ON oi.order_id = o.order_id
--         GROUP BY o.order_id, o.total_amount
--         HAVING o.total_amount <> SUM(oi.quantity * oi.unit_price);
--
-- AR-2  At most one pending/successful payment per order — ENFORCED in the
--       database by the partial unique index uq_payments_one_open_per_order
--       (script 04). Payment status transitions to 'refunded' are allowed
--       and free the order for a new attempt.
--
-- AR-3  An order may transition to 'completed' only if it has at least one
--       successful payment OR method 'cod'. Enforced in the order service.
--
-- AR-4  A 'sale' inventory_movement must reference an order_id and its
--       quantity_change must be negative; 'restock' must be positive.
--       Partially checkable intra-row: sign vs order_id correlation is
--       cross-table (order status), so enforced by the inventory service.
--       Intra-row portion enforced below.
--
-- AR-5  inventory.quantity_on_hand must equal the running sum of
--       inventory_movements.quantity_change for the product. Verified by
--       the reconciliation query in QUERY_EXAMPLES.md, not by a CHECK.
-- ----------------------------------------------------------------------------

-- Intra-row portion of AR-4: sale movements reference an order.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.inventory_movements'::regclass AND conname = 'inv_mov_sale_has_order') THEN
        ALTER TABLE app.inventory_movements ADD CONSTRAINT inv_mov_sale_has_order
            CHECK (movement_type <> 'sale' OR order_id IS NOT NULL);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.inventory_movements'::regclass AND conname = 'inv_mov_sale_negative') THEN
        ALTER TABLE app.inventory_movements ADD CONSTRAINT inv_mov_sale_negative
            CHECK (movement_type <> 'sale' OR quantity_change < 0);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'app.inventory_movements'::regclass AND conname = 'inv_mov_restock_positive') THEN
        ALTER TABLE app.inventory_movements ADD CONSTRAINT inv_mov_restock_positive
            CHECK (movement_type <> 'restock' OR quantity_change > 0);
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- DELIBERATELY NOT CREATED (avoid duplicates):
--   * All FKs, PKs, UNIQUE and NOT NULL — already inline in script 03.
--   * One-open-payment-per-order — implemented as uq_payments_one_open_per_order
--     in script 04 (a unique index, the correct tool for a partial invariant).
-- ----------------------------------------------------------------------------

COMMIT;
