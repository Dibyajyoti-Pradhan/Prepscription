#!/usr/bin/env node
/** CLI: ensure schema, then run the first-boot seed (tenant 1, admin, library). */
import { migrate } from '../src/db/migrate.js';
import { seedInitial } from '../src/db/seed.js';
import { closeDb } from '../src/db/index.js';

migrate();
seedInitial();
closeDb();
console.log('seed complete');
