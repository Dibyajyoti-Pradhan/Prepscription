# Prepscription — Clinic / Prescription Manager (MERN)

A fast prescription and patient-management app for a doctor's clinic, built on
the **MERN** stack: **M**ongoDB, **E**xpress, **R**eact, **N**ode.

The pediatric dose calculator is a faithful port of the original clinical engine
— verified identical across 600+ cases — and the API preserves the original
contract, so behaviour matches the reference app.

## Features

- **Patients** — add / search / edit, full visit history, allergy warnings.
- **Prescription builder** — condition templates, medicine autocomplete, an
  evidence-based **dose calculator** (weight / age / fixed rules with safety
  floors and daily ceilings), vitals, clinical notes with reusable snippets.
- **Medicine library & templates** — ~180 medicines, ~160 condition templates,
  all editable in-app.
- **Print / PDF** — A4/A5 prescription with clinic letterhead, ℞ block and
  signature; bilingual English/Bengali.
- **Multi-tenant** — isolated clinics; public signup provisions a seeded clinic;
  super-admin tier for platform operations and impersonation.
- **Backup / restore**, **audit log**, **feedback**, and a **What's New** feed.

## Stack

- **Database:** MongoDB (Mongoose ODM)
- **Server:** Node.js 20+ · Express 4 (ESM) — JSON API
- **Client:** React 18 + Vite + React Router
- **Auth:** express-session (Mongo-backed) + bcrypt
- **Validation:** Zod · **Logging:** Pino

## Running

You need **Docker Desktop** (for MongoDB) and Node.js 20+.

```bash
# 1. Start MongoDB
docker compose up -d           # or: npm run mongo:up

# 2. Install + seed + run the API (port 5050)
npm install
npm run seed                   # creates schema-free collections, seeds library + admin
npm start

# 3. In another terminal, run the React client (port 5173, proxies /api → 5050)
cd client && npm install && npm run dev
```

Open http://127.0.0.1:5173 and sign in as `admin` / `changeme` (you'll be asked
to change it on first login). Override the bootstrap password with
`CLINIC_ADMIN_PASSWORD`. See `.env.example` for all configuration.

### Production build

```bash
npm run client:build           # builds client/dist
npm start                      # Express serves the API + the built client
```

When `client/dist` exists, the Express server serves the React app with an SPA
fallback, so a single process serves everything on `CLINIC_PORT`.

## Architecture

```
docker-compose.yml             MongoDB service
src/                           Express API (ESM)
  config/    env validation (zod), logger (pino)
  db/        mongoose connection, numeric-id counters, seed
  models/    mongoose schemas (identity, clinical, platform)
  lib/       pure helpers — errors, dose calc, clinical, validation, time
  middleware/ auth + tenant resolution, centralized error handler
  modules/   one folder per feature: routes → service → repository → schemas
client/                        React app (Vite)
  src/api/        fetch wrapper
  src/context/    auth, clinic, toast providers
  src/components/ shell, sidebar, shared UI
  src/screens/    one component per screen
  src/styles/     ported design system + print stylesheet
```

Each backend layer has one job: controllers parse and respond, services hold the
domain rules, repositories own the data access. Every request validates input at
the edge, resolves its tenant once from trusted session state, and routes all
errors through a single handler. Documents carry a numeric `id` (via an atomic
counters collection) so the API contract — and the React client — use small
integer ids, not ObjectIds.

## Data

Everything lives in MongoDB plus the `uploads/` folder (logos, signatures,
attachments). Use the in-app backup buttons, or `mongodump`. Drop the database
and re-run `npm run seed` to start fresh.
