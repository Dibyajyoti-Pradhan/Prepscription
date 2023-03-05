/**
 * Schema migration. Applies schema.sql idempotently (every statement is
 * CREATE ... IF NOT EXISTS), so it is safe to run on every boot. Kept separate
 * from seeding: migrate shapes the database, seed fills it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './index.js';
import { logger } from '../config/logger.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function migrate() {
  const schema = fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');
  const db = getDb();
  db.exec(schema);
  logger.info('schema migration applied');
}
