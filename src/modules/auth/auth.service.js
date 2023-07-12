/**
 * Auth domain logic: credential checks, password changes, and the signup flow
 * that provisions a brand-new clinic (tenant + admin user + seeded library) so
 * a new doctor lands in a fully functional app.
 */
import * as users from './users.repository.js';
import { Tenant, ClinicSettings } from '../../models/identity.js';
import { nextId } from '../../db/counters.js';
import { seedLibrary } from '../../db/seed.js';
import { hashPassword, verifyPassword } from '../../lib/passwords.js';
import { BadRequestError, UnauthorizedError, ConflictError } from '../../lib/errors.js';
import { SPECIALTIES } from '../clinic/clinic.constants.js';
import { nowIso, utcIso } from '../../lib/time.js';

export async function authenticate(username, password) {
  const user = await users.findUserByUsername(username);
  if (!user || !(await verifyPassword(password, user.password_hash))) return null;
  await users.touchLastLogin(user.id, utcIso());
  return user;
}

export async function changePassword(userId, currentPassword, newPassword) {
  if (String(newPassword).length < 8) {
    throw new BadRequestError('New password must be at least 8 characters');
  }
  const user = await users.findUserById(userId);
  if (!user || !(await verifyPassword(currentPassword, user.password_hash))) {
    throw new UnauthorizedError('Current password is incorrect');
  }
  await users.updatePassword(userId, await hashPassword(newPassword));
}

export async function verifyUserPassword(userId, password) {
  const user = await users.findUserById(userId);
  return !!user && verifyPassword(password, user.password_hash);
}

const USERNAME_RE = /^[a-z0-9_]+$/;

/**
 * Validate signup input and provision the clinic. Returns the new user.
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
  if (await users.usernameExists(username)) {
    throw new ConflictError(`Username '${username}' is already taken. Try another.`);
  }

  const passwordHash = await hashPassword(password);
  const ts = nowIso();

  const tenantId = await nextId('tenants');
  await Tenant.create({
    id: tenantId, slug: username, display_name: displayName, specialty,
    created_at: ts, setup_complete: 0,
  });
  const userId = await users.insertUser({
    username, password_hash: passwordHash, display_name: displayName, email,
    role: 'admin', tenant_id: tenantId, must_change_password: 0, created_at: ts,
  });
  const settingsId = await nextId('clinic_settings');
  await ClinicSettings.create({
    id: settingsId, tenant_id: tenantId, doctor_name: '', rx_prefix: 'RX',
    next_rx_number: 1, setup_complete: 0,
  });
  await seedLibrary(tenantId);

  return users.findUserById(userId);
}

export const getUser = (id) => users.findUserById(id);
