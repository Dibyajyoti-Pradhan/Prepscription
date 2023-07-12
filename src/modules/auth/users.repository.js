/**
 * Data access for the `users` collection. Pure persistence — no HTTP, no
 * business rules. Returns plain objects (numeric id, no Mongo internals).
 */
import { User } from '../../models/identity.js';
import { nextId } from '../../db/counters.js';
import { CLEAN } from '../../db/repo-helpers.js';

export const findUserById = (id) => User.findOne({ id }).select(CLEAN).lean();

export const findUserByUsername = (username) =>
  User.findOne({ username }).select(CLEAN).lean();

export const usernameExists = async (username) =>
  (await User.countDocuments({ username })) > 0;

export const countUsers = () => User.countDocuments({});

export const touchLastLogin = (id, when) =>
  User.updateOne({ id }, { $set: { last_login_at: when } });

export const updatePassword = (id, hash) =>
  User.updateOne({ id }, { $set: { password_hash: hash, must_change_password: 0 } });

export async function insertUser(user) {
  const id = await nextId('users');
  await User.create({ ...user, id });
  return id;
}

export const setLastSeenUpdateId = (id, updateId) =>
  User.updateOne({ id }, { $set: { last_seen_update_id: updateId } });
