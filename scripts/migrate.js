#!/usr/bin/env node
/** CLI: apply the schema migration, then exit. */
import { migrate } from '../src/db/migrate.js';
import { closeDb } from '../src/db/index.js';

migrate();
closeDb();
console.log('migration complete');
