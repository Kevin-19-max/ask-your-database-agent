-- ============================================================================
-- 02_create_schema.sql
-- Ask Your Database Agent — Application schema
--
-- PURPOSE
--   Creates `app` for target test fixtures only. Application persistence is
--   separate (08/09). This limits the fixture surface and makes MCP schema
--   discovery deterministic (a single, documented schema to introspect), and
--   simplifies privilege management.
--
-- EXECUTION REQUIREMENTS
--   * Run while connected to ask_your_database:
--         psql -U postgres -d ask_your_database -f 02_create_schema.sql
--   * Run as a superuser or as a member of app_owner.
-- ============================================================================

\set ON_ERROR_STOP on
BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Remove default PUBLIC surface
-- ----------------------------------------------------------------------------
-- PostgreSQL 15+ already revokes CREATE ON SCHEMA public FROM PUBLIC, but we
-- make it explicit for older versions and documentation value.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM app_owner;

-- ----------------------------------------------------------------------------
-- 2. Application schema owned by app_owner
-- ----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS app AUTHORIZATION app_owner;
ALTER SCHEMA app OWNER TO app_owner;

COMMENT ON SCHEMA app IS
    'Target test fixture only; not application persistence. Contains the e-commerce '
    'domain: customers, categories, products, orders, order_items, payments, '
    'inventory, inventory_movements.';

-- ----------------------------------------------------------------------------
-- 3. search_path guidance
-- ----------------------------------------------------------------------------
-- Keep `public` reachable for extensions but ensure unqualified names inside
-- migrations resolve to `app`. Owners/migration runners should use:
--     SET search_path = app, public;
-- The ai_readonly role gets its own search_path in script 07.
ALTER DATABASE ask_your_database SET search_path = pg_catalog, app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA app REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA app REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- ----------------------------------------------------------------------------
-- 4. Schema access
-- ----------------------------------------------------------------------------
-- No schema-level grants are given to other roles here. SELECT/usage for the
-- AI agent is granted explicitly in 07_create_readonly_role.sql after the
-- tables exist, and default privileges are configured so FUTURE tables in
-- this schema are read-only for it automatically.

COMMIT;
