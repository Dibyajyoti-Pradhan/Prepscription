#!/usr/bin/env node
/** CLI: connect to MongoDB and run the first-boot seed (tenant 1, admin, library). */
import { connectDb, closeDb } from '../src/db/index.js';
import { seedInitial } from '../src/db/seed.js';

await connectDb();
await seedInitial();
await closeDb();
console.log('seed complete');
