\set ON_ERROR_STOP on
\ir database_verification_guard.sql
\echo 'TGT-01: target schema, keys, ownership and role attributes'
SELECT verification.assert_true(
    (SELECT array_agg(c.relname::text ORDER BY c.relname) = ARRAY['categories','customers','inventory','inventory_movements','order_items','orders','payments','products']
     FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'app' AND c.relkind = 'r'), 'TGT-01 eight target tables');
SELECT verification.assert_true(NOT EXISTS (
    SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'app' AND c.relkind IN ('r','S') AND pg_catalog.pg_get_userbyid(c.relowner) <> 'app_owner'), 'TGT-01 creator ownership');
SELECT verification.assert_true((SELECT count(*) = 8 FROM pg_catalog.pg_constraint WHERE connamespace = 'app'::regnamespace AND contype = 'p')
    AND (SELECT count(*) = 8 FROM pg_catalog.pg_constraint WHERE connamespace = 'app'::regnamespace AND contype = 'f'), 'TGT-01 primary and foreign keys');
SELECT verification.assert_true((SELECT pg_get_userbyid(datdba) = 'app_owner' FROM pg_catalog.pg_database WHERE datname = current_database())
    AND (SELECT pg_get_userbyid(nspowner) = 'app_owner' FROM pg_catalog.pg_namespace WHERE nspname = 'app'), 'TGT-01 database and schema owner');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM pg_catalog.pg_constraint WHERE connamespace = 'app'::regnamespace AND NOT convalidated), 'TGT-01 validated constraints');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname IN ('app_owner','ai_readonly','ai_target_writer') AND (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)), 'TGT-01 nonprivileged groups');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'application'), 'TGT-01 no application objects');

\echo 'TGT-02: deterministic seed counts and reconciliation'
SELECT verification.assert_true((SELECT count(*) = 60 FROM app.customers) AND (SELECT count(*) = 10 FROM app.categories)
    AND (SELECT count(*) = 50 FROM app.products) AND (SELECT count(*) = 200 FROM app.orders)
    AND (SELECT count(*) = 50 FROM app.inventory), 'TGT-02 base counts');
SELECT verification.assert_true((SELECT count(*) FROM app.order_items) = (SELECT sum(1 + i % 3) FROM generate_series(1,200) i), 'TGT-02 order item count');
SELECT verification.assert_true((SELECT count(*) FROM app.payments) = 200 + (SELECT count(*) FROM app.orders WHERE order_id % 7 = 0 AND status NOT IN ('cancelled','pending')), 'TGT-02 payment count');
SELECT verification.assert_true((SELECT count(*) FROM app.inventory_movements) = 58 + (SELECT count(*) FROM app.order_items i JOIN app.orders o USING (order_id) WHERE o.status IN ('completed','refunded')), 'TGT-02 movement count');
SELECT verification.assert_true((SELECT count(*) = 10 FROM app.customers c WHERE NOT EXISTS (SELECT FROM app.orders o WHERE o.customer_id = c.customer_id)), 'TGT-02 customers without orders');
SELECT verification.assert_true((SELECT count(*) = 5 FROM app.products p WHERE NOT EXISTS (SELECT FROM app.order_items i WHERE i.product_id = p.product_id)), 'TGT-02 never ordered products');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM app.orders o WHERE total_amount <> (SELECT coalesce(sum(i.quantity*i.unit_price),0) FROM app.order_items i WHERE i.order_id = o.order_id)), 'TGT-02 order totals');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM app.inventory i WHERE quantity_on_hand <> (SELECT coalesce(sum(m.quantity_change),0) FROM app.inventory_movements m WHERE m.product_id = i.product_id)), 'TGT-02 opening restock counted once');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM app.payments WHERE status IN ('pending','successful') GROUP BY order_id HAVING count(*) > 1), 'TGT-02 one open payment');

\echo 'TGT-03: effective table, sequence, schema and database privileges'
SELECT verification.assert_true(NOT EXISTS (
    SELECT FROM pg_catalog.pg_tables WHERE schemaname = 'app' AND
        (NOT has_table_privilege('ai_readonly',format('%I.%I',schemaname,tablename),'SELECT') OR
         has_table_privilege('ai_readonly',format('%I.%I',schemaname,tablename),'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))), 'TGT-03 reader SELECT only on every table');
SELECT verification.assert_true(NOT EXISTS (
    SELECT FROM pg_catalog.pg_tables WHERE schemaname = 'app' AND
        (NOT has_table_privilege('ai_target_writer',format('%I.%I',schemaname,tablename),'SELECT') OR
         NOT has_table_privilege('ai_target_writer',format('%I.%I',schemaname,tablename),'INSERT') OR
         NOT has_table_privilege('ai_target_writer',format('%I.%I',schemaname,tablename),'UPDATE') OR
         NOT has_table_privilege('ai_target_writer',format('%I.%I',schemaname,tablename),'DELETE') OR
         has_table_privilege('ai_target_writer',format('%I.%I',schemaname,tablename),'TRUNCATE'))), 'TGT-03 writer CRUD but no TRUNCATE');
SELECT verification.assert_true(NOT has_schema_privilege('ai_readonly','app','CREATE') AND NOT has_schema_privilege('ai_readonly','public','CREATE')
    AND NOT has_schema_privilege('ai_target_writer','app','CREATE')
    AND NOT has_database_privilege('ai_readonly',current_database(),'CREATE,TEMP')
    AND NOT has_database_privilege('ai_readonly','ask_your_database_agent','CONNECT'), 'TGT-03 no DDL, temp or application connection');
SELECT verification.assert_true(NOT EXISTS (SELECT FROM pg_catalog.pg_sequences WHERE schemaname = 'app' AND has_sequence_privilege('ai_readonly',format('%I.%I',schemaname,sequencename),'USAGE,UPDATE,SELECT')), 'TGT-03 reader cannot advance sequences');
SET LOCAL ROLE ai_readonly;
SELECT count(*) FROM app.orders;
SELECT verification.expect_error('INSERT INTO app.categories(name) VALUES (''__denied__'')','42501','TGT-03 INSERT denied');
SELECT verification.expect_error('UPDATE app.orders SET status = status WHERE false','42501','TGT-03 UPDATE denied');
SELECT verification.expect_error('DELETE FROM app.orders WHERE false','42501','TGT-03 DELETE denied');
SELECT verification.expect_error('CREATE TABLE app.__denied__(id integer)','42501','TGT-03 CREATE denied');
RESET ROLE;
SET LOCAL ROLE ai_target_writer;
INSERT INTO app.categories(name) VALUES ('__verification_writer__');
UPDATE app.categories SET name = '__verification_writer_updated__' WHERE name = '__verification_writer__';
DELETE FROM app.categories WHERE name = '__verification_writer_updated__';
RESET ROLE;

\echo 'TGT-04: future object privileges follow app_owner defaults'
SET LOCAL ROLE app_owner;
CREATE TABLE app.__verification_defaults(id bigint GENERATED ALWAYS AS IDENTITY, value text);
CREATE FUNCTION app.__verification_function() RETURNS integer LANGUAGE sql AS 'SELECT 1';
RESET ROLE;
SELECT verification.assert_true(has_table_privilege('ai_readonly','app.__verification_defaults','SELECT')
    AND NOT has_table_privilege('ai_readonly','app.__verification_defaults','INSERT,UPDATE,DELETE,TRUNCATE')
    AND has_table_privilege('ai_target_writer','app.__verification_defaults','INSERT')
    AND has_sequence_privilege('ai_target_writer',pg_get_serial_sequence('app.__verification_defaults','id'),'USAGE')
    AND NOT has_function_privilege('ai_readonly','app.__verification_function()','EXECUTE'), 'TGT-04 default privileges');
SET LOCAL ROLE ai_target_writer;
SELECT verification.expect_error('TRUNCATE app.__verification_defaults','42501','TGT-04 TRUNCATE denied');
SELECT verification.expect_error('DROP TABLE app.__verification_defaults','42501','TGT-04 DROP denied');
RESET ROLE;

\echo 'TGT-05: target integrity rejects malformed rows'
SELECT verification.expect_error('INSERT INTO app.order_items(order_id,product_id,quantity,unit_price) VALUES (1,1,0,1)','23514','TGT-05 positive quantity');
SELECT verification.expect_error('INSERT INTO app.products(sku,name,category_id,price) VALUES (''__bad_fk__'',''Test'',-1,1)','23503','TGT-05 product category FK');
SELECT verification.expect_error('INSERT INTO app.payments(order_id,amount,method,status) SELECT order_id,1,''upi'',''pending'' FROM app.payments WHERE status IN (''pending'',''successful'') LIMIT 1','23505','TGT-05 open payment uniqueness');
