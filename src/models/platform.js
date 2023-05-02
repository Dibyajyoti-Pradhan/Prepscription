/** Platform collections: audit log, feedback, product updates. */
import mongoose from 'mongoose';
import { baseOptions, idField } from './base.js';

const auditLogSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, default: 1, index: true },
    created_at: { type: String, index: true },
    level: { type: String, index: true },
    category: String,
    message: String,
    details: { type: String, default: '' },
    user_id: { type: Number, default: null },
  },
  baseOptions,
);

const feedbackSchema = new mongoose.Schema(
  {
    id: idField,
    tenant_id: { type: Number, required: true, index: true },
    user_id: { type: Number, default: null },
    user_username: String,
    user_display_name: String,
    kind: { type: String, required: true },
    title: { type: String, required: true },
    body: { type: String, required: true },
    status: { type: String, default: 'open', index: true },
    admin_reply: { type: String, default: null },
    created_at: String,
    updated_at: String,
  },
  baseOptions,
);

const productUpdateSchema = new mongoose.Schema(
  {
    id: idField,
    title: { type: String, required: true },
    body: { type: String, required: true },
    kind: { type: String, default: 'feature' },
    published_at: { type: String, index: true },
    created_by_user_id: { type: Number, default: null },
    created_at: String,
    updated_at: String,
  },
  baseOptions,
);

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
export const Feedback = mongoose.model('Feedback', feedbackSchema);
export const ProductUpdate = mongoose.model('ProductUpdate', productUpdateSchema);
