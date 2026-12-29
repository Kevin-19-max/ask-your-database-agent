-- Run only against ask_your_database_agent after 08, using psql as administrator.
-- Encrypted BYTEA values are versioned authenticated-encryption envelopes supplied
-- by the backend (key identifier, nonce, ciphertext, tag); keys live externally.
-- SQL cannot establish that ciphertext is authentic or that a hash is adaptive.
\set ON_ERROR_STOP on
SELECT current_database() = 'ask_your_database_agent' AS correct_database \gset
\if :correct_database
\else
    \quit 1
\endif
BEGIN;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SET LOCAL ROLE ayda_owner;
CREATE SCHEMA IF NOT EXISTS application AUTHORIZATION ayda_owner;
REVOKE ALL ON SCHEMA application FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA application REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA application REVOKE ALL ON SEQUENCES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

CREATE TABLE IF NOT EXISTS application.users (
    user_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sign_in_identifier text NOT NULL CHECK (btrim(sign_in_identifier) <> ''),
    password_hash text NOT NULL CHECK (password_hash LIKE '$argon2id$%' OR password_hash LIKE '$2b$%'),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_sign_in_unique ON application.users (lower(sign_in_identifier));
CREATE TABLE IF NOT EXISTS application.workspaces (
    workspace_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (btrim(name) <> ''),
    owner_id bigint NOT NULL REFERENCES application.users ON DELETE RESTRICT,
    state text NOT NULL DEFAULT 'pending_connection' CHECK (state IN ('pending_connection', 'active')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, owner_id)
);
CREATE INDEX IF NOT EXISTS workspaces_owner ON application.workspaces (owner_id);
CREATE TABLE IF NOT EXISTS application.memberships (
    workspace_id bigint NOT NULL REFERENCES application.workspaces ON DELETE RESTRICT,
    user_id bigint NOT NULL REFERENCES application.users ON DELETE RESTRICT,
    role text NOT NULL CHECK (role IN ('owner', 'regular_user')),
    state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'removed')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    removed_at timestamptz,
    PRIMARY KEY (workspace_id, user_id),
    CHECK ((state = 'active' AND removed_at IS NULL) OR (state = 'removed' AND removed_at IS NOT NULL AND removed_at >= joined_at)),
    CHECK (role <> 'owner' OR state = 'active')
);
CREATE INDEX IF NOT EXISTS memberships_user ON application.memberships (user_id, state);
CREATE UNIQUE INDEX IF NOT EXISTS memberships_one_owner ON application.memberships (workspace_id) WHERE role = 'owner';

CREATE TABLE IF NOT EXISTS application.database_connections (
    workspace_id bigint PRIMARY KEY REFERENCES application.workspaces ON DELETE RESTRICT,
    configuration_version bigint NOT NULL DEFAULT 1 CHECK (configuration_version > 0),
    host text NOT NULL CHECK (btrim(host) <> ''),
    port integer NOT NULL CHECK (port BETWEEN 1 AND 65535),
    database_name text NOT NULL CHECK (btrim(database_name) <> ''),
    owner_username text NOT NULL CHECK (btrim(owner_username) <> ''),
    owner_password_encrypted bytea NOT NULL CHECK (octet_length(owner_password_encrypted) > 0),
    readonly_username text CHECK (btrim(readonly_username) <> ''),
    readonly_password_encrypted bytea CHECK (octet_length(readonly_password_encrypted) > 0),
    fallback_opt_in boolean NOT NULL DEFAULT false,
    status text NOT NULL CHECK (status IN ('not_configured','testing','connected','failed','unavailable')),
    last_checked_at timestamptz,
    error_code text,
    CHECK ((readonly_username IS NULL) = (readonly_password_encrypted IS NULL)),
    CHECK (NOT fallback_opt_in OR readonly_username IS NULL)
);
CREATE TABLE IF NOT EXISTS application.invitations (
    invitation_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workspace_id bigint NOT NULL REFERENCES application.workspaces ON DELETE RESTRICT,
    key_hash bytea NOT NULL UNIQUE CHECK (octet_length(key_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS invitations_one_active ON application.invitations (workspace_id) WHERE active;
CREATE INDEX IF NOT EXISTS invitations_workspace ON application.invitations (workspace_id);
CREATE TABLE IF NOT EXISTS application.access_requests (
    access_request_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workspace_id bigint NOT NULL REFERENCES application.workspaces ON DELETE RESTRICT,
    user_id bigint NOT NULL REFERENCES application.users ON DELETE RESTRICT,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    requested_at timestamptz NOT NULL DEFAULT now(),
    decided_at timestamptz,
    decider_id bigint,
    FOREIGN KEY (workspace_id, decider_id) REFERENCES application.workspaces (workspace_id, owner_id) ON DELETE RESTRICT,
    CHECK ((status = 'pending' AND decided_at IS NULL AND decider_id IS NULL) OR
           (status <> 'pending' AND decided_at IS NOT NULL AND decided_at >= requested_at AND decider_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS requests_one_pending ON application.access_requests (workspace_id, user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS requests_user ON application.access_requests (user_id, requested_at DESC);
CREATE INDEX IF NOT EXISTS requests_workspace ON application.access_requests (workspace_id, status, requested_at DESC);
CREATE TABLE IF NOT EXISTS application.query_records (
    query_record_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    request_id uuid NOT NULL UNIQUE,
    workspace_id bigint NOT NULL,
    user_id bigint NOT NULL,
    question_encrypted bytea NOT NULL CHECK (octet_length(question_encrypted) > 0),
    sql_encrypted bytea CHECK (octet_length(sql_encrypted) > 0),
    operation text CHECK (operation IN ('select','insert','update','delete')),
    status text NOT NULL DEFAULT 'in_progress' CHECK (status IN
        ('in_progress','awaiting_confirmation','cancelled','expired','succeeded','not_generated','blocked','denied','failed','timed_out','outcome_unknown')),
    error_code text,
    submitted_at timestamptz NOT NULL DEFAULT now(),
    execution_started_at timestamptz,
    execution_finished_at timestamptz,
    duration_ms bigint CHECK (duration_ms >= 0),
    FOREIGN KEY (workspace_id, user_id) REFERENCES application.memberships ON DELETE RESTRICT,
    UNIQUE (workspace_id, query_record_id, user_id),
    CHECK (execution_started_at IS NULL OR execution_started_at >= submitted_at),
    CHECK (execution_finished_at IS NULL OR (execution_started_at IS NOT NULL AND execution_finished_at >= execution_started_at))
);
CREATE INDEX IF NOT EXISTS history_workspace ON application.query_records (workspace_id, submitted_at DESC, query_record_id DESC);
CREATE INDEX IF NOT EXISTS history_requester ON application.query_records (workspace_id, user_id, submitted_at DESC, query_record_id DESC);
CREATE INDEX IF NOT EXISTS history_user ON application.query_records (user_id);
CREATE TABLE IF NOT EXISTS application.query_results (
    query_record_id bigint PRIMARY KEY REFERENCES application.query_records ON DELETE RESTRICT,
    result_encrypted bytea NOT NULL CHECK (octet_length(result_encrypted) > 0),
    row_count bigint NOT NULL CHECK (row_count >= 0),
    stored_bytes bigint NOT NULL CHECK (stored_bytes >= 0),
    truncated boolean NOT NULL,
    truncation_reason text CHECK (truncation_reason IN ('row_limit','byte_limit','both')),
    CHECK (truncated = (truncation_reason IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS application.write_confirmations (
    confirmation_id uuid PRIMARY KEY,
    query_record_id bigint NOT NULL UNIQUE,
    workspace_id bigint NOT NULL,
    owner_id bigint NOT NULL,
    configuration_version bigint NOT NULL CHECK (configuration_version > 0),
    statement_encrypted bytea NOT NULL CHECK (octet_length(statement_encrypted) > 0),
    operation text NOT NULL CHECK (operation IN ('insert','update','delete')),
    target_table_encrypted bytea NOT NULL CHECK (octet_length(target_table_encrypted) > 0),
    previewed_count bigint NOT NULL CHECK (previewed_count >= 0),
    sample_encrypted bytea CHECK (octet_length(sample_encrypted) > 0),
    bulk boolean NOT NULL,
    bulk_confirmed_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending','confirmed','cancelled','expired')),
    decided_at timestamptz,
    FOREIGN KEY (workspace_id, owner_id) REFERENCES application.workspaces (workspace_id, owner_id) ON DELETE RESTRICT,
    FOREIGN KEY (workspace_id, query_record_id, owner_id) REFERENCES application.query_records (workspace_id, query_record_id, user_id) ON DELETE RESTRICT,
    CHECK (expires_at > created_at),
    CHECK ((decision = 'pending' AND decided_at IS NULL) OR (decision <> 'pending' AND decided_at IS NOT NULL AND decided_at >= created_at)),
    CHECK (decision <> 'confirmed' OR (decided_at < expires_at AND (NOT bulk OR bulk_confirmed_at IS NOT NULL))),
    CHECK (bulk_confirmed_at IS NULL OR (bulk AND bulk_confirmed_at >= created_at AND bulk_confirmed_at < expires_at)),
    CHECK (decision = 'pending' OR sample_encrypted IS NULL)
);
CREATE INDEX IF NOT EXISTS confirmations_workspace ON application.write_confirmations (workspace_id, owner_id);
CREATE INDEX IF NOT EXISTS confirmations_expiry ON application.write_confirmations (expires_at) WHERE decision = 'pending';
CREATE TABLE IF NOT EXISTS application.audit_events (
    audit_event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id bigint REFERENCES application.users ON DELETE RESTRICT,
    workspace_id bigint REFERENCES application.workspaces ON DELETE RESTRICT,
    event_type text NOT NULL CHECK (btrim(event_type) <> ''),
    occurred_at timestamptz NOT NULL DEFAULT now(),
    correlation_id uuid NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_workspace ON application.audit_events (workspace_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS audit_actor ON application.audit_events (actor_id, occurred_at DESC);

-- Owner membership is created atomically and cannot be removed or demoted.
CREATE OR REPLACE FUNCTION application.guard_workspace() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF TG_OP = 'UPDATE' THEN
        IF NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.workspace_id <> OLD.workspace_id THEN
            RAISE EXCEPTION 'Workspace identity and ownership are immutable';
        END IF;
    ELSE
        INSERT INTO application.memberships (workspace_id, user_id, role) VALUES (NEW.workspace_id, NEW.owner_id, 'owner');
    END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER workspace_owner_immutable BEFORE UPDATE ON application.workspaces FOR EACH ROW EXECUTE FUNCTION application.guard_workspace();
CREATE OR REPLACE TRIGGER workspace_owner_membership AFTER INSERT ON application.workspaces FOR EACH ROW EXECUTE FUNCTION application.guard_workspace();
CREATE OR REPLACE FUNCTION application.guard_membership() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE expected_owner bigint;
BEGIN
    IF TG_OP <> 'INSERT' THEN
        IF OLD.role = 'owner' THEN RAISE EXCEPTION 'Owner membership is immutable'; END IF;
        IF TG_OP = 'UPDATE' AND (NEW.workspace_id <> OLD.workspace_id OR NEW.user_id <> OLD.user_id OR NEW.role <> OLD.role) THEN
            RAISE EXCEPTION 'Membership identity and role are immutable';
        END IF;
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    SELECT owner_id INTO expected_owner FROM application.workspaces WHERE workspace_id = NEW.workspace_id;
    IF (NEW.role = 'owner') IS DISTINCT FROM (NEW.user_id = expected_owner) THEN RAISE EXCEPTION 'Membership role does not match workspace owner'; END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER membership_guard BEFORE INSERT OR UPDATE OR DELETE ON application.memberships FOR EACH ROW EXECUTE FUNCTION application.guard_membership();
-- Every connection edit invalidates old confirmation versions. Adding/removing
-- or replacing read-only credentials resets fallback; no automatic fallback exists.
CREATE OR REPLACE FUNCTION application.guard_connection() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF NEW.workspace_id <> OLD.workspace_id THEN RAISE EXCEPTION 'Connection workspace is immutable'; END IF;
    IF ROW(NEW.host,NEW.port,NEW.database_name,NEW.owner_username,NEW.owner_password_encrypted,NEW.readonly_username,NEW.readonly_password_encrypted,NEW.fallback_opt_in)
       IS DISTINCT FROM ROW(OLD.host,OLD.port,OLD.database_name,OLD.owner_username,OLD.owner_password_encrypted,OLD.readonly_username,OLD.readonly_password_encrypted,OLD.fallback_opt_in) THEN
        NEW.configuration_version := OLD.configuration_version + 1;
    ELSE NEW.configuration_version := OLD.configuration_version;
    END IF;
    IF ROW(NEW.readonly_username,NEW.readonly_password_encrypted) IS DISTINCT FROM ROW(OLD.readonly_username,OLD.readonly_password_encrypted) THEN NEW.fallback_opt_in := false; END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER connection_guard BEFORE UPDATE ON application.database_connections FOR EACH ROW EXECUTE FUNCTION application.guard_connection();
CREATE OR REPLACE FUNCTION application.guard_request() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF OLD.status <> 'pending' OR NEW.workspace_id <> OLD.workspace_id OR NEW.user_id <> OLD.user_id OR NEW.requested_at <> OLD.requested_at THEN RAISE EXCEPTION 'Access request is immutable after decision'; END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER request_guard BEFORE UPDATE ON application.access_requests FOR EACH ROW EXECUTE FUNCTION application.guard_request();
CREATE OR REPLACE FUNCTION application.guard_confirmation() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    IF OLD.decision <> 'pending' THEN RAISE EXCEPTION 'Confirmation already consumed'; END IF;
    IF (to_jsonb(NEW) - ARRAY['decision','decided_at','sample_encrypted','bulk_confirmed_at']) IS DISTINCT FROM
       (to_jsonb(OLD) - ARRAY['decision','decided_at','sample_encrypted','bulk_confirmed_at']) THEN RAISE EXCEPTION 'Confirmation binding is immutable'; END IF;
    IF NEW.decision = 'confirmed' THEN
        IF clock_timestamp() >= OLD.expires_at THEN RAISE EXCEPTION 'Confirmation expired'; END IF;
        PERFORM 1 FROM application.database_connections WHERE workspace_id = OLD.workspace_id AND configuration_version = OLD.configuration_version FOR SHARE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Connection configuration changed'; END IF;
    END IF;
    IF NEW.decision <> 'pending' THEN NEW.sample_encrypted := NULL; END IF;
    RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER confirmation_guard BEFORE UPDATE ON application.write_confirmations FOR EACH ROW EXECUTE FUNCTION application.guard_confirmation();

-- Service roles are not end-user roles. Backend RBAC must scope every access;
-- no client-controlled session variable is treated as a trustworthy identity.
GRANT USAGE ON SCHEMA application TO ayda_backend, ayda_auditor;
GRANT SELECT, INSERT, UPDATE ON application.users, application.workspaces, application.memberships,
    application.database_connections, application.invitations, application.access_requests,
    application.query_records, application.query_results, application.write_confirmations TO ayda_backend;
GRANT INSERT ON application.audit_events TO ayda_backend;
GRANT SELECT ON application.audit_events TO ayda_auditor;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA application TO ayda_backend;
REVOKE ALL ON ALL TABLES IN SCHEMA application FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA application FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA application FROM PUBLIC;
COMMIT;
