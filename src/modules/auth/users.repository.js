/**
 * Data access for the `users` table. Pure persistence — no HTTP, no business
 * rules. Returns plain row objects or null.
 */
import { getDb } from '../../db/index.js';

export const findUserById = (id) =>
  getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) ?? null;

export const findUserByUsername = (username) =>
  getDb().prepare('SELECT * FROM users WHERE username = ?').get(username) ?? null;

export const usernameExists = (username) =>
  !!getDb().prepare('SELECT 1 FROM users WHERE username = ?').get(username);

export const countUsers = () =>
  getDb().prepare('SELECT COUNT(*) AS c FROM users').get().c;

export const touchLastLogin = (id, when) =>
  getDb().prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(when, id);

export const updatePassword = (id, hash) =>
  getDb()
    .prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?')
    .run(hash, id);

export const insertUser = (user) =>
  getDb()
    .prepare(
      `INSERT INTO users (username, password_hash, display_name, email, role,
                          tenant_id, must_change_password, created_at)
       VALUES (@username,@password_hash,@display_name,@email,@role,
               @tenant_id,@must_change_password,@created_at)`,
    )
    .run(user);

export const setLastSeenUpdateId = (id, updateId) =>
  getDb().prepare('UPDATE users SET last_seen_update_id = ? WHERE id = ?').run(updateId, id);
