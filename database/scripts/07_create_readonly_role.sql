-- Target FIXTURE credentials only. Never grant either role application DB access.
-- Run as provisioning administrator after 01-05 against ask_your_database.
-- Roles start NOLOGIN; provision independent LOGIN credentials and membership
-- out of band. Do not pass passwords through command-line arguments or SQL logs.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'ai_readonly') THEN
        CREATE ROLE ai_readonly NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 10;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'ai_target_writer') THEN
        CREATE ROLE ai_target_writer NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 10;
    END IF;
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname IN ('ai_readonly','ai_target_writer') AND
        (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)) OR
       EXISTS (SELECT FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid = m.member WHERE r.rolname IN ('ai_readonly','ai_target_writer')) THEN
        RAISE EXCEPTION 'Existing target roles have unsafe attributes or memberships; administrator review required';
    END IF;
END $$;
-- These are defaults, not forced security boundaries. The backend must start
-- READ ONLY transactions explicitly. A dedicated login needs its own defaults.
ALTER ROLE ai_readonly SET default_transaction_read_only = on;
ALTER ROLE ai_readonly SET statement_timeout = '30s';
ALTER ROLE ai_readonly SET lock_timeout = '5s';
ALTER ROLE ai_readonly SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE ai_readonly SET search_path = pg_catalog, app;
ALTER ROLE ai_target_writer SET statement_timeout = '30s';
ALTER ROLE ai_target_writer SET lock_timeout = '5s';
ALTER ROLE ai_target_writer SET idle_in_transaction_session_timeout = '60s';
ALTER ROLE ai_target_writer SET search_path = pg_catalog, app;
REVOKE ALL ON DATABASE ask_your_database FROM PUBLIC;
GRANT CONNECT ON DATABASE ask_your_database TO ai_readonly, ai_target_writer;
REVOKE ALL ON SCHEMA app FROM PUBLIC, ai_readonly, ai_target_writer;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO ai_readonly, ai_target_writer;
REVOKE ALL ON ALL TABLES IN SCHEMA app FROM PUBLIC, ai_readonly, ai_target_writer;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA app FROM PUBLIC, ai_readonly, ai_target_writer;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC, ai_readonly, ai_target_writer;
GRANT SELECT ON ALL TABLES IN SCHEMA app TO ai_readonly;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA app TO ai_target_writer;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA app TO ai_target_writer;
-- Default privileges apply to the object CREATOR, not the migration login.
-- Script 03 transfers existing fixture tables (including dependent identity
-- sequence ownership) to app_owner; review this ownership change before rerunning.
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA app REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA app REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA app GRANT SELECT ON TABLES TO ai_readonly;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA app GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ai_target_writer;
ALTER DEFAULT PRIVILEGES FOR ROLE app_owner IN SCHEMA app GRANT USAGE ON SEQUENCES TO ai_target_writer;
COMMIT;
-- Owner confirmation, SQL allow-listing, function safety, credential validation
-- across ALL schemas, and refusal to fall back are backend obligations.
-- NOINHERIT alone does not prevent SET ROLE or privileges inherited from PUBLIC.
