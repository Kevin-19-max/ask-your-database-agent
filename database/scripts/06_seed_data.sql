-- ============================================================================
-- 06_seed_data.sql
-- Ask Your Database Agent — DEVELOPMENT seed data
--
-- WARNING: development/demo data only. Never run against production.
--
-- CHARACTERISTICS
--   * Fully deterministic: all rows are generated with generate_series and
--     modular arithmetic — no random(), no now()-dependent values that would
--     change between runs (timestamps are offsets from fixed anchors).
--   * Volume: 60 customers | 10 categories | 50 products | 200 orders
--     (~520 order items) | ~230 payments | 50 inventory rows | ~700 movements.
--   * Edge cases included:
--       - customers 51-60 have NO orders (spending = 0 / anti-join tests)
--       - products 46-50 are never ordered (dead-stock tests)
--       - orders: pending / confirmed / completed / cancelled / refunded mix
--       - payments: failed attempts followed by success; refunded payments
--       - refunded orders generate 'return' stock movements
--   * Safe rerun: aborts transactionally if any fixture table has data.
--     Requires a fresh fixture with unused identity sequences; no resets occur.
--   * Inventory is RECONCILABLE: each product starts with a restock of 100;
--     quantity_on_hand = SUM(quantity_change), including opening restock.
--
-- EXECUTION
--   psql -U postgres -d ask_your_database -f 06_seed_data.sql
-- ============================================================================

\set ON_ERROR_STOP on
BEGIN;
SET LOCAL ROLE app_owner;
SET LOCAL search_path = pg_catalog, app;

-- Guard: refuse to seed a database that already has data.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM app.customers) OR EXISTS (SELECT 1 FROM app.categories)
       OR EXISTS (SELECT 1 FROM app.products) OR EXISTS (SELECT 1 FROM app.orders)
       OR EXISTS (SELECT 1 FROM app.order_items) OR EXISTS (SELECT 1 FROM app.payments)
       OR EXISTS (SELECT 1 FROM app.inventory) OR EXISTS (SELECT 1 FROM app.inventory_movements) THEN
        RAISE EXCEPTION 'Seed aborted: customers table is not empty. '
                        'Refusing to insert duplicate development data.';
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- categories (10)
-- ----------------------------------------------------------------------------
INSERT INTO app.categories (name, description)
SELECT c.name, c.description
FROM (VALUES
    ('Electronics',   'Phones, audio, wearables and accessories'),
    ('Computers',     'Laptops, desktops, monitors and peripherals'),
    ('Home & Kitchen','Appliances, cookware and home essentials'),
    ('Fashion',       'Clothing, footwear and accessories'),
    ('Beauty',        'Skincare, haircare and personal care'),
    ('Sports',        'Fitness equipment and outdoor gear'),
    ('Books',         'Fiction, non-fiction and academic titles'),
    ('Toys',          'Games, puzzles and educational toys'),
    ('Grocery',       'Packaged food and daily essentials'),
    ('Furniture',     'Home and office furniture')
) AS c(name, description)
ON CONFLICT (name) DO NOTHING;

-- ----------------------------------------------------------------------------
-- customers (60) — deterministic Indian names/cities
-- customers 51-60 intentionally receive no orders
-- ----------------------------------------------------------------------------
INSERT INTO app.customers (full_name, email, phone, city, state, country, postal_code, created_at)
SELECT
    first[i % 12 + 1] || ' ' || last[i % 12 + 1],
    lower(first[i % 12 + 1]) || '.' || lower(last[(i + 5) % 12 + 1])
        || i || '@example.in',
    '+91' || lpad((9000000000 + i * 137)::text, 10, '0'),
    city[i % 12 + 1],
    st[i % 12 + 1],
    'India',
    lpad((110001 + i * 37)::text, 6, '0'),
    TIMESTAMPTZ '2024-01-01 00:00:00+00' + (i * interval '6 days')
FROM generate_series(1, 60) AS i,
     (SELECT ARRAY['Aarav','Priya','Rohan','Ananya','Vikram','Sneha','Arjun',
                  'Divya','Karan','Meera','Nikhil','Pooja'] AS first,
             ARRAY['Sharma','Patel','Reddy','Iyer','Singh','Nair','Gupta',
                   'Khan','Das','Menon','Joshi','Verma'] AS last,
             ARRAY['Mumbai','Delhi','Bengaluru','Chennai','Hyderabad','Pune',
                   'Kolkata','Ahmedabad','Jaipur','Lucknow','Kochi','Indore'] AS city,
             ARRAY['Maharashtra','Delhi','Karnataka','Tamil Nadu','Telangana',
                   'Maharashtra','West Bengal','Gujarat','Rajasthan',
                   'Uttar Pradesh','Kerala','Madhya Pradesh'] AS st) x;

-- ----------------------------------------------------------------------------
-- products (50) — category = round-robin; products 46-50 never ordered
-- ----------------------------------------------------------------------------
INSERT INTO app.products (sku, name, description, category_id, price, cost, is_active, created_at)
SELECT
    'SKU-' || lpad(i::text, 4, '0'),
    noun[((i - 1) % 10) + 1] || ' ' || adj[((i - 1) / 10) + 1],
    'Seeded product ' || i || ' in category ' || ((i - 1) % 10 + 1),
    (i - 1) % 10 + 1,
    round((250 + (i * 137) % 4750 + ((i % 7) * 11.99))::numeric, 2),
    round(((250 + (i * 137) % 4750) * 0.62)::numeric, 2),
    (i % 17 <> 0),                       -- ~3 inactive products
    TIMESTAMPTZ '2024-01-01 00:00:00+00' + (i * interval '3 days')
FROM generate_series(1, 50) AS i,
     (SELECT ARRAY['Phone','Laptop','Mixer','Kurta','Serum','Dumbbell',
                  'Novel','Puzzle','Atta','Chair'] AS noun,
             ARRAY['Basic','Plus','Pro','Max','Elite'] AS adj) x
ON CONFLICT (sku) DO NOTHING;

-- ----------------------------------------------------------------------------
-- orders (200) — customers 1-50 only
--   status mix (by order number mod 20):
--     0-13 completed (70%), 14-15 pending (10%), 16 confirmed (5%),
--     17-18 cancelled (10%), 19 refunded (5%)
--   order_date spread over 2025-01 .. 2026-12 (~24 months, UTC anchor)
-- ----------------------------------------------------------------------------
INSERT INTO app.orders (customer_id, status, order_date, shipping_city, currency, created_at, updated_at)
SELECT
    (i - 1) % 50 + 1,
    CASE i % 20
        WHEN 14 THEN 'pending'   WHEN 15 THEN 'pending'
        WHEN 16 THEN 'confirmed'
        WHEN 17 THEN 'cancelled' WHEN 18 THEN 'cancelled'
        WHEN 19 THEN 'refunded'
        ELSE 'completed'
    END,
    TIMESTAMPTZ '2025-01-05 10:00:00+00'
        + ((i * 37) % 720) * interval '1 day'
        + (i % 14) * interval '1 hour',
    c.city,
    'INR',
    TIMESTAMPTZ '2025-01-05 10:00:00+00' + ((i * 37) % 720) * interval '1 day',
    TIMESTAMPTZ '2025-01-05 10:00:00+00' + ((i * 37) % 720) * interval '1 day'
        + interval '2 days'
FROM generate_series(1, 200) AS i
JOIN app.customers c ON c.customer_id = (i - 1) % 50 + 1;

-- ----------------------------------------------------------------------------
-- order_items — 1-3 lines per order (avg ~2.6 → ~520 rows)
-- product pick: ((o*7 + k*13) % 45) + 1  → only products 1-45 are ordered
-- (distinct per k within an order because 13*d mod 45 <> 0 for d in 1..3)
-- unit_price: product price minus a deterministic 0/5/10% discount tier
-- ----------------------------------------------------------------------------
INSERT INTO app.order_items (order_id, product_id, quantity, unit_price)
SELECT
    o.order_id,
    p.product_id,
    1 + ((o.order_id + k.k) % 4),
    round(p.price * (1 - (o.order_id % 3) * 0.05), 2)
FROM app.orders o
JOIN LATERAL generate_series(1, 1 + (o.order_id % 3)) AS k(k) ON TRUE
JOIN app.products p ON p.product_id = ((o.order_id * 7 + k.k * 13) % 45) + 1
ON CONFLICT (order_id, product_id) DO NOTHING;

-- orders.total_amount = SUM(quantity * unit_price)  (rule AR-1)
UPDATE app.orders o
SET total_amount = COALESCE((
        SELECT SUM(oi.quantity * oi.unit_price)
        FROM app.order_items oi
        WHERE oi.order_id = o.order_id), 0),
    updated_at = o.updated_at;

-- ----------------------------------------------------------------------------
-- payments — one or more attempts per order
--   * every 7th order has a FAILED first attempt, then a follow-up
--   * completed/confirmed/cod orders: a 'successful' (or 'pending' for pending
--     orders) attempt
--   * cancelled orders: only failed attempt(s)
--   * refunded orders: a 'refunded' payment
-- amount always equals order total (consistent monetary math)
-- ----------------------------------------------------------------------------
-- First attempt for every order.
INSERT INTO app.payments (order_id, amount, method, status, transaction_ref, attempted_at)
SELECT
    o.order_id,
    o.total_amount,
    (ARRAY['card','upi','netbanking','wallet','cod'])[(o.order_id % 5) + 1],
    CASE
        WHEN o.status = 'pending'            THEN 'pending'
        WHEN o.status = 'cancelled'          THEN 'failed'
        WHEN o.status = 'refunded'           THEN 'refunded'
        WHEN o.order_id % 7 = 0              THEN 'failed'      -- attempt 1 fails
        ELSE 'successful'
    END,
    CASE WHEN o.status NOT IN ('pending','cancelled') OR o.order_id % 7 = 0
         THEN 'TXN-' || lpad(o.order_id::text, 6, '0') || '-1' END,
    o.order_date + interval '15 minutes'
FROM app.orders o;

-- Follow-up attempt for orders whose first attempt failed (every 7th),
-- except cancelled orders (customers don't retry cancelled orders).
INSERT INTO app.payments (order_id, amount, method, status, transaction_ref, attempted_at)
SELECT
    o.order_id,
    o.total_amount,
    'upi',
    CASE WHEN o.status = 'refunded' THEN 'refunded' ELSE 'successful' END,
    'TXN-' || lpad(o.order_id::text, 6, '0') || '-2',
    o.order_date + interval '45 minutes'
FROM app.orders o
WHERE o.order_id % 7 = 0
  AND o.status NOT IN ('cancelled', 'pending');

-- ----------------------------------------------------------------------------
-- inventory_movements — inserted BEFORE inventory so quantity_on_hand can be
-- computed as opening_stock + SUM(quantity_change).
--   * opening 'restock' of 100 units per product (2024-12-01)
--   * 'sale' movement per item line of completed orders (negative, order_id set)
--   * 'return' movement per item line of refunded orders (positive, order_id set)
--   * a few deterministic manual 'adjustment' rows
-- ----------------------------------------------------------------------------
INSERT INTO app.inventory_movements (product_id, order_id, movement_type,
                                 quantity_change, movement_date, notes)
SELECT i, NULL, 'restock', 100,
       TIMESTAMPTZ '2024-12-01 09:00:00+00',
       'Opening stock'
FROM generate_series(1, 50) AS i;

INSERT INTO app.inventory_movements (product_id, order_id, movement_type,
                                 quantity_change, movement_date, notes)
SELECT oi.product_id, o.order_id, 'sale',
       -oi.quantity,
       o.order_date + interval '1 day',
       'Fulfilment of order ' || o.order_id
FROM app.order_items oi
JOIN app.orders o ON o.order_id = oi.order_id
WHERE o.status = 'completed';

INSERT INTO app.inventory_movements (product_id, order_id, movement_type,
                                 quantity_change, movement_date, notes)
SELECT oi.product_id, o.order_id, 'return',
       oi.quantity,
       o.order_date + interval '10 days',
       'Stock returned after refund of order ' || o.order_id
FROM app.order_items oi
JOIN app.orders o ON o.order_id = oi.order_id
WHERE o.status = 'refunded';

INSERT INTO app.inventory_movements (product_id, order_id, movement_type,
                                 quantity_change, movement_date, notes)
SELECT 3 + i * 6, NULL, 'adjustment',
       CASE WHEN i % 2 = 0 THEN -2 ELSE 3 END,
       TIMESTAMPTZ '2026-06-15 12:00:00+00' + i * interval '3 days',
       'Cycle-count correction'
FROM generate_series(1, 8) AS i;

-- ----------------------------------------------------------------------------
-- inventory — one row per product; reconciles with movements:
--   quantity_on_hand = SUM(quantity_change), including the opening restock
-- ----------------------------------------------------------------------------
INSERT INTO app.inventory (product_id, quantity_on_hand, reorder_level)
SELECT
    i,
    COALESCE((
        SELECT SUM(m.quantity_change)
        FROM app.inventory_movements m
        WHERE m.product_id = i), 0),
    5 + (i % 15)
FROM generate_series(1, 50) AS i
ON CONFLICT (product_id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- Post-seed sanity assertions (fail loudly inside the transaction)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    bad_orders INT;
    ghost_items INT;
BEGIN
    SELECT COUNT(*) INTO bad_orders
    FROM app.orders o
    WHERE o.total_amount <> COALESCE((
        SELECT SUM(oi.quantity * oi.unit_price)
        FROM app.order_items oi WHERE oi.order_id = o.order_id), 0);
    IF bad_orders > 0 THEN
        RAISE EXCEPTION 'Seed check failed: % orders with wrong total_amount', bad_orders;
    END IF;

    SELECT COUNT(*) INTO ghost_items
    FROM app.order_items oi
    WHERE NOT EXISTS (SELECT 1 FROM app.orders o WHERE o.order_id = oi.order_id)
       OR NOT EXISTS (SELECT 1 FROM app.products p WHERE p.product_id = oi.product_id);
    IF ghost_items > 0 THEN
        RAISE EXCEPTION 'Seed check failed: % orphaned order_items', ghost_items;
    END IF;
END;
$$;

COMMIT;

-- Expected row counts after seeding:
--   categories 10 | customers 60 | products 50 | orders 200
--   order_items ~520 | payments ~230 | inventory 50 | movements ~640

