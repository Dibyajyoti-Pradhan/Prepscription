/**
 * Platform-operator (super-admin) logic: tenant listing, signup capacity, and
 * the impersonation read model. Impersonation state itself lives in the session
 * and is written by the routes; this layer only reports it.
 */
import { getDb } from '../../db/index.js';
import { config } from '../../config/index.js';

/**
 * Count "doctor" tenants — those WITHOUT a super_admin user (the platform-admin
 * tenant is excluded from the seat count).
 */
export function doctorTenantCount() {
  return getDb()
    .prepare(
      `SELECT COUNT(*) AS c FROM tenants t
       WHERE NOT EXISTS (
         SELECT 1 FROM users u WHERE u.tenant_id = t.id AND u.role = 'super_admin')`,
    )
    .get().c;
}

export function signupCapacity() {
  const max = Math.max(1, config.maxTenants);
  const used = doctorTenantCount();
  return { used, max, remaining: Math.max(0, max - used), at_cap: used >= max };
}

export function listTenants() {
  return getDb()
    .prepare(
      `SELECT t.id, t.slug, t.display_name, t.specialty,
              (SELECT COUNT(*) FROM patients p WHERE p.tenant_id = t.id)      AS patient_count,
              (SELECT COUNT(*) FROM prescriptions r WHERE r.tenant_id = t.id) AS rx_count,
              (SELECT username FROM users u WHERE u.tenant_id = t.id ORDER BY u.id LIMIT 1) AS owner_username
       FROM tenants t ORDER BY t.id`,
    )
    .all();
}

export const getTenant = (id) =>
  getDb().prepare('SELECT id, slug, display_name FROM tenants WHERE id = ?').get(id) ?? null;
