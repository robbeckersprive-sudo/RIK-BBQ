import pg from 'pg'
import { loadEnvFile } from 'node:process'
if(!process.env.DATABASE_URL)loadEnvFile()
if(process.env.ROOK_TEST_MODE!=='true')throw new Error('Gebruik de testdatabase.')
const db = new pg.Client({connectionString:process.env.DATABASE_URL})
await db.connect()
try {
  await db.query(`
    BEGIN;
    CREATE TABLE IF NOT EXISTS rg_guest (
      session_id text PRIMARY KEY, rev integer NOT NULL DEFAULT 0,
      cart_id text, snapshot jsonb NOT NULL DEFAULT '{}',
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS rg_request (
      id uuid PRIMARY KEY, session_id text NOT NULL REFERENCES rg_guest(session_id),
      cart_id text NOT NULL, rev integer NOT NULL, day text NOT NULL, day_label text NOT NULL,
      subtotal integer NOT NULL, shipping integer NOT NULL, total integer NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), superseded boolean NOT NULL DEFAULT false,
      order_id text UNIQUE, reference text UNIQUE
    );
    CREATE UNIQUE INDEX IF NOT EXISTS rg_one_order ON rg_request(cart_id) WHERE order_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS rg_guest_requests ON rg_request(session_id);
    CREATE INDEX IF NOT EXISTS rg_delivery_usage ON rg_request(day) WHERE order_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS rg_mail_preview (
      order_id text NOT NULL, audience text NOT NULL CHECK (audience IN ('gast','keuken')),
      subject text NOT NULL, body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(order_id, audience)
    );
    CREATE TABLE IF NOT EXISTS rg_attempt (
      id uuid PRIMARY KEY REFERENCES rg_request(id),
      session_id text NOT NULL REFERENCES rg_guest(session_id),
      cart_id text NOT NULL UNIQUE, mode text NOT NULL,
      collection_id text UNIQUE, payment_session_id text UNIQUE,
      external_id text UNIQUE, payment_id text UNIQUE, order_id text UNIQUE,
      status text NOT NULL DEFAULT 'processing', lines jsonb NOT NULL,
      issue text, refunded integer NOT NULL DEFAULT 0,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(), next_check timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS rg_payment_guest ON rg_attempt(session_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS rg_payment_poll ON rg_attempt(next_check);
    CREATE UNIQUE INDEX IF NOT EXISTS rg_payment_active ON rg_attempt(session_id)
      WHERE status IN ('processing','open','pending','authorized');
    CREATE TABLE IF NOT EXISTS rg_refund (
      id uuid PRIMARY KEY, attempt uuid NOT NULL REFERENCES rg_attempt(id),
      amount integer NOT NULL CHECK(amount>0), external_id text UNIQUE, status text NOT NULL DEFAULT 'starting',
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS rg_one_refund ON rg_refund(attempt)
      WHERE status NOT IN ('failed','canceled','refunded');
    COMMIT;
  `)
  console.log('Aanvraagtabellen gereed.')
} finally { await db.end() }
