/**
 * ImageUploadCard — reusable upload/replace/delete card for
 * letterhead logo and doctor signature. Both share the same
 * shape: a preview box, filename caption, and upload/remove buttons.
 */
import { useRef, useState } from 'react';
import { api } from '../../api/client.js';
import { useToast } from '../../context/ToastContext.jsx';
import { useClinic } from '../../context/ClinicContext.jsx';
import Icon from '../../components/Icon.jsx';

/**
 * @param {object} props
 * @param {'logo'|'signature'} props.kind
 * @param {string|null}        props.filename   — from clinic.logo_filename or .signature_filename
 * @param {string}             props.title      — card heading
 * @param {string}             props.placeholder — text shown when no image
 * @param {number}             props.boxW        — preview box width in px
 * @param {number}             props.boxH        — preview box height in px
 * @param {string}             props.srcPath     — bare URL (e.g. /clinic_logo)
 * @param {string}             props.uploadPath  — API path (e.g. /clinic/logo)
 * @param {string}             props.deletePath  — API path for DELETE
 */
export default function ImageUploadCard({
  kind,
  filename,
  title,
  placeholder,
  boxW = 84,
  boxH = 84,
  srcPath,
  uploadPath,
  deletePath,
}) {
  const toast = useToast();
  const { reloadClinic } = useClinic();
  const fileRef = useRef(null);
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', f);
      await api.upload(uploadPath, fd);
      await reloadClinic();
      toast(`${title} uploaded`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setUploading(false);
      // reset so the same file can be re-selected
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDelete = async () => {
    if (!window.confirm(`Remove ${title.toLowerCase()}? You can upload a new one anytime.`)) return;
    try {
      await api.del(deletePath);
      await reloadClinic();
      toast(`${title} removed`, 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  };

  return (
    <div className="card">
      <div className="card-head">
        <h2>{title}</h2>
      </div>
      <div className="card-body" style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
        {/* Preview box */}
        <div
          style={{
            width: boxW,
            height: boxH,
            flex: `0 0 ${boxW}px`,
            borderRadius: 'var(--r-2)',
            border: '1px solid var(--rule)',
            background: 'var(--paper-pure)',
            display: 'grid',
            placeItems: 'center',
            overflow: 'hidden',
          }}
        >
          {filename ? (
            <img
              src={`${srcPath}?t=${Date.now()}`}
              alt={title}
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
            />
          ) : (
            <span style={{ fontFamily: 'var(--serif)', fontStyle: 'italic', fontSize: kind === 'logo' ? '32px' : '20px', color: 'var(--ink-faint)' }}>
              {kind === 'logo' ? '℞' : 'Sign here'}
            </span>
          )}
        </div>

        {/* Meta */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="caption">
            {filename ? (
              <>Currently: <span className="mono" style={{ color: 'var(--ink-2)' }}>{filename}</span></>
            ) : (
              <span className="muted">{placeholder}</span>
            )}
          </div>
          <div className="row" style={{ gap: '6px', marginTop: '8px' }}>
            <button
              className="btn btn-secondary btn-sm"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {filename ? 'Replace' : <><Icon name="plus" size={14} /> Upload {title.toLowerCase()}</>}
            </button>
            {filename && (
              <button
                className="btn btn-ghost btn-sm"
                style={{ color: 'var(--danger)' }}
                onClick={handleDelete}
              >
                Remove
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept=".png,.jpg,.jpeg,.gif,.webp,.svg"
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />
        </div>
      </div>
    </div>
  );
}
