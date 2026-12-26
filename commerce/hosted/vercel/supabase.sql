-- Uitsluitend het afzonderlijke Supabase-project rookgoed-mollie-test.
-- De aanroeper controleert vóór verbinden de projectreferentie en gebruikt
-- één transactie voor de nieuwe beperkte login, dit schema en de rechten.
SET LOCAL search_path = pg_catalog;
DO $guard$
BEGIN
  IF current_database() <> 'postgres' OR current_user <> 'postgres'
    OR NOT EXISTS (
      SELECT 1 FROM pg_roles WHERE rolname='rookgoed_mollie_test' AND rolcanlogin AND NOT rolinherit
        AND NOT (rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls)
        AND oid NOT IN (SELECT member FROM pg_auth_members)
    )
    OR EXISTS (SELECT 1 FROM pg_namespace WHERE nspname='rookgoed_mollie_test')
    OR EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind IN ('r','p','f','m')
    )
  THEN
    RAISE EXCEPTION 'Verkeerde database, schema of login voor de proef.';
  END IF;
END;
$guard$;
CREATE SCHEMA rookgoed_mollie_test AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA rookgoed_mollie_test FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA rookgoed_mollie_test TO rookgoed_mollie_test;

CREATE TABLE rookgoed_mollie_test.identity_marker (
  scope text PRIMARY KEY CHECK (scope='rookgoed-mollie-pqsuwwhgbdxvvyvkfryn-v1')
);
INSERT INTO rookgoed_mollie_test.identity_marker VALUES ('rookgoed-mollie-pqsuwwhgbdxvvyvkfryn-v1');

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


REVOKE ALL ON ALL TABLES IN SCHEMA rookgoed_mollie_test
  FROM PUBLIC, anon, authenticated, service_role, rookgoed_mollie_test;
GRANT SELECT ON rookgoed_mollie_test.identity_marker TO rookgoed_mollie_test;
GRANT SELECT, INSERT (id,attempt,owner,request,quote,created),
  UPDATE (state,payment,method,checkout,verified,webhook,"current")
  ON rookgoed_mollie_test.orders TO rookgoed_mollie_test;
GRANT INSERT, SELECT (order_id,state)
  ON rookgoed_mollie_test.transitions TO rookgoed_mollie_test;

ALTER TABLE rookgoed_mollie_test.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE rookgoed_mollie_test.transitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE rookgoed_mollie_test.identity_marker ENABLE ROW LEVEL SECURITY;
CREATE POLICY proef_access ON rookgoed_mollie_test.orders TO rookgoed_mollie_test USING (true) WITH CHECK (true);
CREATE POLICY proef_access ON rookgoed_mollie_test.transitions TO rookgoed_mollie_test USING (true) WITH CHECK (true);
CREATE POLICY proef_access ON rookgoed_mollie_test.identity_marker FOR SELECT TO rookgoed_mollie_test USING (true);
