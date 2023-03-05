/**
 * SQLite access via better-sqlite3.
 *
 * better-sqlite3 is intentionally synchronous: for an embedded single-file
 * database every call is an in-process memory/disk read that completes in
 * microseconds, so there is no event-loop benefit to an async wrapper — and a
 * great deal of correctness benefit to straight-line transactional code. WAL
 * mode keeps reads concurrent with the occasional write.
 *
 * One connection per process (SQLite multiplexes internally). Prepared
 * statements are cached by better-sqlite3, so repositories can call `db.prepare`
 * freely.
 */
import Database from 'better-sqlite3';
import { config } from '../config/index.js';
import { logger } from '../config/logger.js';

let db = null;

export function getDb() {
  if (db) return db;
  db = new Database(config.paths.db);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  logger.info({ path: config.paths.db }, 'sqlite connection opened');
  return db;
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

/**
 * Run `fn` inside an IMMEDIATE transaction. Commits on return, rolls back on
 * throw. `fn` receives the database handle.
 */
export function transaction(fn) {
  const handle = getDb();
  return handle.transaction(fn)(handle);
}
