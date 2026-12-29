-- ============================================================================
-- 01_create_database.sql
-- Ask Your Database Agent — Database creation
--
-- PURPOSE
--   Creates the `ask_your_database` database and the non-login owner role
--   `app_owner` that owns the e-commerce TARGET FIXTURE schema, not application persistence.
--
-- EXECUTION REQUIREMENTS
--   * Run as a superuser (or a role with CREATEDB + CREATEROLE), e.g. `postgres`.
--   * Connect to the maintenance database first:
--         psql -U postgres -d postgres -f 01_create_database.sql
--   * CREATE DATABASE cannot run inside a transaction block — this script is
--     NOT wrapped in BEGIN/COMMIT on purpose.
--   * This script is idempotent and non-destructive: it never drops the
--     database. If the database already exists it simply skips creation.
--
-- PRIVILEGE MODEL
--   app_owner   : NOLOGIN group role, owns the database and schema `app`.
--                 Schema DDL is executed by a superuser SET ROLE app_owner,
--                 so no human or service logs in as the owner.
--   ai_readonly / ai_target_writer: target fixture credential groups in 07.
--   MCP uses backend-selected credentials by workspace role (FR-107).
-- ============================================================================

\set ON_ERROR_STOP on
-- ----------------------------------------------------------------------------
-- 1. Owner role (cluster-level object, must exist before the database)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_owner') THEN
        CREATE ROLE app_owner
            NOLOGIN
            NOSUPERUSER
            NOCREATEDB
            NOCREATEROLE
            NOREPLICATION
            NOBYPASSRLS;
        COMMENT ON ROLE app_owner IS
            'Non-login owner of ask_your_database and the app schema. '
            'Used only via SET ROLE by administrators running migrations.';
    END IF;
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'app_owner' AND
        (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolcanlogin)) THEN
        RAISE EXCEPTION 'Existing app_owner has unsafe attributes; administrator review required';
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 2. Database (idempotent — CREATE DATABASE has no IF NOT EXISTS)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'ask_your_database') THEN
        -- dblink-free trick: PERFORM cannot run CREATE DATABASE inside DO,
        -- so fall through to the plain statement below guarded by \gexec.
        RAISE NOTICE 'Creating database ask_your_database';
    END IF;
END;
$$;

-- \gexec runs the SELECT result as SQL only when the row exists.
SELECT 'CREATE DATABASE ask_your_database
          WITH OWNER = app_owner
               ENCODING = ''UTF8''
               LC_COLLATE = ''C''
               LC_CTYPE = ''C''
               TEMPLATE = template0
               CONNECTION LIMIT = -1'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'ask_your_database')
\gexec

COMMENT ON DATABASE ask_your_database IS
    'Ask Your Database Agent — e-commerce analytics database. '
    'Target fixture objects live in app; application persistence is in ask_your_database_agent.';

-- ----------------------------------------------------------------------------
-- 3. Database-level hardening (run against the new database OR rely on
--    script 02 which repeats schema-level grants). Revoke the default PUBLIC
--    connect privilege so only explicitly granted roles can connect.
-- ----------------------------------------------------------------------------
SELECT format('REVOKE ALL ON DATABASE ask_your_database FROM PUBLIC')
WHERE EXISTS (SELECT 1 FROM pg_database WHERE datname = 'ask_your_database')
\gexec

GRANT CONNECT ON DATABASE ask_your_database TO app_owner;

-- ============================================================================
-- NEXT STEPS (run against the NEW database, e.g. -d ask_your_database):
--   02_create_schema.sql        – schema + ownership
--   03_create_tables.sql        – tables
--   04_create_indexes.sql       – indexes
--   05_create_constraints.sql   – deferred/additional constraints
--   06_seed_data.sql            – development seed data (non-production)
--   07_create_readonly_role.sql – ai_readonly role for the agent
-- ============================================================================
