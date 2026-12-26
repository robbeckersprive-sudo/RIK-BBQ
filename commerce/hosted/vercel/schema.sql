-- Eenmalig als beheerder op een NIEUWE lege PostgreSQL-testdatabase.
-- Maak de database en een beperkte login vooraf via je databaseprovider.
-- Beide heten rookgoed_mollie_test. De beheerder blijft de eigenaar.
-- De beperkte login mag geen lid zijn van andere rollen.
BEGIN;
SET LOCAL search_path = pg_catalog;
DO $guard$
BEGIN
  IF current_database() <> 'rookgoed_mollie_test'
    OR current_user = 'rookgoed_mollie_test'
    OR NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname='rookgoed_mollie_test' AND rolcanlogin
        AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
        AND oid NOT IN (SELECT member FROM pg_auth_members)
        AND oid NOT IN (SELECT datdba FROM pg_database WHERE datname=current_database())
    )
    OR EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
        AND c.relkind IN ('r','p','f','m')
    )
  THEN
    RAISE EXCEPTION 'Gebruik een lege proefdatabase en een aparte beperkte login.';
  END IF;
END;
$guard$;

REVOKE ALL ON DATABASE rookgoed_mollie_test FROM PUBLIC, rookgoed_mollie_test;
GRANT CONNECT ON DATABASE rookgoed_mollie_test TO rookgoed_mollie_test;
REVOKE CREATE ON SCHEMA public FROM PUBLIC, rookgoed_mollie_test;
CREATE SCHEMA rookgoed_mollie_test;
REVOKE ALL ON SCHEMA rookgoed_mollie_test FROM PUBLIC, rookgoed_mollie_test;
GRANT USAGE ON SCHEMA rookgoed_mollie_test TO rookgoed_mollie_test;

CREATE TABLE rookgoed_mollie_test.identity_marker (
  scope text PRIMARY KEY CHECK (scope='rookgoed-mollie-preview-v1')
);
INSERT INTO rookgoed_mollie_test.identity_marker VALUES ('rookgoed-mollie-preview-v1');

CREATE TABLE rookgoed_mollie_test.orders (
  id uuid PRIMARY KEY,
  attempt uuid NOT NULL UNIQUE,
  owner text NOT NULL CHECK (owner ~ '^[0-9a-f]{64}$'),
  request uuid NOT NULL,
  quote text NOT NULL CHECK (jsonb_typeof(quote::jsonb)='object'),
  created bigint NOT NULL CHECK (created BETWEEN 0 AND 9007199254740991),
  state text NOT NULL DEFAULT 'creating'
    CHECK (state IN ('creating','open','pending','authorized','paid','canceled','failed','expired','review')),
  payment text UNIQUE CHECK (payment ~ '^tr_[a-zA-Z0-9_-]{1,96}$'),
  method text CHECK (method ~ '^[a-zA-Z0-9_-]{1,96}$'),
  checkout text,
  verified text,
  webhook smallint NOT NULL DEFAULT 0 CHECK (webhook IN (0,1)),
  "current" smallint NOT NULL DEFAULT 1 CHECK ("current" IN (0,1)),
  UNIQUE (owner,request)
);
CREATE UNIQUE INDEX one_active_box ON rookgoed_mollie_test.orders(owner) WHERE "current"=1;

CREATE TABLE rookgoed_mollie_test.transitions (
  order_id uuid NOT NULL REFERENCES rookgoed_mollie_test.orders(id),
  state text NOT NULL,
  source text NOT NULL,
  recorded bigint NOT NULL,
  PRIMARY KEY (order_id,state)
);

REVOKE ALL ON ALL TABLES IN SCHEMA rookgoed_mollie_test FROM PUBLIC, rookgoed_mollie_test;
GRANT SELECT ON rookgoed_mollie_test.identity_marker TO rookgoed_mollie_test;
GRANT SELECT, INSERT (id,attempt,owner,request,quote,created),
  UPDATE (state,payment,method,checkout,verified,webhook,"current")
  ON rookgoed_mollie_test.orders TO rookgoed_mollie_test;
GRANT INSERT, SELECT (order_id,state)
  ON rookgoed_mollie_test.transitions TO rookgoed_mollie_test;
COMMIT;
