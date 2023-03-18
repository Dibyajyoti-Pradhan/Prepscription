/**
 * Synchronous password hashing — for STARTUP/SEED only (bootstrapping the
 * admin user), never the request path. Seeding runs once before the server
 * accepts traffic, so blocking briefly here is fine; request handlers use the
 * async `hashPassword`/`verifyPassword` from passwords.js instead.
 */
import bcrypt from 'bcryptjs';

export const hashPasswordSync = (plain) => bcrypt.hashSync(String(plain), 12);
