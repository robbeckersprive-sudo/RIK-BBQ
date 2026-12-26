import { DatabaseSync } from 'node:sqlite'
import { existsSync, lstatSync, mkdirSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'

const folder = fileURLToPath(new URL('./.local', import.meta.url))
const marks = { mock: 0x52474d31, 'mollie-test': 0x52475431 }

// Geen DATABASE_URL, gedeelde tabellen, pad uit de browser of automatische fallback.
export function openStorage(mode, directory = folder) {
  if (!Object.hasOwn(marks,mode)) throw new Error('Onbekende proefopslag.')
  mkdirSync(directory,{recursive:true,mode:0o700})
  if (lstatSync(directory).isSymbolicLink() || realpathSync(directory) !== resolve(directory))
    throw new Error('Gebruik een eigen lokale map voor de proef.')
  const filename = join(directory, mode+'-orders.sqlite')
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const file = filename+suffix
    if (existsSync(file) && (!lstatSync(file).isFile() || lstatSync(file).nlink !== 1))
      throw new Error('De proefopslag moet een gewoon bestand zijn.')
  }
  const fresh = !existsSync(filename)
  const db = new DatabaseSync(filename)
  try {
    if (!fresh && (db.prepare('PRAGMA application_id').get().application_id !== marks[mode]
        || db.prepare('PRAGMA user_version').get().user_version !== 1))
      throw new Error('Dit bestand hoort niet bij deze proef.')
    db.exec('PRAGMA busy_timeout=3500; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;')
    if (fresh) db.exec(`
      BEGIN IMMEDIATE;
      PRAGMA application_id = ${marks[mode]};
      PRAGMA user_version = 1;
      CREATE TABLE orders(
        id TEXT PRIMARY KEY, attempt TEXT NOT NULL UNIQUE, owner TEXT NOT NULL,
        request TEXT NOT NULL, quote TEXT NOT NULL, created INTEGER NOT NULL,
        state TEXT NOT NULL CHECK(state IN ('creating','open','pending','authorized','paid','canceled','failed','expired','review')),
        payment TEXT UNIQUE, method TEXT, checkout TEXT, verified TEXT, webhook INTEGER NOT NULL DEFAULT 0,
        current INTEGER NOT NULL DEFAULT 1, UNIQUE(owner,request)
      ) STRICT;
      CREATE UNIQUE INDEX current_box ON orders(owner) WHERE current=1;
      CREATE TABLE transitions(
        order_id TEXT NOT NULL REFERENCES orders(id), state TEXT NOT NULL,
        source TEXT NOT NULL, recorded INTEGER NOT NULL, PRIMARY KEY(order_id,state)
      ) STRICT;
      CREATE TABLE mock_provider(
        id TEXT PRIMARY KEY, attempt TEXT NOT NULL UNIQUE, document TEXT NOT NULL
      ) STRICT;
      COMMIT;
    `)
    return {
      mode,
      get(sql,...args) {return db.prepare(sql).get(...args)},
      rows(sql,...args) {return db.prepare(sql).all(...args)},
      run(sql,...args) {return db.prepare(sql).run(...args)},
      transaction(fn) {
        db.exec('BEGIN IMMEDIATE')
        try {
          const result = fn()
          db.exec('COMMIT')
          return result
        } catch(error) {
          db.exec('ROLLBACK')
          throw error
        }
      },
      close() {db.close()}
    }
  } catch(error) {
    db.close()
    throw error
  }
}
