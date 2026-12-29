\set ON_ERROR_STOP on
\if :{?verification_token}
\else
    \quit 1
\endif
\if :{?expected_login}
\else
    \quit 1
\endif
\if :{?test_reader}
\else
    \quit 1
\endif
SELECT coalesce(current_setting('ayda.verification_token', true) = :'verification_token', false)
    AND current_user = :'expected_login' AND current_database() = 'ask_your_database' AS safe_to_test \gset
\if :safe_to_test
\else
    \echo 'Refusing login probes: cluster, database or identity mismatch.'
    \quit 1
\endif
\if :test_reader
\echo 'LOGIN-01: real reader login can SELECT but cannot write, create or truncate'
BEGIN READ WRITE;
SELECT count(*) FROM app.orders;
DO $$
DECLARE command text; denied boolean;
BEGIN
    FOREACH command IN ARRAY ARRAY[
        'INSERT INTO app.categories(name) VALUES (''__login_reader_denied__'')',
        'UPDATE app.categories SET name = name WHERE false',
        'DELETE FROM app.categories WHERE false',
        'TRUNCATE app.inventory_movements',
        'CREATE TABLE app.__login_denied__(id integer)',
        'CREATE TABLE public.__login_denied__(id integer)'] LOOP
        denied := false;
        BEGIN EXECUTE command;
        EXCEPTION WHEN insufficient_privilege THEN denied := true;
        END;
        IF NOT denied THEN RAISE EXCEPTION 'LOGIN-01 unexpectedly allowed: %', command; END IF;
    END LOOP;
END $$;
ROLLBACK;
\else
\echo 'LOGIN-02: real writer login has CRUD with generated identity'
BEGIN READ WRITE;
INSERT INTO app.categories(name) VALUES ('__login_writer_probe__');
UPDATE app.categories SET name = '__login_writer_updated__' WHERE name = '__login_writer_probe__';
DELETE FROM app.categories WHERE name = '__login_writer_updated__';
ROLLBACK;
\echo 'LOGIN-03: fallback credential READ ONLY transaction rejects write independently of ACLs'
BEGIN READ ONLY;
SELECT count(*) FROM app.orders;
DO $$
DECLARE denied boolean := false;
BEGIN
    BEGIN
        INSERT INTO app.categories(name) VALUES ('__fallback_denied__');
    EXCEPTION WHEN read_only_sql_transaction THEN denied := true;
    END;
    IF NOT denied THEN RAISE EXCEPTION 'LOGIN-03 write succeeded in READ ONLY transaction'; END IF;
END $$;
ROLLBACK;
\endif
