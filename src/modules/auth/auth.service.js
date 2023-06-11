/**
 * Auth domain logic: credential checks, password changes, and the signup flow
 * that provisions a brand-new clinic (tenant + admin user + seeded library) in
 * one transaction so a new doctor lands in a fully functional app.
 */
import * as users from './users.repository.js';
import { getDb, transaction } from '../../db/index.js';
import { seedLibrary } from '../../db/seed.js';
import { hashPassword, verifyPassword } from '../../lib/passwords.js';
import { BadRequestError, UnauthorizedError, ConflictError } from '../../lib/errors.js';
import { SPECIALTIES } from '../clinic/clinic.constants.js';
import { nowIso, utcIso } from '../../lib/time.js';

export async function authenticate(username, password) {
  const user = users.findUserByUsername(username);
  if (!user || !(await verifyPassword(password, user.password_hash))) return null;
  users.touchLastLogin(user.id, utcIso());
  return user;
}

export async function changePassword(userId, currentPassword, newPassword) {
  if (String(newPassword).length < 8) {
    throw new BadRequestError('New password must be at least 8 characters');
  }
  const user = users.findUserById(userId);
  if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
    throw new UnauthorizedError('Current password is incorrect');
  }
  users.updatePassword(userId, await hashPassword(newPassword));
}

export async function verifyUserPassword(userId, password) {
  const user = users.findUserById(userId);
  return !!user && verifyPassword(password, user.password_hash);
}

const USERNAME_RE = /^[a-z0-9_]+$/;

/**
 * Validate signup input and provision the clinic. Returns the new user row.
 * @throws BadRequestError | ConflictError on invalid input / taken username
 */
export async function signup(form) {
  const displayName = String(form.display_name ?? '').trim();
  const username = String(form.username ?? '').trim().toLowerCase();
  const email = String(form.email ?? '').trim();
  const specialty = String(form.specialty ?? '').trim();
  const password = String(form.password ?? '');
  const confirm = String(form.confirm ?? '');

  if (!displayName) throw new BadRequestError("Doctor's name is required.");
  if (!username || !USERNAME_RE.test(username)) {
    throw new BadRequestError('Username must be letters / numbers / underscores.');
  }
  if (!SPECIALTIES.includes(specialty)) throw new BadRequestError('Please pick your specialty.');
  if (password.length < 8) throw new BadRequestError('Password must be at least 8 characters.');
  if (password !== confirm) throw new BadRequestError("Passwords don't match.");
  if (users.usernameExists(username)) {
    throw new ConflictError(`Username '${username}' is already taken. Try another.`);
  }

  const passwordHash = await hashPassword(password);
  const ts = nowIso();

  const newUserId = transaction((db) => {
    const tenantId = db
      .prepare(
        `INSERT INTO tenants (slug, display_name, specialty, created_at, setup_complete)
         VALUES (?, ?, ?, ?, 0)`,
      )
      .run(username, displayName, specialty, ts).lastInsertRowid;

    const uid = users.insertUser({
      username, password_hash: passwordHash, display_name: displayName, email,
      role: 'admin', tenant_id: tenantId, must_change_password: 0, created_at: ts,
    }).lastInsertRowid;

    db.prepare(
      `INSERT INTO clinic_settings (tenant_id, doctor_name, rx_prefix, next_rx_number, setup_complete)
       VALUES (?, '', 'RX', 1, 0)`,
    ).run(tenantId);

    seedLibrary(tenantId);
    return uid;
  });

  return users.findUserById(newUserId);
}

export const getUser = (id) => users.findUserById(id);
