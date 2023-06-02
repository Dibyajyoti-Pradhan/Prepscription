/**
 * Platform-operator (super-admin) logic: tenant listing, signup capacity, and
 * the impersonation read model. Impersonation state itself lives in the session
 * and is written by the routes; this layer only reports it.
 */
import { Tenant, User } from '../../models/identity.js';
import { Patient, Prescription } from '../../models/clinical.js';
import { config } from '../../config/index.js';

/**
 * Count "doctor" tenants — those WITHOUT a super_admin user (the platform-admin
 * tenant is excluded from the seat count).
 */
export async function doctorTenantCount() {
  const superTenants = await User.distinct('tenant_id', { role: 'super_admin' });
  return Tenant.countDocuments({ id: { $nin: superTenants } });
}

export async function signupCapacity() {
  const max = Math.max(1, config.maxTenants);
  const used = await doctorTenantCount();
  return { used, max, remaining: Math.max(0, max - used), at_cap: used >= max };
}

export async function listTenants() {
  const tenants = await Tenant.find({}).select('id slug display_name specialty -_id').sort({ id: 1 }).lean();
  return Promise.all(
    tenants.map(async (t) => {
      const [patientCount, rxCount, owner] = await Promise.all([
        Patient.countDocuments({ tenant_id: t.id }),
        Prescription.countDocuments({ tenant_id: t.id }),
        User.findOne({ tenant_id: t.id }).select('username -_id').sort({ id: 1 }).lean(),
      ]);
      return {
        ...t,
        patient_count: patientCount,
        rx_count: rxCount,
        owner_username: owner?.username ?? null,
      };
    }),
  );
}

export const getTenant = (id) =>
  Tenant.findOne({ id }).select('id slug display_name -_id').lean();
