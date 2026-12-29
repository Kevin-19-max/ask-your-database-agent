\set ON_ERROR_STOP on
\ir database_verification_guard.sql
\echo 'APP-01: ten entities, primary keys, ownership, validated FKs and encrypted column types'
SELECT verification.assert_true(
    (SELECT array_agg(c.relname::text ORDER BY c.relname) = ARRAY['access_requests','audit_events','database_connections','invitations','memberships','query_records','query_results','users','workspaces','write_confirmations']
     FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'application' AND c.relkind = 'r'), 'APP-01 entity names');
SELECT verification.assert_true((SELECT count(*) = 10 FROM pg_catalog.pg_constraint WHERE connamespace = 'application'::regnamespace AND contype = 'p')
    AND (SELECT count(*) = 14 FROM pg_catalog.pg_constraint WHERE connamespace = 'application'::regnamespace AND contype = 'f')
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_constraint WHERE connamespace = 'application'::regnamespace AND NOT convalidated), 'APP-01 keys and validated constraints');
SELECT verification.assert_true((SELECT pg_get_userbyid(datdba) = 'ayda_owner' FROM pg_catalog.pg_database WHERE datname = current_database())
    AND (SELECT pg_get_userbyid(nspowner) = 'ayda_owner' FROM pg_catalog.pg_namespace WHERE nspname = 'application'), 'APP-01 database and schema owner');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'application' AND c.relkind IN ('r','S') AND pg_catalog.pg_get_userbyid(c.relowner) <> 'ayda_owner'), 'APP-01 creator ownership');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM information_schema.columns WHERE table_schema = 'application' AND column_name LIKE '%\_encrypted' ESCAPE '\' AND data_type <> 'bytea'), 'APP-01 encrypted BYTEA fields');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname IN ('ayda_owner','ayda_backend','ayda_auditor') AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)), 'APP-01 nonlogin least privilege groups');
SELECT verification.assert_true(NOT has_database_privilege('ayda_backend',current_database(),'CREATE,TEMP') AND NOT has_schema_privilege('ayda_backend','application','CREATE'), 'APP-01 backend no DDL/temp');

SET LOCAL ROLE ayda_backend;
DO $$
DECLARE
    owner_user bigint; member_user bigint; applicant bigint; workspace bigint; other_workspace bigint;
    request_row bigint; record_row bigint; confirmation uuid; request_uuid uuid; version_before bigint; i integer; status_value text;
    envelope bytea := decode('01','hex');
BEGIN
    INSERT INTO application.users(sign_in_identifier,password_hash) VALUES ('__verification_owner__','$argon2id$structural-only') RETURNING user_id INTO owner_user;
    INSERT INTO application.users(sign_in_identifier,password_hash) VALUES ('__verification_member__','$2b$structural-only') RETURNING user_id INTO member_user;
    INSERT INTO application.users(sign_in_identifier,password_hash) VALUES ('__verification_applicant__','$argon2id$structural-only') RETURNING user_id INTO applicant;
    PERFORM verification.expect_error('INSERT INTO application.users(sign_in_identifier,password_hash) VALUES (''__VERIFICATION_OWNER__'',''$argon2id$structural-only'')','23505','APP-02 case-insensitive account uniqueness');
    PERFORM verification.expect_error('INSERT INTO application.users(sign_in_identifier,password_hash) VALUES (''bad-hash'',''plaintext'')','23514','APP-02 plaintext password format rejected');
    INSERT INTO application.workspaces(name,owner_id) VALUES ('__verification_workspace__',owner_user) RETURNING workspace_id INTO workspace;
    INSERT INTO application.workspaces(name,owner_id) VALUES ('__verification_other__',member_user) RETURNING workspace_id INTO other_workspace;
    PERFORM verification.assert_true(EXISTS (SELECT FROM application.memberships WHERE workspace_id = workspace AND user_id = owner_user AND role = 'owner' AND state = 'active')
        AND EXISTS (SELECT FROM application.workspaces WHERE workspace_id = workspace AND state = 'pending_connection'), 'APP-02 automatic active Owner, pending workspace');
    PERFORM verification.expect_error(format('UPDATE application.memberships SET state = ''removed'', removed_at = now() WHERE workspace_id = %s AND user_id = %s',workspace,owner_user),'P0001','APP-03 Owner removal','Owner membership is immutable');
    PERFORM verification.expect_error(format('UPDATE application.memberships SET role = ''regular_user'' WHERE workspace_id = %s AND user_id = %s',workspace,owner_user),'P0001','APP-03 Owner demotion','Owner membership is immutable');
    PERFORM verification.expect_error(format('UPDATE application.workspaces SET owner_id = %s WHERE workspace_id = %s',member_user,workspace),'P0001','APP-03 ownership transfer','ownership are immutable');
    INSERT INTO application.memberships(workspace_id,user_id,role) VALUES (workspace,member_user,'regular_user');
    PERFORM verification.expect_error(format('UPDATE application.memberships SET role = ''owner'' WHERE workspace_id = %s AND user_id = %s',workspace,member_user),'P0001','APP-03 promotion','role are immutable');
    UPDATE application.memberships SET state = 'removed', removed_at = now() WHERE workspace_id = workspace AND user_id = member_user;
    PERFORM verification.assert_true(EXISTS (SELECT FROM application.memberships WHERE workspace_id = workspace AND user_id = member_user AND state = 'removed'), 'APP-03 Regular User removal supported');

    RAISE NOTICE 'APP-04: hashed invitations and replacement';
    INSERT INTO application.invitations(workspace_id,key_hash) VALUES (workspace,decode(repeat('11',32),'hex'));
    PERFORM verification.expect_error(format('INSERT INTO application.invitations(workspace_id,key_hash) VALUES (%s,decode(repeat(''22'',32),''hex''))',workspace),'23505','APP-04 one active invitation');
    PERFORM verification.expect_error(format('INSERT INTO application.invitations(workspace_id,key_hash) VALUES (%s,decode(''01'',''hex''))',other_workspace),'23514','APP-04 hash length');
    UPDATE application.invitations SET active = false WHERE workspace_id = workspace;
    INSERT INTO application.invitations(workspace_id,key_hash) VALUES (workspace,decode(repeat('22',32),'hex'));
    PERFORM verification.expect_error(format('INSERT INTO application.invitations(workspace_id,key_hash) VALUES (%s,decode(repeat(''11'',32),''hex''))',other_workspace),'23505','APP-04 invitation hash cannot be reused');
    PERFORM verification.assert_true((SELECT count(*) = 1 FROM application.invitations WHERE workspace_id = workspace AND active), 'APP-04 replacement leaves one active hash');

    RAISE NOTICE 'APP-05: pending request uniqueness and final Owner decision';
    INSERT INTO application.access_requests(workspace_id,user_id) VALUES (workspace,applicant) RETURNING access_request_id INTO request_row;
    PERFORM verification.expect_error(format('INSERT INTO application.access_requests(workspace_id,user_id) VALUES (%s,%s)',workspace,applicant),'23505','APP-05 one pending request');
    PERFORM verification.expect_error(format('UPDATE application.access_requests SET status = ''approved'',decided_at = now(),decider_id = %s WHERE access_request_id = %s',member_user,request_row),'23503','APP-05 decider must match workspace Owner');
    PERFORM verification.expect_error(format('UPDATE application.access_requests SET status = ''approved'',decider_id = %s WHERE access_request_id = %s',owner_user,request_row),'23514','APP-05 decision time required');
    UPDATE application.access_requests SET status = 'rejected', decided_at = now(), decider_id = owner_user WHERE access_request_id = request_row;
    PERFORM verification.expect_error(format('UPDATE application.access_requests SET status = ''approved'' WHERE access_request_id = %s',request_row),'P0001','APP-05 decided request immutable','immutable after decision');
    PERFORM verification.assert_true(NOT EXISTS (SELECT FROM application.memberships WHERE workspace_id = workspace AND user_id = applicant), 'APP-05 rejection creates no membership');
    INSERT INTO application.access_requests(workspace_id,user_id) VALUES (workspace,applicant) RETURNING access_request_id INTO request_row;
    UPDATE application.access_requests SET status = 'approved', decided_at = now(), decider_id = owner_user WHERE access_request_id = request_row;
    INSERT INTO application.memberships(workspace_id,user_id,role) VALUES (workspace,applicant,'regular_user');

    RAISE NOTICE 'APP-06: credential pairing, port, fallback default/reset and version';
    INSERT INTO application.database_connections(workspace_id,host,port,database_name,owner_username,owner_password_encrypted,status)
    VALUES (workspace,'test.invalid',5432,'fixture','writer',envelope,'connected');
    PERFORM verification.assert_true(NOT (SELECT fallback_opt_in FROM application.database_connections WHERE workspace_id = workspace), 'APP-06 fallback defaults off');
    PERFORM verification.expect_error(format('UPDATE application.database_connections SET port = 0 WHERE workspace_id = %s',workspace),'23514','APP-06 invalid port');
    PERFORM verification.expect_error(format('UPDATE application.database_connections SET readonly_username = ''reader'' WHERE workspace_id = %s',workspace),'23514','APP-06 credentials must be paired');
    SELECT configuration_version INTO version_before FROM application.database_connections WHERE workspace_id = workspace;
    UPDATE application.database_connections SET fallback_opt_in = true WHERE workspace_id = workspace;
    PERFORM verification.assert_true((SELECT fallback_opt_in AND configuration_version = version_before + 1 FROM application.database_connections WHERE workspace_id = workspace), 'APP-06 explicit opt-in and version increment');
    UPDATE application.database_connections SET readonly_username = 'reader', readonly_password_encrypted = envelope WHERE workspace_id = workspace;
    PERFORM verification.assert_true(NOT (SELECT fallback_opt_in FROM application.database_connections WHERE workspace_id = workspace), 'APP-06 adding credential resets fallback');
    PERFORM verification.expect_error(format('UPDATE application.database_connections SET fallback_opt_in = true WHERE workspace_id = %s',workspace),'23514','APP-06 fallback incompatible with dedicated credential');
    UPDATE application.database_connections SET readonly_username = NULL, readonly_password_encrypted = NULL, fallback_opt_in = true WHERE workspace_id = workspace;
    PERFORM verification.assert_true(NOT (SELECT fallback_opt_in FROM application.database_connections WHERE workspace_id = workspace), 'APP-06 removal resets simultaneous opt-in');
    SELECT configuration_version INTO version_before FROM application.database_connections WHERE workspace_id = workspace;
    UPDATE application.database_connections SET last_checked_at = clock_timestamp() WHERE workspace_id = workspace;
    PERFORM verification.assert_true((SELECT configuration_version = version_before FROM application.database_connections WHERE workspace_id = workspace), 'APP-06 health check does not invalidate configuration');

    RAISE NOTICE 'APP-07: request deduplication, scoped FK, statuses and result metadata';
    INSERT INTO application.query_records(request_id,workspace_id,user_id,question_encrypted)
    VALUES ('20000000-0000-4000-8000-000000000001',workspace,owner_user,envelope) RETURNING query_record_id INTO record_row;
    PERFORM verification.expect_error(format('INSERT INTO application.query_records(request_id,workspace_id,user_id,question_encrypted) VALUES (''20000000-0000-4000-8000-000000000001'',%s,%s,decode(''01'',''hex''))',workspace,owner_user),'23505','APP-07 request UUID deduplication');
    PERFORM verification.expect_error(format('INSERT INTO application.query_records(request_id,workspace_id,user_id,question_encrypted) VALUES (''20000000-0000-4000-8000-000000000002'',%s,%s,decode(''01'',''hex''))',other_workspace,owner_user),'23503','APP-07 requester must belong to same workspace');
    FOREACH status_value IN ARRAY ARRAY['in_progress','awaiting_confirmation','cancelled','expired','succeeded','not_generated','blocked','denied','failed','timed_out','outcome_unknown'] LOOP
        UPDATE application.query_records SET status = status_value WHERE query_record_id = record_row;
    END LOOP;
    PERFORM verification.expect_error(format('UPDATE application.query_records SET status = ''invented'' WHERE query_record_id = %s',record_row),'23514','APP-07 invalid status');
    INSERT INTO application.query_results(query_record_id,result_encrypted,row_count,stored_bytes,truncated,truncation_reason) VALUES (record_row,envelope,1,1,true,'row_limit');
    PERFORM verification.expect_error(format('UPDATE application.query_results SET truncation_reason = NULL WHERE query_record_id = %s',record_row),'23514','APP-07 truncation metadata');

    RAISE NOTICE 'APP-08: statement binding, confirmation expiry, single use, cancellation, stale configuration and bulk';
    FOR i IN 1..6 LOOP
        request_uuid := ('30000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid;
        confirmation := request_uuid;
        INSERT INTO application.query_records(request_id,workspace_id,user_id,question_encrypted,sql_encrypted,operation,status)
        VALUES (request_uuid,workspace,owner_user,envelope,envelope,'update','awaiting_confirmation') RETURNING query_record_id INTO record_row;
        SELECT configuration_version INTO version_before FROM application.database_connections WHERE workspace_id = workspace;
        IF i = 6 THEN
            PERFORM verification.expect_error(format('INSERT INTO application.write_confirmations(confirmation_id,query_record_id,workspace_id,owner_id,configuration_version,statement_encrypted,operation,target_table_encrypted,previewed_count,bulk,expires_at) VALUES (%L,%s,%s,%s,1,decode(''01'',''hex''),''update'',decode(''01'',''hex''),1,false,clock_timestamp()+interval ''5 minutes'')',confirmation,record_row,other_workspace,member_user),'23503','APP-08 cross-workspace confirmation denied');
            CONTINUE;
        END IF;
        INSERT INTO application.write_confirmations(confirmation_id,query_record_id,workspace_id,owner_id,configuration_version,statement_encrypted,operation,target_table_encrypted,previewed_count,sample_encrypted,bulk,created_at,expires_at)
        VALUES (confirmation,record_row,workspace,owner_user,version_before,envelope,'update',envelope,1,envelope,i = 5,
            clock_timestamp()-interval '10 minutes',CASE WHEN i = 2 THEN clock_timestamp()-interval '1 minute' ELSE clock_timestamp()+interval '5 minutes' END);
        IF i = 1 THEN
            PERFORM verification.expect_error(format('UPDATE application.write_confirmations SET statement_encrypted = decode(''02'',''hex'') WHERE confirmation_id = %L',confirmation),'P0001','APP-08 immutable statement','binding is immutable');
            UPDATE application.write_confirmations SET decision = 'confirmed', decided_at = clock_timestamp() WHERE confirmation_id = confirmation;
            PERFORM verification.expect_error(format('UPDATE application.write_confirmations SET decision = ''confirmed'',decided_at = clock_timestamp() WHERE confirmation_id = %L',confirmation),'P0001','APP-08 single use','already consumed');
        ELSIF i = 2 THEN
            PERFORM verification.expect_error(format('UPDATE application.write_confirmations SET decision = ''confirmed'',decided_at = clock_timestamp() WHERE confirmation_id = %L',confirmation),'P0001','APP-08 expired confirmation denied','Confirmation expired');
            UPDATE application.write_confirmations SET decision = 'expired', decided_at = clock_timestamp() WHERE confirmation_id = confirmation;
        ELSIF i = 3 THEN
            UPDATE application.write_confirmations SET decision = 'cancelled', decided_at = clock_timestamp() WHERE confirmation_id = confirmation;
            PERFORM verification.expect_error(format('UPDATE application.write_confirmations SET decision = ''confirmed'',decided_at = clock_timestamp() WHERE confirmation_id = %L',confirmation),'P0001','APP-08 cancellation final','already consumed');
        ELSIF i = 4 THEN
            UPDATE application.database_connections SET owner_username = 'replacement_writer' WHERE workspace_id = workspace;
            PERFORM verification.expect_error(format('UPDATE application.write_confirmations SET decision = ''confirmed'',decided_at = clock_timestamp() WHERE confirmation_id = %L',confirmation),'P0001','APP-08 stale configuration','configuration changed');
            UPDATE application.write_confirmations SET decision = 'cancelled', decided_at = clock_timestamp() WHERE confirmation_id = confirmation;
        ELSE
            PERFORM verification.expect_error(format('UPDATE application.write_confirmations SET decision = ''confirmed'',decided_at = clock_timestamp() WHERE confirmation_id = %L',confirmation),'23514','APP-08 bulk requires additional confirmation');
            UPDATE application.write_confirmations SET decision = 'confirmed', decided_at = clock_timestamp(), bulk_confirmed_at = clock_timestamp() WHERE confirmation_id = confirmation;
        END IF;
        PERFORM verification.assert_true(NOT EXISTS (SELECT FROM application.write_confirmations WHERE confirmation_id = confirmation AND sample_encrypted IS NOT NULL), 'APP-08 decided sample cleared');
    END LOOP;

    RAISE NOTICE 'APP-09: backend audit INSERT only';
    INSERT INTO application.audit_events(actor_id,workspace_id,event_type,correlation_id) VALUES (owner_user,workspace,'__verification_audit__','40000000-0000-4000-8000-000000000001');
    INSERT INTO application.audit_events(event_type,correlation_id) VALUES ('__verification_auth_failure__','40000000-0000-4000-8000-000000000002');
    PERFORM verification.expect_error('SELECT * FROM application.audit_events','42501','APP-09 backend cannot read audit');
    PERFORM verification.expect_error('UPDATE application.audit_events SET event_type = event_type WHERE false','42501','APP-09 backend cannot update audit');
    PERFORM verification.expect_error('DELETE FROM application.audit_events WHERE false','42501','APP-09 backend cannot delete audit');
END $$;
RESET ROLE;
SET LOCAL ROLE ayda_owner;
SELECT verification.expect_error('DELETE FROM application.memberships WHERE workspace_id IN (SELECT workspace_id FROM application.workspaces WHERE name = ''__verification_workspace__'') AND role = ''owner''','P0001','APP-03 owner-role DELETE protection','Owner membership is immutable');
CREATE TABLE application.__verification_defaults(id bigint GENERATED ALWAYS AS IDENTITY);
CREATE FUNCTION application.__verification_function() RETURNS integer LANGUAGE sql AS 'SELECT 1';
RESET ROLE;
SELECT verification.assert_true(NOT has_table_privilege('ayda_backend','application.__verification_defaults','SELECT,INSERT,UPDATE,DELETE') AND NOT has_function_privilege('ayda_backend','application.__verification_function()','EXECUTE'), 'APP-10 new application objects require explicit grants');
SELECT verification.assert_true(NOT has_schema_privilege('ai_readonly','application','USAGE') AND NOT has_schema_privilege('ai_target_writer','application','USAGE'), 'APP-10 target roles isolated');
SET LOCAL ROLE ayda_auditor;
SELECT verification.assert_true((SELECT count(*) = 1 FROM application.audit_events WHERE event_type = '__verification_audit__'), 'APP-09 operator sees inserted event');
SELECT verification.expect_error('INSERT INTO application.audit_events(event_type,correlation_id) VALUES (''denied'',''40000000-0000-4000-8000-000000000003'')','42501','APP-09 auditor cannot insert');
SELECT verification.expect_error('SELECT * FROM application.users','42501','APP-09 auditor cannot read account hashes');
SELECT verification.expect_error('DELETE FROM application.audit_events WHERE false','42501','APP-09 auditor cannot delete');
SELECT verification.expect_error('UPDATE application.audit_events SET event_type = event_type WHERE false','42501','APP-09 auditor cannot update');
RESET ROLE;
