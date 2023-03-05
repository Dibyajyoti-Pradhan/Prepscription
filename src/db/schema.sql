-- Database schema for the Prescription / Patient Manager.
-- Owned by the application; applied idempotently on startup by db/migrate.js.
-- Multi-tenant: every clinical row carries a tenant_id; the app filters every
-- query by the resolving tenant. SQLite, WAL mode, foreign keys enforced.

CREATE TABLE IF NOT EXISTS tenants (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    slug            TEXT NOT NULL UNIQUE,
    display_name    TEXT NOT NULL,
    specialty       TEXT,
    created_at      TEXT NOT NULL,
    setup_complete  INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    username        TEXT NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    display_name    TEXT,
    email           TEXT,
    role            TEXT NOT NULL DEFAULT 'admin',
    tenant_id       INTEGER NOT NULL DEFAULT 1,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    last_seen_update_id  INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    last_login_at   TEXT
);

CREATE TABLE IF NOT EXISTS clinic_settings (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id       INTEGER NOT NULL DEFAULT 1,
    doctor_name     TEXT NOT NULL,
    qualifications  TEXT,
    registration_no TEXT,
    specialty       TEXT,
    clinic_name     TEXT,
    clinic_address  TEXT,
    clinic_phone    TEXT,
    clinic_email    TEXT,
    consult_timings TEXT,
    footer_note     TEXT,
    rx_prefix       TEXT DEFAULT 'RX',
    next_rx_number  INTEGER DEFAULT 1,
    setup_complete  INTEGER DEFAULT 0,
    logo_filename   TEXT DEFAULT '',
    signature_filename TEXT DEFAULT '',
    unit_weight     TEXT DEFAULT 'kg',
    unit_height     TEXT DEFAULT 'cm',
    unit_temp       TEXT DEFAULT '°F',
    position        TEXT DEFAULT '',
    letterhead_reserve_mm INTEGER DEFAULT 40,
    doctor_name_bn      TEXT DEFAULT '',
    qualifications_bn   TEXT DEFAULT '',
    specialty_bn        TEXT DEFAULT '',
    clinic_name_bn      TEXT DEFAULT '',
    clinic_address_bn   TEXT DEFAULT '',
    consult_timings_bn  TEXT DEFAULT '',
    footer_note_bn      TEXT DEFAULT '',
    position_bn         TEXT DEFAULT '',
    UNIQUE(tenant_id)
);

CREATE TABLE IF NOT EXISTS patients (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    sex           TEXT,
    dob           TEXT,
    age_text      TEXT,
    phone         TEXT,
    address       TEXT,
    allergies     TEXT,
    notes         TEXT,
    preferred_lang TEXT DEFAULT 'en',
    tenant_id     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_patient_name   ON patients(name);
CREATE INDEX IF NOT EXISTS idx_patient_phone  ON patients(phone);
CREATE INDEX IF NOT EXISTS idx_patient_tenant ON patients(tenant_id);

CREATE TABLE IF NOT EXISTS medicines (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    form            TEXT,
    strength        TEXT,
    default_dose    TEXT,
    default_dose_bn TEXT DEFAULT '',
    dose_rule_json  TEXT DEFAULT '',
    notes           TEXT,
    notes_bn        TEXT DEFAULT '',
    system_managed  INTEGER NOT NULL DEFAULT 1,
    hidden          INTEGER NOT NULL DEFAULT 0,
    tenant_id       INTEGER NOT NULL DEFAULT 1,
    created_at      TEXT NOT NULL,
    UNIQUE(tenant_id, name, form, strength)
);
CREATE INDEX IF NOT EXISTS idx_medicine_name   ON medicines(name);
CREATE INDEX IF NOT EXISTS idx_medicine_tenant ON medicines(tenant_id);

CREATE TABLE IF NOT EXISTS templates (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    name              TEXT NOT NULL,
    category          TEXT,
    chief_complaints  TEXT,
    diagnosis         TEXT,
    investigations    TEXT,
    advice            TEXT,
    items_json        TEXT NOT NULL DEFAULT '[]',
    lang              TEXT DEFAULT 'en',
    chief_complaints_bn TEXT DEFAULT '',
    diagnosis_bn      TEXT DEFAULT '',
    investigations_bn TEXT DEFAULT '',
    advice_bn         TEXT DEFAULT '',
    items_json_bn     TEXT DEFAULT '',
    system_managed    INTEGER NOT NULL DEFAULT 1,
    tenant_id         INTEGER NOT NULL DEFAULT 1,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL,
    UNIQUE(tenant_id, name)
);
CREATE INDEX IF NOT EXISTS idx_template_name   ON templates(name);
CREATE INDEX IF NOT EXISTS idx_template_tenant ON templates(tenant_id);

CREATE TABLE IF NOT EXISTS prescriptions (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    rx_number          TEXT NOT NULL,
    patient_id         INTEGER NOT NULL,
    visit_date         TEXT NOT NULL,
    weight             TEXT,
    height             TEXT,
    temperature        TEXT,
    bp                 TEXT,
    pulse              TEXT,
    spo2               TEXT,
    chief_complaints   TEXT,
    history            TEXT,
    examination        TEXT,
    diagnosis          TEXT,
    investigations     TEXT,
    items_json         TEXT NOT NULL DEFAULT '[]',
    advice             TEXT,
    follow_up          TEXT,
    lang               TEXT DEFAULT 'en',
    tenant_id          INTEGER NOT NULL DEFAULT 1,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL,
    FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
    UNIQUE(tenant_id, rx_number)
);
CREATE INDEX IF NOT EXISTS idx_rx_patient      ON prescriptions(patient_id);
CREATE INDEX IF NOT EXISTS idx_rx_date         ON prescriptions(visit_date);
CREATE INDEX IF NOT EXISTS idx_rx_tenant       ON prescriptions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_rx_patient_date ON prescriptions(patient_id, visit_date DESC);

CREATE TABLE IF NOT EXISTS snippets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    field       TEXT NOT NULL,
    title       TEXT NOT NULL,
    body        TEXT NOT NULL,
    use_count   INTEGER DEFAULT 0,
    lang        TEXT DEFAULT 'en',
    title_bn    TEXT DEFAULT '',
    body_bn     TEXT DEFAULT '',
    system_managed INTEGER NOT NULL DEFAULT 1,
    tenant_id   INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_snippet_field ON snippets(field);

CREATE TABLE IF NOT EXISTS attachments (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    prescription_id INTEGER NOT NULL,
    filename        TEXT NOT NULL,
    original_name   TEXT NOT NULL,
    mime_type       TEXT,
    size_bytes      INTEGER,
    label           TEXT,
    tenant_id       INTEGER NOT NULL DEFAULT 1,
    uploaded_at     TEXT NOT NULL,
    FOREIGN KEY (prescription_id) REFERENCES prescriptions(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_attach_rx ON attachments(prescription_id);

CREATE TABLE IF NOT EXISTS audit_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at  TEXT NOT NULL,
    level       TEXT NOT NULL,
    category    TEXT NOT NULL,
    message     TEXT NOT NULL,
    details     TEXT,
    user_id     INTEGER,
    tenant_id   INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_level   ON audit_log(level);

CREATE TABLE IF NOT EXISTS feedback (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id         INTEGER NOT NULL,
    user_id           INTEGER,
    user_username     TEXT,
    user_display_name TEXT,
    kind              TEXT NOT NULL,
    title             TEXT NOT NULL,
    body              TEXT NOT NULL,
    status            TEXT NOT NULL DEFAULT 'open',
    admin_reply       TEXT,
    created_at        TEXT NOT NULL,
    updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_tenant  ON feedback(tenant_id);
CREATE INDEX IF NOT EXISTS idx_feedback_status  ON feedback(status);
CREATE INDEX IF NOT EXISTS idx_feedback_created ON feedback(created_at);

CREATE TABLE IF NOT EXISTS product_updates (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    title              TEXT NOT NULL,
    body               TEXT NOT NULL,
    kind               TEXT NOT NULL DEFAULT 'feature',
    published_at       TEXT NOT NULL,
    created_by_user_id INTEGER,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_product_updates_published ON product_updates(published_at);

CREATE TABLE IF NOT EXISTS schema_migrations (
    token       TEXT PRIMARY KEY,
    applied_at  TEXT NOT NULL,
    note        TEXT
);
