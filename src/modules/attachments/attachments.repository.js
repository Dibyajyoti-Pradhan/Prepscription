/** Data access for prescription `attachments`. Tenant-scoped. MongoDB version. */
import { Attachment } from '../../models/clinical.js';
import { nextId } from '../../db/counters.js';

const PUBLIC_SELECT = 'id original_name mime_type size_bytes label uploaded_at -_id -__v';

export const listForPrescription = (tenantId, prescriptionId) =>
  Attachment.find({ tenant_id: tenantId, prescription_id: prescriptionId })
    .select(PUBLIC_SELECT)
    .sort({ id: 1 })
    .lean();

export const getPublic = (tenantId, id) =>
  Attachment.findOne({ id, tenant_id: tenantId }).select(PUBLIC_SELECT).lean();

export const getFull = (tenantId, id) =>
  Attachment.findOne({ id, tenant_id: tenantId }).select('-_id -__v').lean();

export async function insertAttachment(row) {
  const id = await nextId('attachments');
  await Attachment.create({ ...row, id });
  return id;
}

export const deleteAttachment = (tenantId, id) =>
  Attachment.deleteOne({ id, tenant_id: tenantId });
