# MedRecall — Medication Safety Intelligence (MERN Stack)

Outcome-aware medication safety intelligence prototype built on the **MERN stack** (MongoDB + Mongoose, Express.js, React + Vite + Tailwind CSS, Node.js) with **Hindsight** as the long-term contextual memory layer.

> **Clinical Boundary & Disclaimer:** Clinical information-support prototype for **synthetic/demo data only**. MedRecall does not diagnose, prescribe, determine causality, or replace clinician judgement.

## Architecture & Folders

- `backend/` — Node.js + Express REST API (`/api/v1`), Mongoose models & schema versioning, JWT + refresh-session revocation & RBAC, medication normalization, versioned prescription history, longitudinal medication events ledger, structured allergies, evidence-verified recall & Hindsight Reflect claim verifier, PDF/TXT document extraction & clinician approval gate, private file streaming, de-identified institutional pattern analytics, Hindsight adapter, background outbox sync worker, Vitest suite
- `frontend/` — React 19 + Vite + TypeScript + Tailwind CSS UI (Dashboard, Patients & Timeline with Prescriptions/Allergies/Events/Incident Corrections, Medication Review Alerts, Documents & Extraction Review + Original File Download, Safety Insights, Admin User Governance & Outbox Sync/Audit Console)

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
  - `GOOGLE_CLIENT_ID=`, `GOOGLE_CLIENT_SECRET=`, `GOOGLE_CALLBACK_URL=http://localhost:8000/api/v1/auth/google/callback` (optional Google OAuth 2.0 credentials; see [docs/GOOGLE_OAUTH_SETUP.md](docs/GOOGLE_OAUTH_SETUP.md))
- **Frontend (`frontend/.env`)**:
  - `VITE_API_URL=http://localhost:8000/api/v1`

## Setup & Start Commands (Windows PowerShell)

### 1. Install Dependencies
```powershell
cd MedRecall\backend; npm install
cd ..\frontend; npm install
```

### 2. Optional: Seed & Migrate External MongoDB
If using an external `MONGODB_URI` instead of the persistent local `.local-mongodb` fallback:
```powershell
cd MedRecall\backend; npm run migrate; npm run seed
```

### 3. Run Backend & Frontend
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
- **Patient**: `patient@medrecall.demo` (linked to `P001`) → `/patient/dashboard`
- **Admin**: `admin@medrecall.demo` → `/admin/dashboard`

Includes synthetic patients `P001` (Amoxicillin reaction, discontinued & switched to Azithromycin, resolved outcomes, allergy record, prescription history, event ledger), `P002` (Metformin history + pending Lisinopril incident), and `P003`/`P004` (verified Amoxicillin signals for institutional safety insights).

## Verification Commands

```powershell
# Backend lint & full Vitest suite
cd MedRecall\backend; npm run lint; npm test

# Frontend lint, unit tests, typecheck & production build
cd MedRecall\frontend; npm run lint; npm test; npm run build
```
