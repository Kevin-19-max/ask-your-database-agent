-- SQLite application schema, version 1 (local development and automated tests only).
-- Mirrors database/scripts/09_create_application_schema.sql. PostgreSQL remains authoritative
-- for deployment; roles, grants and schema namespaces have no SQLite equivalent.
-- Applied by `python -m app.database.sqlite_migrations upgrade`, never on application startup.
-- Requires the backend connection setup: foreign_keys=ON, recursive_triggers=OFF,
-- case_sensitive_like=ON and the btrim() function registered by app.database.sqlite.

CREATE TABLE users (
    user_id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    sign_in_identifier TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT (strftime('%Y-%m-%d %H:%M:%f000', 'now')) NOT NULL,
    CHECK (btrim(sign_in_identifier) <> ''),
    CHECK (password_hash LIKE '$argon2id$%' OR password_hash LIKE '$2b$%')
);
CREATE UNIQUE INDEX users_sign_in_unique ON users (lower(sign_in_identifier));

CREATE TABLE workspaces (
    workspace_id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    owner_id BIGINT NOT NULL,
    state TEXT DEFAULT 'pending_connection' NOT NULL,
    created_at DATETIME DEFAULT (strftime('%Y-%m-%d %H:%M:%f000', 'now')) NOT NULL,
    CHECK (btrim(name) <> ''),
    CHECK (state IN ('pending_connection', 'active')),
    UNIQUE (workspace_id, owner_id),
    FOREIGN KEY(owner_id) REFERENCES users (user_id) ON DELETE RESTRICT
);
CREATE INDEX workspaces_owner ON workspaces (owner_id);

CREATE TABLE memberships (
    workspace_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    role TEXT NOT NULL,
    state TEXT DEFAULT 'active' NOT NULL,
    joined_at DATETIME DEFAULT (strftime('%Y-%m-%d %H:%M:%f000', 'now')) NOT NULL,
    removed_at DATETIME,
    PRIMARY KEY (workspace_id, user_id),
    CHECK (role IN ('owner', 'regular_user')),
    CHECK (state IN ('active', 'removed')),
    CHECK ((state = 'active' AND removed_at IS NULL) OR (state = 'removed' AND removed_at IS NOT NULL AND removed_at >= joined_at)),
    CHECK (role <> 'owner' OR state = 'active'),
    FOREIGN KEY(workspace_id) REFERENCES workspaces (workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY(user_id) REFERENCES users (user_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX memberships_one_owner ON memberships (workspace_id) WHERE role = 'owner';
CREATE INDEX memberships_user ON memberships (user_id, state);

CREATE TABLE database_connections (
    workspace_id BIGINT NOT NULL,
    configuration_version BIGINT DEFAULT 1 NOT NULL,
    host TEXT NOT NULL,
    port INTEGER NOT NULL,
    database_name TEXT NOT NULL,
    owner_username TEXT NOT NULL,
    owner_password_encrypted BLOB NOT NULL,
    readonly_username TEXT,
    readonly_password_encrypted BLOB,
    fallback_opt_in BOOLEAN DEFAULT false NOT NULL,
    status TEXT NOT NULL,
    last_checked_at DATETIME,
    error_code TEXT,
    PRIMARY KEY (workspace_id),
    CHECK (configuration_version > 0),
    CHECK (btrim(host) <> ''),
    CHECK (port BETWEEN 1 AND 65535),
    CHECK (btrim(database_name) <> ''),
    CHECK (btrim(owner_username) <> ''),
    CHECK (octet_length(owner_password_encrypted) > 0),
    CHECK (btrim(readonly_username) <> ''),
    CHECK (octet_length(readonly_password_encrypted) > 0),
    CHECK (status IN ('not_configured','testing','connected','failed','unavailable')),
    CHECK ((readonly_username IS NULL) = (readonly_password_encrypted IS NULL)),
    CHECK (NOT fallback_opt_in OR readonly_username IS NULL),
    FOREIGN KEY(workspace_id) REFERENCES workspaces (workspace_id) ON DELETE RESTRICT
);

CREATE TABLE invitations (
    invitation_id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    workspace_id BIGINT NOT NULL,
    key_hash BLOB NOT NULL,
    created_at DATETIME DEFAULT (strftime('%Y-%m-%d %H:%M:%f000', 'now')) NOT NULL,
    active BOOLEAN DEFAULT true NOT NULL,
    CHECK (octet_length(key_hash) = 32),
    FOREIGN KEY(workspace_id) REFERENCES workspaces (workspace_id) ON DELETE RESTRICT,
    UNIQUE (key_hash)
);
CREATE UNIQUE INDEX invitations_one_active ON invitations (workspace_id) WHERE active;
CREATE INDEX invitations_workspace ON invitations (workspace_id);

CREATE TABLE access_requests (
    access_request_id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    workspace_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    status TEXT DEFAULT 'pending' NOT NULL,
    requested_at DATETIME DEFAULT (strftime('%Y-%m-%d %H:%M:%f000', 'now')) NOT NULL,
    decided_at DATETIME,
    decider_id BIGINT,
    FOREIGN KEY(workspace_id, decider_id) REFERENCES workspaces (workspace_id, owner_id) ON DELETE RESTRICT,
    CHECK (status IN ('pending','approved','rejected')),
    CHECK ((status = 'pending' AND decided_at IS NULL AND decider_id IS NULL) OR (status <> 'pending' AND decided_at IS NOT NULL AND decided_at >= requested_at AND decider_id IS NOT NULL)),
    FOREIGN KEY(workspace_id) REFERENCES workspaces (workspace_id) ON DELETE RESTRICT,
    FOREIGN KEY(user_id) REFERENCES users (user_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX requests_one_pending ON access_requests (workspace_id, user_id) WHERE status = 'pending';
CREATE INDEX requests_user ON access_requests (user_id, requested_at DESC);
CREATE INDEX requests_workspace ON access_requests (workspace_id, status, requested_at DESC);

CREATE TABLE query_records (
    query_record_id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    request_id CHAR(32) NOT NULL,
    workspace_id BIGINT NOT NULL,
    user_id BIGINT NOT NULL,
    question_encrypted BLOB NOT NULL,
    sql_encrypted BLOB,
    operation TEXT,
    status TEXT DEFAULT 'in_progress' NOT NULL,
    error_code TEXT,
    submitted_at DATETIME DEFAULT (strftime('%Y-%m-%d %H:%M:%f000', 'now')) NOT NULL,
    execution_started_at DATETIME,
    execution_finished_at DATETIME,
    duration_ms BIGINT,
    FOREIGN KEY(workspace_id, user_id) REFERENCES memberships (workspace_id, user_id) ON DELETE RESTRICT,
    UNIQUE (workspace_id, query_record_id, user_id),
    CHECK (octet_length(question_encrypted) > 0),
    CHECK (octet_length(sql_encrypted) > 0),
    CHECK (operation IN ('select','insert','update','delete')),
    CHECK (status IN ('in_progress','awaiting_confirmation','cancelled','expired','succeeded','not_generated','blocked','denied','failed','timed_out','outcome_unknown')),
    CHECK (duration_ms >= 0),
    CHECK (execution_started_at IS NULL OR execution_started_at >= submitted_at),
    CHECK (execution_finished_at IS NULL OR (execution_started_at IS NOT NULL AND execution_finished_at >= execution_started_at)),
    UNIQUE (request_id)
);
CREATE INDEX history_requester ON query_records (workspace_id, user_id, submitted_at DESC, query_record_id DESC);
CREATE INDEX history_user ON query_records (user_id);
CREATE INDEX history_workspace ON query_records (workspace_id, submitted_at DESC, query_record_id DESC);

CREATE TABLE query_results (
    query_record_id BIGINT NOT NULL,
    result_encrypted BLOB NOT NULL,
    row_count BIGINT NOT NULL,
    stored_bytes BIGINT NOT NULL,
    truncated BOOLEAN NOT NULL,
    truncation_reason TEXT,
    PRIMARY KEY (query_record_id),
    CHECK (octet_length(result_encrypted) > 0),
    CHECK (row_count >= 0),
    CHECK (stored_bytes >= 0),
    CHECK (truncation_reason IN ('row_limit','byte_limit','both')),
    CHECK (truncated = (truncation_reason IS NOT NULL)),
    FOREIGN KEY(query_record_id) REFERENCES query_records (query_record_id) ON DELETE RESTRICT
);

CREATE TABLE write_confirmations (
    confirmation_id CHAR(32) NOT NULL,
    query_record_id BIGINT NOT NULL,
    workspace_id BIGINT NOT NULL,
    owner_id BIGINT NOT NULL,
    configuration_version BIGINT NOT NULL,
    statement_encrypted BLOB NOT NULL,
    operation TEXT NOT NULL,
    target_table_encrypted BLOB NOT NULL,
    previewed_count BIGINT NOT NULL,
    sample_encrypted BLOB,
    bulk BOOLEAN NOT NULL,
    bulk_confirmed_at DATETIME,
    created_at DATETIME DEFAULT (strftime('%Y-%m-%d %H:%M:%f000', 'now')) NOT NULL,
    expires_at DATETIME NOT NULL,
    decision TEXT DEFAULT 'pending' NOT NULL,
    decided_at DATETIME,
    PRIMARY KEY (confirmation_id),
    FOREIGN KEY(workspace_id, owner_id) REFERENCES workspaces (workspace_id, owner_id) ON DELETE RESTRICT,
    FOREIGN KEY(workspace_id, query_record_id, owner_id) REFERENCES query_records (workspace_id, query_record_id, user_id) ON DELETE RESTRICT,
    CHECK (configuration_version > 0),
    CHECK (octet_length(statement_encrypted) > 0),
    CHECK (operation IN ('insert','update','delete')),
    CHECK (octet_length(target_table_encrypted) > 0),
    CHECK (previewed_count >= 0),
    CHECK (octet_length(sample_encrypted) > 0),
    CHECK (decision IN ('pending','confirmed','cancelled','expired')),
    CHECK (expires_at > created_at),
    CHECK ((decision = 'pending' AND decided_at IS NULL) OR (decision <> 'pending' AND decided_at IS NOT NULL AND decided_at >= created_at)),
    CHECK (decision <> 'confirmed' OR (decided_at < expires_at AND (NOT bulk OR bulk_confirmed_at IS NOT NULL))),
    CHECK (bulk_confirmed_at IS NULL OR (bulk AND bulk_confirmed_at >= created_at AND bulk_confirmed_at < expires_at)),
    CHECK (decision = 'pending' OR sample_encrypted IS NULL),
    UNIQUE (query_record_id)
);
CREATE INDEX confirmations_expiry ON write_confirmations (expires_at) WHERE decision = 'pending';
CREATE INDEX confirmations_workspace ON write_confirmations (workspace_id, owner_id);

CREATE TABLE audit_events (
    audit_event_id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    actor_id BIGINT,
    workspace_id BIGINT,
    event_type TEXT NOT NULL,
    occurred_at DATETIME DEFAULT (strftime('%Y-%m-%d %H:%M:%f000', 'now')) NOT NULL,
    correlation_id CHAR(32) NOT NULL,
    CHECK (btrim(event_type) <> ''),
    FOREIGN KEY(actor_id) REFERENCES users (user_id) ON DELETE RESTRICT,
    FOREIGN KEY(workspace_id) REFERENCES workspaces (workspace_id) ON DELETE RESTRICT
);
CREATE INDEX audit_actor ON audit_events (actor_id, occurred_at DESC);
CREATE INDEX audit_workspace ON audit_events (workspace_id, occurred_at DESC);
-- Script 09 trigger equivalents. SQLite triggers cannot assign NEW values, so PostgreSQL
-- BEFORE-trigger corrections are either applied by AFTER triggers (connection version and
-- fallback reset) or must be supplied by the backend and are enforced by CHECK constraints
-- (fallback_opt_in=false when adding read-only credentials, sample_encrypted=NULL on decision).

-- Owner membership is created atomically and cannot be removed or demoted.
CREATE TRIGGER workspace_owner_membership AFTER INSERT ON workspaces
BEGIN
    INSERT INTO memberships (workspace_id, user_id, role) VALUES (NEW.workspace_id, NEW.owner_id, 'owner');
END;
CREATE TRIGGER workspace_owner_immutable BEFORE UPDATE ON workspaces
WHEN NEW.owner_id IS NOT OLD.owner_id OR NEW.workspace_id IS NOT OLD.workspace_id
BEGIN
    SELECT RAISE(ABORT, 'Workspace identity and ownership are immutable');
END;
CREATE TRIGGER membership_owner_update_guard BEFORE UPDATE ON memberships
WHEN OLD.role = 'owner'
BEGIN
    SELECT RAISE(ABORT, 'Owner membership is immutable');
END;
CREATE TRIGGER membership_owner_delete_guard BEFORE DELETE ON memberships
WHEN OLD.role = 'owner'
BEGIN
    SELECT RAISE(ABORT, 'Owner membership is immutable');
END;
CREATE TRIGGER membership_identity_guard BEFORE UPDATE ON memberships
WHEN NEW.workspace_id IS NOT OLD.workspace_id OR NEW.user_id IS NOT OLD.user_id OR NEW.role IS NOT OLD.role
BEGIN
    SELECT RAISE(ABORT, 'Membership identity and role are immutable');
END;
CREATE TRIGGER membership_owner_insert_guard BEFORE INSERT ON memberships
WHEN (NEW.role = 'owner') IS NOT (NEW.user_id = (SELECT owner_id FROM workspaces WHERE workspace_id = NEW.workspace_id))
BEGIN
    SELECT RAISE(ABORT, 'Membership role does not match workspace owner');
END;
CREATE TRIGGER membership_owner_match_guard BEFORE UPDATE ON memberships
WHEN (NEW.role = 'owner') IS NOT (NEW.user_id = (SELECT owner_id FROM workspaces WHERE workspace_id = NEW.workspace_id))
BEGIN
    SELECT RAISE(ABORT, 'Membership role does not match workspace owner');
END;

-- Every connection edit invalidates old confirmation versions. Adding/removing
-- or replacing read-only credentials resets fallback; no automatic fallback exists.
CREATE TRIGGER connection_workspace_guard BEFORE UPDATE ON database_connections
WHEN NEW.workspace_id IS NOT OLD.workspace_id
BEGIN
    SELECT RAISE(ABORT, 'Connection workspace is immutable');
END;
CREATE TRIGGER connection_version AFTER UPDATE ON database_connections
BEGIN
    UPDATE database_connections SET
        configuration_version = CASE
            WHEN NEW.host IS NOT OLD.host OR NEW.port IS NOT OLD.port
              OR NEW.database_name IS NOT OLD.database_name
              OR NEW.owner_username IS NOT OLD.owner_username
              OR NEW.owner_password_encrypted IS NOT OLD.owner_password_encrypted
              OR NEW.readonly_username IS NOT OLD.readonly_username
              OR NEW.readonly_password_encrypted IS NOT OLD.readonly_password_encrypted
              OR NEW.fallback_opt_in IS NOT OLD.fallback_opt_in
            THEN OLD.configuration_version + 1
            ELSE OLD.configuration_version
        END,
        fallback_opt_in = CASE
            WHEN NEW.readonly_username IS NOT OLD.readonly_username
              OR NEW.readonly_password_encrypted IS NOT OLD.readonly_password_encrypted
            THEN 0
            ELSE NEW.fallback_opt_in
        END
    WHERE workspace_id = NEW.workspace_id;
END;

CREATE TRIGGER request_guard BEFORE UPDATE ON access_requests
WHEN OLD.status <> 'pending' OR NEW.workspace_id IS NOT OLD.workspace_id
  OR NEW.user_id IS NOT OLD.user_id OR NEW.requested_at IS NOT OLD.requested_at
BEGIN
    SELECT RAISE(ABORT, 'Access request is immutable after decision');
END;

CREATE TRIGGER confirmation_consumed_guard BEFORE UPDATE ON write_confirmations
WHEN OLD.decision <> 'pending'
BEGIN
    SELECT RAISE(ABORT, 'Confirmation already consumed');
END;
CREATE TRIGGER confirmation_binding_guard BEFORE UPDATE ON write_confirmations
WHEN NEW.confirmation_id IS NOT OLD.confirmation_id
  OR NEW.query_record_id IS NOT OLD.query_record_id
  OR NEW.workspace_id IS NOT OLD.workspace_id
  OR NEW.owner_id IS NOT OLD.owner_id
  OR NEW.configuration_version IS NOT OLD.configuration_version
  OR NEW.statement_encrypted IS NOT OLD.statement_encrypted
  OR NEW.operation IS NOT OLD.operation
  OR NEW.target_table_encrypted IS NOT OLD.target_table_encrypted
  OR NEW.previewed_count IS NOT OLD.previewed_count
  OR NEW.bulk IS NOT OLD.bulk
  OR NEW.created_at IS NOT OLD.created_at
  OR NEW.expires_at IS NOT OLD.expires_at
BEGIN
    SELECT RAISE(ABORT, 'Confirmation binding is immutable');
END;
CREATE TRIGGER confirmation_confirm_guard BEFORE UPDATE ON write_confirmations
WHEN NEW.decision = 'confirmed'
BEGIN
    SELECT RAISE(ABORT, 'Confirmation expired')
    WHERE strftime('%Y-%m-%d %H:%M:%f000', 'now') >= OLD.expires_at;
    SELECT RAISE(ABORT, 'Connection configuration changed')
    WHERE NOT EXISTS (
        SELECT 1 FROM database_connections
        WHERE workspace_id = OLD.workspace_id AND configuration_version = OLD.configuration_version
    );
END;
