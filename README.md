# Prepscription — Clinic / Prescription Manager (Node.js)

A fast, self-contained prescription and patient-management app for a doctor's
clinic. Runs on a single machine — one SQLite file, no external services.

This is the **Node.js backend** rewrite of the original Flask application. The
HTTP/JSON API and the server-rendered pages are byte-for-byte compatible with
the original, so the same vanilla-JavaScript front-end runs unchanged on top of
it. The pediatric dose calculator is a faithful port — verified identical to the
original across 600+ cases.

## Features

- **Patients** — add / search / edit, full visit history, allergy warnings.
- **Prescription builder** — condition templates, medicine autocomplete, and an
  evidence-based **dose calculator** (weight / age / fixed rules with safety
  floors and daily ceilings).
- **Medicine library & templates** — ~180 seeded medicines and ~160 condition
  templates, all editable from the UI.
- **Snippets** — reusable text for every clinical-note field.
- **Print / PDF** — A4/A5 prescription with clinic letterhead, ℞ block and
  signature (server-rendered, bilingual English/Bengali).
- **Bilingual** — parallel English/Bengali fields throughout.
- **Multi-tenant** — each clinic is isolated; public signup provisions a fully
  seeded clinic. Super-admin tier for platform operations and impersonation.
- **Backup / restore** — per-clinic JSON export and whole-database backup.
- **Audit log**, **feedback**, and a **What's New** product-updates feed.

## Tech

- **Runtime:** Node.js 20+ (ES Modules)
- **Web:** Express 4
- **Database:** SQLite via better-sqlite3 (WAL mode)
- **Views:** Nunjucks (Jinja-compatible)
- **Validation:** Zod · **Logging:** Pino · **Auth:** express-session + bcrypt

## Running

```bash
npm install
npm run seed     # create schema + seed the clinical library and admin user
npm start        # http://127.0.0.1:5050
```

First boot creates an `admin` user with password `changeme` (you'll be asked to
change it on first login). Override via `CLINIC_ADMIN_PASSWORD`. See
`.env.example` for all configuration.

```bash
npm run dev      # watch mode
npm test         # unit tests (node --test)
```

## Architecture

Feature-based, layered, small files:

```
src/
  config/      env validation (zod), logger (pino), view engine
  db/          connection, schema.sql, migrate, seed
  lib/         pure helpers — errors, dose calc, clinical, validation, time
  middleware/  auth + tenant resolution, centralized error handler
  modules/     one folder per feature:
    <feature>/ <feature>.routes.js     thin HTTP controllers
               <feature>.service.js     business logic
               <feature>.repository.js  data access (prepared statements)
               <feature>.schemas.js     request validation
  views/       Nunjucks templates (index, login, signup, print, ...)
  public/      front-end assets (served at /static)
```

Each layer has one job: controllers parse and respond, services hold the domain
rules, repositories own the SQL. Every request validates its input at the edge,
resolves its tenant once from trusted session state, and routes all errors
through a single handler. See `CONTRIBUTING`-style notes in the module files.

## Data

Everything lives in `clinic.db` (SQLite) plus the `uploads/` folder. Back up by
copying both, or use the in-app backup buttons. Delete `clinic.db` and re-run
`npm run seed` to start fresh.
