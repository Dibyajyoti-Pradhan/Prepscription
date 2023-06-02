/**
 * Attachment domain logic: validate the owning prescription and file type,
 * store the bytes under uploads/<prescriptionId>/<uuid><ext>, and track metadata
 * in the database. Files are kept on disk (not in MongoDB) so large lab reports
 * never bloat the database or a backup.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import * as repo from './attachments.repository.js';
import { getRaw as getPrescription } from '../prescriptions/prescriptions.repository.js';
import { config } from '../../config/index.js';
import { nowIso } from '../../lib/time.js';
import { NotFoundError, BadRequestError } from '../../lib/errors.js';

export const list = (tenantId, prescriptionId) =>
  repo.listForPrescription(tenantId, prescriptionId);

export async function upload(tenantId, prescriptionId, file, label) {
  if (!file || !file.originalname) throw new BadRequestError('no file');
  if (!(await getPrescription(tenantId, prescriptionId))) {
    throw new NotFoundError('prescription not found');
  }
  const originalName = path.basename(file.originalname);
  const ext = path.extname(originalName).toLowerCase();
  if (!config.upload.allowedExt.includes(ext)) {
    throw new BadRequestError(`file type ${ext || '(none)'} not allowed`);
  }

  const dir = path.join(config.paths.uploads, String(prescriptionId));
  fs.mkdirSync(dir, { recursive: true });
  const storedName = `${randomUUID().replace(/-/g, '')}${ext}`;
  fs.writeFileSync(path.join(dir, storedName), file.buffer);

  const id = await repo.insertAttachment({
    prescription_id: prescriptionId,
    filename: storedName,
    original_name: originalName,
    mime_type: file.mimetype || 'application/octet-stream',
    size_bytes: file.size ?? file.buffer.length,
    label: (label || '').trim(),
    tenant_id: tenantId,
    uploaded_at: nowIso(),
  });
  return repo.getPublic(tenantId, id);
}

/** Resolve an attachment to an on-disk path for streaming back to the client. */
export async function resolveFile(tenantId, id) {
  const row = await repo.getFull(tenantId, id);
  if (!row) throw new NotFoundError('attachment not found');
  const filePath = path.join(config.paths.uploads, String(row.prescription_id), row.filename);
  if (!fs.existsSync(filePath)) throw new NotFoundError('file missing');
  return { row, filePath };
}

export async function remove(tenantId, id) {
  const row = await repo.getFull(tenantId, id);
  if (!row) throw new NotFoundError('attachment not found');
  const filePath = path.join(config.paths.uploads, String(row.prescription_id), row.filename);
  try {
    fs.unlinkSync(filePath);
  } catch {
    // best-effort: the row goes regardless
  }
  await repo.deleteAttachment(tenantId, id);
}
