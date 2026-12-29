-- Disposable-cluster entry point. Use verify_database.ps1, not a production psql session.
-- Row changes roll back; identity allocations do not. Dummy envelopes test structure only.
\set ON_ERROR_STOP on
\if :{?verification_token}
\else
    \echo 'Refusing verification: runner token missing. Use tests/verify_database.ps1.'
    \quit 1
\endif
\if :{?verification_data_dir}
\else
    \echo 'Refusing verification: disposable data directory missing.'
    \quit 1
\endif
\connect ask_your_database
\ir database_verification_guard.sql
BEGIN;
\ir database_test_helpers.sql
\ir database_target_tests.sql
ROLLBACK;

\connect ask_your_database_agent
\ir database_verification_guard.sql
BEGIN;
\ir database_test_helpers.sql
\ir database_application_tests.sql
ROLLBACK;
\echo 'Database SQL smoke assertions completed; row changes rolled back.'
