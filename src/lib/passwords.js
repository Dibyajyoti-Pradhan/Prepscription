/**
 * Password hashing. Thin wrapper over bcrypt so the cost factor and the
 * hash/verify calls live in one place. Async by design — bcrypt is CPU-bound,
 * and bcryptjs yields between rounds to keep the event loop responsive.
 */
import bcrypt from 'bcryptjs';

const SALT_ROUNDS = 12;

export const hashPassword = (plain) => bcrypt.hash(String(plain), SALT_ROUNDS);

export const verifyPassword = (plain, hash) => {
  if (!hash) return Promise.resolve(false);
  return bcrypt.compare(String(plain), String(hash));
};
