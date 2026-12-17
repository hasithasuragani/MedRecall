# MedRecall — Medication Safety Intelligence (MERN Stack)

Outcome-aware medication safety intelligence prototype built on the **MERN stack** (MongoDB + Mongoose, Express.js, React + Vite + Tailwind CSS, Node.js) with **Hindsight** as the long-term contextual memory layer.

> **Clinical Boundary & Disclaimer:** Clinical information-support prototype for **synthetic/demo data only**. MedRecall does not diagnose, prescribe, determine causality, or replace clinician judgement.

## Architecture & Folders

- `backend/` — Node.js + Express REST API (`/api/v1`), Mongoose models & schema versioning (`1.2.0`), JWT + refresh-session revocation, Google OAuth 2.0 PKCE & ID-token verification, centralized 4-role RBAC (`DOCTOR`, `PHARMACIST`, `PATIENT`, `ADMIN`), 1-to-1 patient linking tokens, Patient Portal API (`/patient-portal/*`), medication normalization, versioned prescription history, longitudinal medication events ledger, structured allergies, evidence-verified recall & Hindsight Reflect claim verifier, PDF/TXT document extraction & clinician approval gate, private file streaming, de-identified institutional pattern analytics (Admin governance), Hindsight adapter, tenant-scoped outbox sync worker, Vitest suite
- `frontend/` — React 19 + Vite + TypeScript + Tailwind CSS UI with dedicated role-scoped sidebars & dashboards (`Doctor`, `Pharmacist`, `Patient`, `Admin`), Google Sign-In & Patient Registration/Onboarding, Patient Portal (profile, medications, allergies, timeline, experience reporting, documents), Clinical Workflows, and Admin Governance Console

## Environment Variables

Copy `.env.example` to `.env` in `backend/` and `frontend/` (optional for local hackathon development; defaults work out of the box):

- **Backend (`backend/.env`)**:
  - `PORT=8000`
  - `MONGODB_URI=` (leave empty in development for persistent local WiredTiger MongoDB stored at `MONGODB_LOCAL_DATA_DIR=./.local-mongodb`, or set a local/Atlas `mongodb://...` URI; required in `NODE_ENV=production`)
  - `MONGODB_LOCAL_DATA_DIR=./.local-mongodb`
  - `ALLOW_SYNTHETIC_SEED=true` (auto-seeds synthetic demo accounts & patients `P001`–`P004` when running without external `MONGODB_URI`)
  - `MEMORY_SYNC_INTERVAL_MS=15000` (background outbox polling interval)
  - `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`
  - `HINDSIGHT_BASE_URL=http://localhost:8888`, `HINDSIGHT_API_KEY=`, `HINDSIGHT_TIMEOUT_SECONDS=1.5`
  - `UPLOAD_DIR=./uploads`, `UPLOAD_MAX_BYTES=10485760`
  - `LLM_API_KEY=`, `LLM_API_BASE_URL=`, `LLM_MODEL=` (optional OpenAI-compatible extractor; deterministic local extractor used as guarded fallback)
  - `PATTERN_MIN_CASE_THRESHOLD=3`
  - `CORS_ORIGIN=http://localhost:5173`, `FRONTEND_URL=http://localhost:5173`
  - `GOOGLE_CLIENT_ID=`, `GOOGLE_CLIENT_SECRET=`, `GOOGLE_REDIRECT_URI=http://localhost:8000/api/v1/auth/google/callback`
- **Frontend (`frontend/.env`)**:
  - `VITE_API_URL=http://localhost:8000/api/v1`
  - `VITE_GOOGLE_CLIENT_ID=` (optional)

## Setup & Start Commands (Windows PowerShell)

### 1. Install Dependencies
```powershell
cd MedRecall\backend; npm install
cd ..\frontend; npm install
```

### 2. Optional: Seed or Migrate External MongoDB
If using an external `MONGODB_URI` instead of the persistent local `.local-mongodb` fallback:
```powershell
cd MedRecall\backend; npm run migrate; npm run seed
```

### 3. Google OAuth 2.0 Setup (Optional)
Set in `MedRecall\backend\.env` (never expose `GOOGLE_CLIENT_SECRET` to the frontend):
- `GOOGLE_CLIENT_ID=<your-google-oauth-client-id>`
- `GOOGLE_CLIENT_SECRET=<your-google-oauth-client-secret>`
- `GOOGLE_REDIRECT_URI=http://localhost:8000/api/v1/auth/google/callback`
- `FRONTEND_URL=http://localhost:5173`

### 4. Run Backend & Frontend
Terminal 1 (API on `http://localhost:8000`):
```powershell
cd MedRecall\backend; npm run dev
```

Terminal 2 (React + Vite UI on `http://localhost:5173`):
```powershell
cd MedRecall\frontend; npm run dev
```

## Synthetic Demo Accounts (Password: `Pass@1234`)

- **Doctor**: `doctor@medrecall.demo` → `/doctor/dashboard`
- **Pharmacist**: `pharmacist@medrecall.demo` → `/pharmacist/dashboard`
- **Patient (Linked to P001)**: `patient@medrecall.demo` → `/patient/dashboard`
- **Admin**: `admin@medrecall.demo` → `/admin/dashboard`

Includes synthetic patients `P001` (Ananya Sharma — Amoxicillin reaction, discontinued & switched to Azithromycin active prescription, resolved outcomes, allergy record, prescription history, event ledger), `P002` (Metformin history + pending Lisinopril incident), and `P003`/`P004` (verified Amoxicillin signals for institutional safety insights).

## Verification Commands

```powershell
# Backend lint & full Vitest suite
cd MedRecall\backend; npm run lint; npm test

# Frontend lint, typecheck & production build
cd MedRecall\frontend; npm run lint; npm run build
```
