\set ON_ERROR_STOP on
\ir database_verification_guard.sql
CREATE SCHEMA verification;
CREATE FUNCTION verification.assert_true(value boolean, test_id text) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
    IF value IS DISTINCT FROM true THEN RAISE EXCEPTION 'Assertion failed: %', test_id; END IF;
END $$;
CREATE FUNCTION verification.expect_error(command text, expected_state text, test_id text, message_pattern text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE actual_state text; actual_message text;
BEGIN
    BEGIN
        EXECUTE command;
    EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS actual_state = RETURNED_SQLSTATE, actual_message = MESSAGE_TEXT;
        IF actual_state <> expected_state OR (message_pattern IS NOT NULL AND actual_message !~ message_pattern) THEN
            RAISE EXCEPTION '%: expected SQLSTATE % / %, received % / %', test_id, expected_state, message_pattern, actual_state, actual_message;
        END IF;
        RETURN;
    END;
    RAISE EXCEPTION '%: expected SQLSTATE %, but command succeeded', test_id, expected_state;
END $$;
REVOKE ALL ON SCHEMA verification FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA verification FROM PUBLIC;
GRANT USAGE ON SCHEMA verification TO app_owner, ai_readonly, ai_target_writer, ayda_owner, ayda_backend, ayda_auditor;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA verification TO app_owner, ai_readonly, ai_target_writer, ayda_owner, ayda_backend, ayda_auditor;
