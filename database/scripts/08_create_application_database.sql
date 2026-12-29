-- Application persistence is separate from the e-commerce target fixture.
-- Run with psql against postgres as a provisioning administrator, not a service.
\set ON_ERROR_STOP on
DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'ayda_owner') THEN
        CREATE ROLE ayda_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'ayda_backend') THEN
        CREATE ROLE ayda_backend NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'ayda_auditor') THEN
        CREATE ROLE ayda_auditor NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    END IF;
    IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname IN ('ayda_owner','ayda_backend','ayda_auditor') AND
        (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolcanlogin)) OR
       EXISTS (SELECT FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid = m.member WHERE r.rolname IN ('ayda_owner','ayda_backend','ayda_auditor')) THEN
        RAISE EXCEPTION 'Application group roles have unsafe attributes or memberships; administrator review required';
    END IF;
END $$;
SELECT 'CREATE DATABASE ask_your_database_agent OWNER ayda_owner'
WHERE NOT EXISTS (SELECT FROM pg_catalog.pg_database WHERE datname = 'ask_your_database_agent')
\gexec
REVOKE ALL ON DATABASE ask_your_database_agent FROM PUBLIC;
GRANT CONNECT ON DATABASE ask_your_database_agent TO ayda_backend, ayda_auditor;
COMMENT ON DATABASE ask_your_database_agent IS 'Application accounts, workspace authorization and encrypted history; never a target for generated SQL.';
