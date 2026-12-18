# MEDRECALL — COMPLETE PROJECT AUDIT & TECHNICAL DISCOVERY

**Audit Date:** 2026-12-18  
**Audit Scope:** Full-stack inspection-only audit of `c:\Users\Srinivas\Desktop\med\MedRecall` (codebase, database schemas, synthetic seed data, live data flow, Hindsight & AI pipelines, external medical knowledge, security/RBAC, UI/UX, and automated verification).  
**Status Labels Used Throughout:** `IMPLEMENTED` · `PARTIALLY IMPLEMENTED` · `MOCKED` · `HARDCODED` · `NOT IMPLEMENTED` · `NEEDS VERIFICATION`

> **Strict Factuality Note:** Every file path, symbol name, route, schema index, package version, bug, and test result in Sections 1–19 is confirmed directly against the codebase and live command execution. Sections 20–22 present architectural recommendations and a gap-closure roadmap based on those findings.

---

## 1. Executive Summary

**MedRecall** is an outcome-aware medication safety and clinical memory MERN application (**MongoDB + Mongoose, Express.js, React 19 + TypeScript + Vite + Tailwind CSS, Node.js**) integrated with **Hindsight** over HTTP (`PUT/POST /v1/default/banks/...`) via an idempotent transactional outbox (`MemorySync`).

### High-Level Verdict

| Area | Current State | Key Evidence |
| :--- | :--- | :--- |
| **Core Clinical Ledger & Workflows** | `IMPLEMENTED` | Full versioned prescriptions (`Prescription` + `PrescriptionHistory`), longitudinal `MedicationEvent` timeline, `MedicationIncident` verification (`CLINICIAN`/`PHARMACIST`/`PATIENT_REPORTED`/`DOCUMENT_EXTRACTED`), `Intervention`, `Outcome`, `PatientAllergy`, `Document` + `DocumentExtraction`. |
| **Authentication, RBAC & Google OAuth 2.0** | `IMPLEMENTED` | 4 active roles (`DOCTOR`, `PHARMACIST`, `PATIENT`, `ADMIN`), JWT access (`30m`) + SHA-256 hashed refresh tokens (`7d`) with DB revocation, server-side Google OAuth 2.0 (`S256` PKCE + HMAC-signed `HttpOnly` cookie + OIDC `nonce` + backend ID token validation), single-use expiring `PatientLinkToken` chart linking. *(Live Google OAuth login requires external `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in `backend/.env` — currently `NEEDS VERIFICATION` end-to-end against live Google servers.)* |
| **Patient Portal** | `IMPLEMENTED` *(1 bug)* | Dedicated `/patient/*` portal (onboarding/token-link, dashboard, read-only profile, grouped prescriptions, allergies, `JourneyTimeline`, document upload/download, self-reported experiences, account/password/Google linking). **Bug:** `POST /api/v1/patient/experiences` fails with `400 VALIDATION_ERROR` for brand-new patients with zero prior clinical encounters because `patientPortalRoutes.js:721` passes `clinicianId: null` while `Encounter.js:8` requires `clinicianId`. |
| **Hindsight Integration** | `PARTIALLY IMPLEMENTED` | Patient-isolated Retain (`RETAIN_EXPERIENCE`), Reconcile, Recall, and Reflect are implemented with fail-safe `UNAVAILABLE` vs `EMPTY` vs `PARTIAL` states and MongoDB `source_incident_id` checking. However: post-verification interventions/outcomes do **not** trigger Hindsight re-sync, `reconcilePatientMemory` appends `_v2` without removing `_v1`, the institutional bank is **write-only**, allergies/prescriptions are not retained, and `Reflect` verification only checks IDs + the word `"confirmed"`. |
| **External Medical Knowledge (FDA/FAERS/RxNorm/DailyMed/DDI)** | `NOT IMPLEMENTED` | **Zero** external clinical datasets or drug-knowledge APIs exist in the codebase. Medication normalization (`medNormalizer.js`) is a **hardcoded 13-entry** `BRAND_TO_INGREDIENT` dictionary + MongoDB `Medication` regex lookup (5 seeded drugs). |
| **Patient-Specific Intelligence Engine** | `PARTIALLY IMPLEMENTED` | `recallService.runMedicationReview` checks exact normalized-ingredient allergies, patient incidents, and Hindsight Recall/Reflect for a manually chosen medication. It does **not** combine demographics, medical history, active concurrent prescriptions, drug classes/cross-reactivity (e.g., `amoxicillin` allergy misses `amoxicillin-clavulanate`), DDIs, contraindications, or external evidence. |
| **Synthetic & Live Data** | Mixed (`IMPLEMENTED` live persistence + auto-seeded `SYNTHETIC` dev data) | All dashboards and portals read/write live MongoDB (persisted in `backend/.local-mongodb` when `MONGODB_URI` is empty). Development startup auto-seeds `"MedRecall Demo General Hospital"`, 4 demo users, 5 drugs, and `P001`–`P004` when `ALLOW_SYNTHETIC_SEED=true` and `MONGODB_URI` is blank. Landing page (`RecallPreview.tsx`) uses `HARDCODED` illustrative data. |
| **Automated Quality Checks** | Passing (`IMPLEMENTED`) | Backend: `eslint src tests` (`0` errors), `vitest run` (`7` files, `24/24` tests pass). Frontend: `eslint src` (`0` errors), `vitest run` (`1` file, `6/6` tests pass), `tsc -b && vite build` (`1,668` modules built, chunk-size warning >500 kB). |

---

## 2. Actual Project Architecture

MedRecall is a **two-tier modular monolith (React SPA + Express REST API)** backed by **MongoDB (22 Mongoose collections)**, **local filesystem upload storage**, an in-process **background polling worker (`memorySyncWorker`)**, and optional HTTP connections to **Hindsight** and an **OpenAI-compatible LLM endpoint**.

```mermaid
flowchart TB
  subgraph Client["Frontend (React 19 + Vite 6 + Tailwind 3)"]
    LP["LandingPage (GSAP + Three.js DnaHelix + Vanta + Lenis)"]
    AUTHUI["LoginPage & ProfilePage (Email/Pass + Google OAuth)"]
    DOC["Doctor & Pharmacist Workspace"]
    PAT["Patient Portal (/patient/*)"]
    ADM["Admin Console & Insights (/admin/*)"]
  end

  subgraph API["Backend Express REST API (/api/v1)"]
    MW["Helmet · CORS · RequestId · Rate Limiters · JWT & RBAC Guards"]
    RT["9 Route Modules (70 HTTP Endpoints)"]
    SVC["Services: Recall · Google OAuth · Extractor · Pattern Analytics · MedNormalizer · Audit · Event · Seed · Migration"]
    WRK["MemorySync Outbox Worker (Startup + setInterval 15s)"]
  end

  subgraph Storage["Local Persistence & External Services"]
    MDB[("MongoDB / Mongoose (22 Collections)\nDev fallback: Persistent WiredTiger in .local-mongodb")]
    FS["Private Disk Storage (backend/uploads/*.pdf|txt)\nUUID filenames + SHA-256 checksum"]
    HS["Hindsight HTTP API (Optional)\n/health · /v1/default/banks/..."]
    LLM["OpenAI-Compatible LLM API (Optional)\nPOST /chat/completions"]
    OAUTH["Google OAuth 2.0 & OIDC (Optional)\ngoogle-auth-library"]
  end

  AUTHUI & DOC & PAT & ADM -->|Bearer JWT + Refresh Flow| MW --> RT --> SVC
  SVC -->|Mongoose| MDB
  RT -->|Multer Upload / File Stream| FS
  SVC -->|POST verify / approve| MDB
  WRK -->|Atomic Claim & Exponential Backoff| MDB
  WRK -->|Retain / Reconcile| HS
  SVC -->|Recall / Reflect| HS
  SVC -->|Optional Extraction| LLM
  RT -->|OAuth Code Exchange & ID Token Verify| OAUTH
```

---

## 3. Complete Folder Structure

*(Excludes `node_modules`, `.git`, `.local-mongodb`, and `dist` build output.)*

```text
MedRecall/
├── .env.example
├── .gitignore
├── 01_PRD_MedRecall.docx
├── 02_SRS_MedRecall.docx
├── 03_System_Architecture.docx
├── MedRecall_Demo_1080p.mp4                (gitignored local media)
├── MedRecall_Demo_1080p_silent.mp4         (gitignored local media)
├── MedRecall_Thumbnail_16x9.jpg            (gitignored local media)
├── README.md
├── docs/
│   ├── .gitkeep
│   └── GOOGLE_OAUTH_SETUP.md
├── backend/
│   ├── .env.example
│   ├── eslint.config.js
│   ├── package.json
│   ├── package-lock.json
│   ├── uploads/
│   │   └── f9e950c0-16cd-488f-828a-c74062c1725a.txt
│   ├── src/
│   │   ├── app.js
│   │   ├── server.js
│   │   ├── config/
│   │   │   ├── db.js
│   │   │   ├── env.js
│   │   │   └── logger.js
│   │   ├── integrations/
│   │   │   └── hindsightClient.js
│   │   ├── middleware/
│   │   │   ├── auth.js
│   │   │   ├── errorHandler.js
│   │   │   └── requestId.js
│   │   ├── models/
│   │   │   ├── AuditLog.js
│   │   │   ├── ClinicianReview.js
│   │   │   ├── Document.js
│   │   │   ├── DocumentExtraction.js
│   │   │   ├── Encounter.js
│   │   │   ├── Hospital.js
│   │   │   ├── Intervention.js
│   │   │   ├── Medication.js
│   │   │   ├── MedicationEvent.js
│   │   │   ├── MedicationIncident.js
│   │   │   ├── MedicationReview.js
│   │   │   ├── MemoryBank.js
│   │   │   ├── MemorySync.js
│   │   │   ├── Outcome.js
│   │   │   ├── Patient.js
│   │   │   ├── PatientAllergy.js
│   │   │   ├── PatientLinkToken.js
│   │   │   ├── Prescription.js
│   │   │   ├── PrescriptionHistory.js
│   │   │   ├── RefreshToken.js
│   │   │   ├── SchemaMeta.js
│   │   │   ├── User.js
│   │   │   ├── enums.js
│   │   │   ├── index.js
│   │   │   └── schemaHelpers.js
│   │   ├── routes/
│   │   │   ├── adminRoutes.js
│   │   │   ├── analyticsRoutes.js
│   │   │   ├── authRoutes.js
│   │   │   ├── clinicalRoutes.js
│   │   │   ├── documentRoutes.js
│   │   │   ├── incidentRoutes.js
│   │   │   ├── patientPortalRoutes.js
│   │   │   ├── patientRoutes.js
│   │   │   └── reviewRoutes.js
│   │   ├── scripts/
│   │   │   ├── migrateUsersAndRoles.js
│   │   │   └── seedSynthetic.js
│   │   ├── services/
│   │   │   ├── auditService.js
│   │   │   ├── eventService.js
│   │   │   ├── extractorService.js
│   │   │   ├── googleOAuthService.js
│   │   │   ├── medNormalizer.js
│   │   │   ├── migrationService.js
│   │   │   ├── patternService.js
│   │   │   ├── recallService.js
│   │   │   └── seedService.js
│   │   └── workers/
│   │       └── memorySyncWorker.js
│   └── tests/
│       ├── auth.test.js
│       ├── clinical.test.js
│       ├── documentsAndAnalytics.test.js
│       ├── fullWorkflows.test.js
│       ├── googleAndPatientPortal.test.js
│       ├── health.test.js
│       ├── recall.test.js
│       └── testDb.js
└── frontend/
    ├── .env.example
    ├── eslint.config.js
    ├── index.html
    ├── package.json
    ├── package-lock.json
    ├── postcss.config.js
    ├── tailwind.config.js
    ├── tsconfig.json
    ├── tsconfig.tsbuildinfo
    ├── vite.config.ts
    ├── vitest.config.ts
    ├── public/
    │   └── favicon.svg
    └── src/
        ├── App.tsx
        ├── index.css
        ├── main.tsx
        ├── vite-env.d.ts
        ├── components/
        │   ├── AlertCard.tsx
        │   ├── DnaHelix.tsx
        │   ├── GuidedDemo.tsx
        │   ├── Layout.tsx
        │   ├── RecallPreview.tsx
        │   ├── StatusBadges.tsx
        │   ├── Toast.tsx
        │   ├── brand.tsx
        │   ├── ui.tsx
        │   ├── charts/
        │   │   ├── ChartEmpty.tsx
        │   │   ├── ColumnChart.tsx
        │   │   ├── LineChart.tsx
        │   │   ├── RankedBars.tsx
        │   │   ├── StackedBar.tsx
        │   │   └── useChartWidth.ts
        │   ├── journey/
        │   │   ├── Collapse.tsx
        │   │   ├── IncidentCard.tsx
        │   │   ├── JourneyTimeline.tsx
        │   │   ├── PatientHeader.tsx
        │   │   ├── PrescriptionCard.tsx
        │   │   ├── TabBar.tsx
        │   │   ├── buildJourney.ts
        │   │   └── options.ts
        │   └── review/
        │       ├── DrawnMarker.tsx
        │       ├── EvidenceItem.tsx
        │       ├── RecallInFlight.tsx
        │       └── ReviewStepper.tsx
        ├── lib/
        │   ├── api.ts
        │   ├── auth.tsx
        │   ├── authContext.ts
        │   ├── env.ts
        │   ├── format.ts
        │   ├── motion.ts
        │   └── types.ts
        ├── pages/
        │   ├── AdminPage.tsx
        │   ├── ClinicalDirectoryPages.tsx
        │   ├── DashboardPage.tsx
        │   ├── DocumentsPage.tsx
        │   ├── LandingPage.tsx
        │   ├── LoginPage.tsx
        │   ├── MedicationReviewPage.tsx
        │   ├── PatientDetailPage.tsx
        │   ├── PatientsPage.tsx
        │   ├── ProfilePage.tsx
        │   ├── SafetyInsightsPage.tsx
        │   └── patient/
        │       └── PatientPortalPages.tsx
        └── test/
            ├── roleAndPortal.test.tsx
            └── setup.ts
```

*(Note: `README.md` currently claims "18 Versioned Collections"; actual count in `backend/src/models/index.js` is **22** Mongoose models.)*

---

## 4. Technology Stack & Environment Configuration

### Backend (`backend/package.json`)
- **Runtime / Module System:** Node.js ESM (`"type": "module"`).
- **Web Framework & Security:** `express` (`^4.21.2`), `helmet` (`^8.0.0`), `cors` (`^2.8.5`), `express-rate-limit` (`^7.5.0`), `zod` (`^3.24.1`), `dotenv` (`^16.4.7`).
- **Database:** `mongoose` (`^8.9.5`), `mongodb-memory-server` (`^10.1.4` — used both for tests and persistent local dev WiredTiger storage).
- **Authentication:** `jsonwebtoken` (`^9.0.2`), `bcryptjs` (`^2.4.3`), `google-auth-library` (`^11.4.1`).
- **File Uploads & Parsing:** `multer` (`^1.4.5-lts.1`), `pdf-parse` (`^1.1.1`), `uuid` (`^11.1.0`).
- **Testing & Linting:** `vitest` (`^3.0.4`, ran `v3.2.7`), `supertest` (`^7.0.0`), `eslint` (`^9.18.0`), `@eslint/js` (`^9.18.0`), `globals` (`^15.14.0`).

### Frontend (`frontend/package.json`)
- **Core UI & Routing:** `react` (`^19.0.0`), `react-dom` (`^19.0.0`), `react-router-dom` (`^7.1.5`), `typescript` (`^5.7.3`).
- **Build & Styling:** `vite` (`^6.1.0`, built `v6.4.6`), `@vitejs/plugin-react` (`^4.3.4`), `tailwindcss` (`^3.4.17`), `postcss` (`^8.5.1`), `autoprefixer` (`^10.4.20`).
- **Typography & Icons:** `@fontsource/instrument-sans` (`^5.3.1`), `@fontsource/newsreader` (`^5.3.1`), `lucide-react` (`^0.474.0`).
- **Animations & 3D:** `gsap` (`^3.15.1`), `@gsap/react` (`^2.1.2`), `three` (`^0.134.0`), `vanta` (`^0.5.24`), `lenis` (`^1.3.31`).
- **Testing & Linting:** `vitest` (`^5.1.2`), `@testing-library/react` (`^16.3.3`), `@testing-library/user-event` (`^14.6.15`), `@testing-library/jest-dom` (`^8.0.0`), `jsdom` (`^29.1.1`), `eslint` (`^9.18.0`), `typescript-eslint` (`^8.76.0`).

### Deployment Configuration
- **Deployment Files (`Dockerfile`, `docker-compose*`, `vercel.json`, `render.yaml`, `Procfile`, CI workflows):** `NOT IMPLEMENTED` (none exist in repo).
- **Local `.env` files on disk:** None exist; only `.env.example`, `backend/.env.example`, and `frontend/.env.example` are present.

### Environment Variables & Code Defaults (`backend/src/config/env.js`, `frontend/src/lib/env.ts`)

| Variable | Code Default (`env.js` / `env.ts`) | `.env.example` Template Value | Purpose |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `"development"` | `development` | Runtime mode; enforces `MONGODB_URI` & secure OAuth cookie when `"production"` |
| `PORT` | `8000` | `8000` | Express listening port |
| `MONGODB_URI` | `""` | *(empty)* | External MongoDB URI (required in `production`; blank boots local WiredTiger in dev) |
| `MONGODB_LOCAL_DATA_DIR` | `./.local-mongodb` | `./.local-mongodb` | Local WiredTiger storage path |
| `ALLOW_SYNTHETIC_SEED` | `"true"` | `true` | Enables dev auto-seeding when `MONGODB_URI` is blank |
| `MEMORY_SYNC_INTERVAL_MS` | `15000` | `15000` | Outbox polling interval (ms) |
| `JWT_ACCESS_SECRET` | `"dev-insecure-access-secret-change-before-deploy-32"` | `change-me-access-secret-min-32-chars` | Access JWT signing + OAuth cookie HMAC secret |
| `JWT_REFRESH_SECRET` | `"dev-insecure-refresh-secret-change-before-deploy-32"` | `change-me-refresh-secret-min-32-chars` | Refresh JWT signing secret |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `30` | `30` | Access JWT expiry |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `7` | `7` | Refresh JWT & DB TTL expiry |
| `HINDSIGHT_BASE_URL` | `"http://localhost:8888"` | `https://api.hindsight.vectorize.io` | Hindsight API base URL *(note mismatch between code default vs `.env.example`)* |
| `HINDSIGHT_API_KEY` | `""` | *(empty)* | Bearer token for Hindsight |
| `HINDSIGHT_TIMEOUT_SECONDS` | `1.5` (`1500 ms`) | `10` | HTTP abort timeout for Hindsight requests |
| `UPLOAD_DIR` / `UPLOAD_MAX_BYTES` | `./uploads` / `10485760` (10 MB) | `./uploads` / `10485760` | Document disk directory and size limit |
| `LLM_API_KEY` / `LLM_API_BASE_URL` / `LLM_MODEL` | `""` / `""` / `""` (falls back to `"gpt-4o-mini"` in `extractorService.js:91`) | *(empty)* | Optional OpenAI-compatible extraction API |
| `PATTERN_MIN_CASE_THRESHOLD` | `3` | `3` | Minimum verified incidents before surfacing institutional signal |
| `CORS_ORIGIN` / `FRONTEND_URL` | `"http://localhost:5173"` | `http://localhost:5173` | Allowed CORS origins and OAuth callback frontend redirect |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | `""` / `""` | *(empty)* | Google OAuth 2.0 credentials |
| `GOOGLE_CALLBACK_URL` | `"http://localhost:8000/api/v1/auth/google/callback"` | Same | Registered Google OAuth redirect URI |
| `VITE_API_URL` *(frontend)* | `"http://localhost:8000/api/v1"` | `http://localhost:8000/api/v1` | Frontend API base URL |

---

## 5. Frontend Feature Inventory

| Feature / Page | File & Component | Backend API Endpoint(s) | Auth / Roles | Status & Notes |
| :--- | :--- | :--- | :--- | :--- |
| **Marketing Landing Page** | `pages/LandingPage.tsx`, `DnaHelix.tsx`, `RecallPreview.tsx` | None | Public (redirects if authed) | `HARDCODED` static story (`ROLES` table still lists obsolete `"Safety reviewers"` & omits `"Patients"`) |
| **Login & Google OAuth** | `pages/LoginPage.tsx`, `lib/auth.tsx` | `GET /auth/google/status`, `POST /auth/login`, `GET /auth/google/start`, `POST /auth/google/exchange` | Public | `IMPLEMENTED` (includes 4 dev demo shortcuts) |
| **Role-Specific Dashboards** | `pages/DashboardPage.tsx` (`DOCTOR`, `PHARMACIST`, `ADMIN`) | `GET /analytics/dashboard` | `DOCTOR`, `PHARMACIST`, `ADMIN` | `IMPLEMENTED` (distinct metrics, tables, sync health, Doctor 6-mo SVG `LineChart`) |
| **Patient Directory & CRUD** | `pages/PatientsPage.tsx` | `GET/POST /patients`, `PATCH/DELETE /patients/:patientId` | `DOCTOR` (CRUD + archive), `PHARMACIST` (read/search) | `IMPLEMENTED` |
| **Patient Longitudinal Detail** | `pages/PatientDetailPage.tsx`, `components/journey/*` | `GET /patients/:id/timeline`, `GET /medications`, `POST /encounters`, `POST /prescriptions`, `PATCH /prescriptions/:id`, `POST /prescriptions/:id/discontinue`, `GET /prescriptions/:id/history`, `POST /patients/:id/allergies`, `POST /incidents`, `POST /incidents/:id/verify`, `.../interventions`, `.../outcomes` | `DOCTOR` (full + encounters/Rx/discontinue), `PHARMACIST` (dose/status update, incidents, allergies, reviews) | `IMPLEMENTED` (bug: `"Check a new medication"` link in `journey` tab shown to Pharmacists even though `/medication-review` is Doctor-only) |
| **Medication Review & Recall** | `pages/MedicationReviewPage.tsx`, `AlertCard.tsx`, `components/review/*` | `GET /patients`, `GET /medications`, `POST /medication-reviews`, `PATCH /medication-reviews/:reviewId/disposition` | `DOCTOR` only on route (`backend` permits `DOCTOR`, `PHARMACIST`) | `IMPLEMENTED` (supports `PENDING` reopen workflow) |
| **Document Review & Upload** | `pages/DocumentsPage.tsx` | `GET/POST /documents`, `GET /documents/:id/review`, `GET /documents/:id/file`, `POST /documents/:id/approve` | `DOCTOR`, `PHARMACIST` (missing from Pharmacist sidebar in `Layout.tsx`) | `IMPLEMENTED` (bug: notes textarea height crushed to 1 line by `.field` `h-10`) |
| **Clinical Directories** | `pages/ClinicalDirectoryPages.tsx` (`Prescriptions`, `Incidents`, `MedicationHistory`) | `GET/PATCH /prescriptions`, `GET /incidents`, `GET /patients` | `DOCTOR`, `PHARMACIST` | `PARTIALLY IMPLEMENTED` (`MedicationHistoryDirectoryPage` swallows fetch errors with no `catch`/`error` UI) |
| **Institutional Safety Insights** | `pages/SafetyInsightsPage.tsx`, `components/charts/*` | `GET /analytics/patterns?windowDays=...` | `ADMIN` only | `IMPLEMENTED` |
| **Admin Governance Console** | `pages/AdminPage.tsx` (9 section routes under `/admin/*`) | `GET/POST/PATCH /admin/users`, `GET /admin/patients`, `POST/DELETE` patient link tokens, `GET/POST /admin/memory-sync*`, `GET /admin/audit-logs`, `GET /admin/system-health` | `ADMIN` only | `IMPLEMENTED` (over-fetches all 5 admin endpoints on every sub-page; lacks empty states on user/patient/audit tables) |
| **Account, Password & Google Link** | `pages/ProfilePage.tsx` | `GET /auth/google/status`, `POST /auth/google/link/start`, `POST /auth/change-password` | All 4 roles (`/patient/account` or `/profile`) | `IMPLEMENTED` |
| **Patient Onboarding & Linking** | `pages/patient/PatientPortalPages.tsx` (`PatientOnboardingPage`) | `POST /patient/onboarding`, `POST /patient/link-record` | `PATIENT` (when `patientId === null`) | `IMPLEMENTED` |
| **Patient Portal Pages** | `pages/patient/PatientPortalPages.tsx` (Dashboard, Profile, Prescriptions/Med History, Allergies, Timeline, Documents, Report Experience) | `GET /patient/dashboard`, `/profile`, `/prescriptions`, `/allergies`, `/timeline`, `/medications`, `/documents`, `/documents/:id/file`, `POST /patient/documents`, `POST /patient/experiences` | `PATIENT` (with linked `patientId`) | `PARTIALLY IMPLEMENTED` (`PatientReportExperiencePage` fails on backend `Encounter.clinicianId` bug for newly onboarded patients; Profile/Timeline pages show skeleton underneath error alert) |

---

## 6. Backend API Inventory

All **70 routes** are mounted under `/api/v1` in `backend/src/app.js` with `helmet()`, `cors()`, `express.json({ limit: "2mb" })`, and `requestIdMiddleware`.  
Summary count: **69 `IMPLEMENTED`**, **1 `PARTIALLY IMPLEMENTED`** (`POST /api/v1/patient/experiences`).

### A. Health & Authentication (`app.js`, `routes/authRoutes.js`)

| Method | Endpoint | Roles | Security / Guards | Status |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Public | Liveness | `IMPLEMENTED` |
| `GET` | `/api/v1/health/ready` | Public | MongoDB ping + Hindsight `/health` check | `IMPLEMENTED` |
| `POST` | `/api/v1/auth/login` | Public | `loginLimiter` (20/min), Zod `loginSchema`, tenant-ambiguity check | `IMPLEMENTED` |
| `GET` | `/api/v1/auth/google/status` | Public | Returns `{ configured, clientIdConfigured }` | `IMPLEMENTED` |
| `GET` | `/api/v1/auth/google/start` | Public | PKCE `S256` + HMAC cookie `medrecall_oauth_tx` + OIDC `nonce` | `IMPLEMENTED` |
| `POST` | `/api/v1/auth/google/link/start` | Any active (`requireAuth`) | Links `req.user.id` with same PKCE/CSRF flow | `IMPLEMENTED` |
| `GET` | `/api/v1/auth/google/callback` | Public | Verifies cookie HMAC, PKCE verifier, ID token `iss`/`aud`/`exp`/`nonce`/`email_verified` | `IMPLEMENTED` |
| `POST` | `/api/v1/auth/google/exchange` | Public | `loginLimiter`, single-use `exchangeCode` -> JWTs | `IMPLEMENTED` |
| `POST` | `/api/v1/auth/refresh` | Refresh JWT | Verifies JWT + active DB `RefreshToken` + `hospitalId` match | `IMPLEMENTED` *(no rotation)* |
| `POST` | `/api/v1/auth/logout` | Any active (`requireAuth`) | Revokes one or all `RefreshToken` records | `IMPLEMENTED` |
| `POST` | `/api/v1/auth/change-password` | Any active (`requireAuth`) | Requires `hasPassword`, verifies `currentPassword`, revokes refresh tokens | `IMPLEMENTED` |
| `GET` | `/api/v1/me` | Any active (`requireAuth`) | Returns user + `hospitalName` + `hasPassword` + `hasGoogleLinked` | `IMPLEMENTED` |

### B. Patient Portal (`routes/patientPortalRoutes.js`)

| Method | Endpoint | Roles | Tenant & Ownership Isolation | Status |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/patient/me` | `PATIENT` | Own user + `patientId` | `IMPLEMENTED` |
| `POST` | `/api/v1/patient/onboarding` | `PATIENT` (`!patientId`) | Creates personal `Patient` in `user.hospitalId` | `IMPLEMENTED` |
| `POST` | `/api/v1/patient/link-record` | `PATIENT` (`!patientId`) | SHA-256 `PatientLinkToken` atomic claim + `hospitalId` + `allowedEmail` check | `IMPLEMENTED` |
| `GET` | `/api/v1/patient/dashboard` | `PATIENT` (linked) | `assertTenantAccess` + `assertPatientOwnership` | `IMPLEMENTED` |
| `GET` | `/api/v1/patient/profile` | `PATIENT` (linked) | `loadOwnedPatient` (`hospitalId` + `user.patientId`) | `IMPLEMENTED` |
| `GET` | `/api/v1/patient/prescriptions` | `PATIENT` (linked) | `loadOwnedPatient` + `patientId` filter | `IMPLEMENTED` |
| `GET` | `/api/v1/patient/allergies` | `PATIENT` (linked) | `loadOwnedPatient` + `patientId` filter | `IMPLEMENTED` |
| `GET` | `/api/v1/patient/timeline` | `PATIENT` (linked) | `loadOwnedPatient` + `patientId` filter across all collections | `IMPLEMENTED` |
| `GET` | `/api/v1/patient/medications` | `PATIENT` (linked) | Global `Medication` catalog | `IMPLEMENTED` |
| `GET` | `/api/v1/patient/documents` | `PATIENT` (linked) | `loadOwnedPatient` + `patientId` filter | `IMPLEMENTED` |
| `POST` | `/api/v1/patient/documents` | `PATIENT` (linked) | `patientUploadLimiter` (15/min); `PENDING_REVIEW` only | `IMPLEMENTED` |
| `GET` | `/api/v1/patient/documents/:id/file` | `PATIENT` (linked) | `assertTenantAccess` + `assertPatientOwnership` before streaming file | `IMPLEMENTED` |
| `POST` | `/api/v1/patient/experiences` | `PATIENT` (linked) | Forces `PATIENT_REPORTED` + `PENDING_REVIEW` + `UNASSESSED` | `PARTIALLY IMPLEMENTED` *(fails if patient has no existing `Encounter`: `clinicianId: null` violates `Encounter.js:8`)* |

### C. Clinical Patients, Prescriptions, Incidents, Documents, Reviews & Analytics

| Route File | Endpoints | Allowed Roles | Notes | Status |
| :--- | :--- | :--- | :--- | :--- |
| `patientRoutes.js` | `GET /patients`, `GET /patients/:patientId`, `GET .../allergies`, `POST .../allergies`, `GET .../events`, `GET .../timeline` | `DOCTOR`, `PHARMACIST` | `assertTenantAccess` + `deletedAt: null` checks | `IMPLEMENTED` |
| `patientRoutes.js` | `POST /patients`, `PATCH /patients/:patientId`, `DELETE /patients/:patientId` | `DOCTOR` | Soft-deletes `Patient` via `deletedAt` | `IMPLEMENTED` |
| `clinicalRoutes.js` | `POST /encounters`, `POST /prescriptions`, `POST /prescriptions/:id/discontinue` | `DOCTOR` | Appends `PrescriptionHistory` & `MedicationEvent` | `IMPLEMENTED` |
| `clinicalRoutes.js` | `GET /medications` (all roles), `POST /medications` (`DOCTOR`/`PHARMACIST`/`ADMIN`) | Varies | Global `Medication` catalog | `IMPLEMENTED` |
| `clinicalRoutes.js` | `GET /prescriptions`, `PATCH /prescriptions/:id`, `GET /prescriptions/:id/history` | `DOCTOR`, `PHARMACIST` | Missing `patient.deletedAt === null` filter | `IMPLEMENTED` |
| `incidentRoutes.js` | `GET/POST /incidents`, `GET /incidents/:id`, `POST /incidents/:id/verify`, `POST .../interventions`, `GET/POST .../outcomes` | `DOCTOR`, `PHARMACIST` | `verify` queues `MemorySync`; `interventions`/`outcomes` do **not** queue re-sync | `IMPLEMENTED` |
| `documentRoutes.js` | `GET/POST /documents`, `GET /documents/:id/review`, `GET .../file`, `POST .../approve` | `DOCTOR`, `PHARMACIST` | `uploadLimiter` (20/min); approval supports `VERIFIED`/`CORRECTED`/`REJECTED` | `IMPLEMENTED` |
| `reviewRoutes.js` | `POST /medication-reviews`, `PATCH /medication-reviews/:reviewId/disposition`, `GET /alerts/:patientId` | `DOCTOR`, `PHARMACIST` | `recallLimiter` (60/min); frontend limits `/medication-review` page to `DOCTOR` | `IMPLEMENTED` |
| `analyticsRoutes.js` | `GET /analytics/dashboard` (`DOCTOR`/`PHARMACIST`/`ADMIN`), `GET /analytics/patterns` (`ADMIN` only) | Role-filtered | Excludes `deletedAt != null`; `patterns` enforces `>= 3` threshold | `IMPLEMENTED` |
| `adminRoutes.js` | `GET/POST/PATCH /admin/users`, `GET /admin/patients`, `POST/DELETE` link tokens, `GET/POST /admin/memory-sync*`, `GET /admin/audit-logs`, `GET /admin/system-health` | `ADMIN` | All tenant-scoped to `req.user.hospitalId` | `IMPLEMENTED` |

---

## 7. Database Model & Collection Inventory

All **22 Mongoose collections** use UUID v4 string `_id` (`schemaHelpers.js`) except `SchemaMeta` (`_id: "medrecall_schema"`). `enums.js` defines 15 shared domain enums (`ROLES = ["DOCTOR", "PHARMACIST", "PATIENT", "ADMIN"]`).

| Model | Collection | Key Relationships & Notable Fields | Unique / Compound / TTL Indexes |
| :--- | :--- | :--- | :--- |
| `User` | `users` | `hospitalId`, `role` (`ROLES`), `legacyRole`, `pendingRoleReconciliation`, `authProvider`, `googleSubject`, `emailVerified`, `patientId` (`Patient`), `isActive` | Unique `{ hospitalId, email }`; partial unique `{ googleSubject }` & `{ patientId }` (`$type: "string"`) |
| `RefreshToken` | `refreshtokens` | `userId`, `hospitalId`, `tokenHash`, `expiresAt`, `revokedAt` | Unique `tokenHash`; TTL `{ expiresAt: 1 }` (`expireAfterSeconds: 0`) |
| `Hospital` | `hospitals` | `name`, `status` (`ACTIVE`/`INACTIVE`) | `_id` |
| `Patient` | `patients` | `hospitalId`, `patientCode`, `displayName`, `dateOfBirth`, `gender`, `contact*`, `emergencyContact*`, `medicalHistorySummary`, `isSynthetic`, `deletedAt` | Unique `{ hospitalId, patientCode }` *(lacks partial filter on `deletedAt: null`)* |
| `PatientLinkToken` | `patientlinktokens` | `hospitalId`, `patientId`, `tokenHash`, `issuedBy`, `allowedEmail`, `expiresAt`, `usedAt`, `usedByUserId`, `revokedAt` | Unique `tokenHash`; `{ hospitalId, patientId, createdAt: -1 }` |
| `Encounter` | `encounters` | `hospitalId`, `patientId`, `clinicianId` (**required**), `department`, `startedAt`, `endedAt` | `{ hospitalId, patientId, startedAt: -1 }` |
| `Medication` | `medications` | `normalizedIngredient`, `genericName`, `brandName`, `strength`, `dosageForm`, `route` *(global, no `hospitalId`)* | `{ normalizedIngredient, genericName }` |
| `Prescription` | `prescriptions` | `hospitalId`, `patientId`, `encounterId`, `medicationId`, `prescriberId`, `doseValue/Unit`, `frequency`, `status`, `discontinuationReason`, `version` | Single-field indexes on FK columns |
| `PrescriptionHistory` | `prescriptionhistories` | `prescriptionId`, `version`, `changeType`, `doseValue/Unit`, `status`, `changeReason`, `changedBy` | Unique `{ prescriptionId, version }` |
| `MedicationIncident` | `medicationincidents` | `hospitalId`, `patientId`, `encounterId`, `prescriptionId`, `medicationId`, `sourceDocumentId`, `incidentType`, `severity`, `causalityStatus`, `verificationStatus`, `reportedSource`, `version`, `deletedAt` | `{ hospitalId, patientId, occurredAt: -1 }`, `{ hospitalId, medicationId, occurredAt: -1 }` |
| `ClinicianReview` | `clinicianreviews` | `hospitalId`, `incidentId`, `reviewerId`, `decision`, `correctionJson`, `notes`, `reviewedAt` | `hospitalId`, `incidentId` |
| `Intervention` | `interventions` | `hospitalId`, `incidentId`, `interventionType`, `description`, `alternativeMedicationId`, `performedBy` | `hospitalId`, `incidentId` |
| `Outcome` | `outcomes` | `hospitalId`, `incidentId`, `outcomeStatus`, `description`, `observedAt`, `verificationStatus`, `verifiedBy` | `{ incidentId, observedAt: 1 }` |
| `PatientAllergy` | `patientallergies` | `hospitalId`, `patientId`, `medicationId`, `normalizedIngredient`, `reactionDescription`, `severity`, `verificationStatus` | `{ hospitalId, patientId, normalizedIngredient }` |
| `MedicationEvent` | `medicationevents` | `hospitalId`, `patientId`, `encounterId`, `medicationId`, `prescriptionId`, `incidentId`, `eventType`, `summary`, `reportedSource`, `actorId` | `{ hospitalId, patientId, occurredAt: -1 }` |
| `Document` | `documents` | `hospitalId`, `patientId`, `encounterId`, `uploadedBy`, `storageKey`, `fileName`, `mimeType`, `sizeBytes`, `checksum`, `extractionStatus`, `verificationStatus` | Unique `storageKey`; `{ hospitalId, patientId, encounterId }` |
| `DocumentExtraction` | `documentextractions` | `hospitalId`, `documentId`, `extractedJson`, `modelName`, `promptVersion`, `confidenceJson`, `status`, `reviewedBy` | `hospitalId`, `documentId` |
| `MedicationReview` | `medicationreviews` | `hospitalId`, `patientId`, `medicationId`, `encounterId`, `clinicianId`, `reviewContext`, `retrievalStatus`, `alertCategory`, `summary`, `evidence`, `limitations`, `disposition`, `recallLatencyMs` | `{ hospitalId, patientId, createdAt: -1 }` |
| `MemoryBank` | `memorybanks` | `hospitalId`, `scope` (`PATIENT`/`INSTITUTION`), `patientId`, `hindsightBankRef`, `status` | Unique `hindsightBankRef`; unique `{ hospitalId, scope, patientId }` |
| `MemorySync` | `memorysyncs` | `hospitalId`, `incidentId`, `bankId`, `eventType`, `idempotencyKey`, `status`, `attempts`, `nextRetryAt`, `lastError`, `hindsightDocumentRef`, `syncedAt` | Unique `idempotencyKey`; `{ status, createdAt }` |
| `AuditLog` | `auditlogs` | `hospitalId`, `actorId`, `action`, `resourceType`, `resourceId`, `requestId`, `occurredAt`, `outcome`, `metadata` | `{ hospitalId, occurredAt: -1 }` |
| `SchemaMeta` | `schemametas` | `_id: "medrecall_schema"`, `schemaVersion: "1.2.0"`, `initializedAt`, `updatedAt` | `_id` |

---

## 8. Synthetic Data Inventory

### Execution Trigger (`backend/src/server.js:21-24`, `backend/src/scripts/seedSynthetic.js`)
- Runs automatically on backend boot **only** when `env.nodeEnv !== "production"`, `env.mongodbUri === ""`, and `env.allowSyntheticSeed === true` (`ALLOW_SYNTHETIC_SEED=true` default in `env.js:17`).
- Also runnable manually via `cd backend; npm run seed`.
- Idempotent guard in `seedService.js:153-184`: skips creation if `Hospital` `"MedRecall Demo General Hospital"` already exists (while ensuring `patient@medrecall.demo` exists for `P001`, queueing missing `MemorySync` outbox jobs, and recreating the sample `Synthetic_Followup_Note_P002.txt` disk file if deleted).

### Exact Seeded Entities (`backend/src/services/seedService.js:186-643`)
1. **Hospital (1):** `"MedRecall Demo General Hospital"`.
2. **Users (4, all password `Pass@1234`, `authProvider: "LOCAL"`, `emailVerified: true`):**
   - `Dr. Asha Rao` — `doctor@medrecall.demo` (`DOCTOR`)
   - `PharmD Priya Nair` — `pharmacist@medrecall.demo` (`PHARMACIST`)
   - `Admin Arjun Verma` — `admin@medrecall.demo` (`ADMIN`)
   - `Synthetic Patient P001` — `patient@medrecall.demo` (`PATIENT`, linked `patientId -> P001`)
3. **Medications (5):**
   - `Amoxicillin` (`amoxicillin` / brand `Amoxil`, 500 mg Capsule)
   - `Azithromycin` (`azithromycin` / brand `Zithromax`, 500 mg Tablet)
   - `Metformin` (`metformin` / brand `Glucophage`, 500 mg Tablet)
   - `Atorvastatin` (`atorvastatin` / brand `Lipitor`, 20 mg Tablet) *(seeded in catalog, unused in scenarios)*
   - `Lisinopril` (`lisinopril` / brand `Zestril`, 10 mg Tablet)
4. **Patients (4, all `isSynthetic: true`):**
   - `P001` (`Synthetic Patient P001`, Female, DOB `1986-04-12`, full synthetic address/phone/emergency contact/history summary)
   - `P002` (`Synthetic Patient P002`, Male, DOB `1978-09-23`)
   - `P003` (`Synthetic Patient P003`, DOB `1991-02-10`)
   - `P004` (`Synthetic Patient P004`, DOB `1969-11-05`)
5. **Clinical Scenarios:**
   - **P001:** `Encounter` (`Outpatient Medicine`) → `Prescription` (`Amoxicillin 500 mg TID`, `DISCONTINUED`, 2 `PrescriptionHistory` rows) → `MedicationIncident` (`ADVERSE_REACTION`, `MODERATE`, `SUSPECTED`, `VERIFIED` rash) → `Intervention` (`SWITCHED_MEDICATION` to `Azithromycin`) → 2 `Outcome`s (`IMPROVED`, `RESOLVED`) → verified `PatientAllergy` (`amoxicillin`) → 4 `MedicationEvent`s.
   - **P002:** `Encounter` (`Endocrinology`) → active `Prescription` (`Metformin 500 mg BID`) → verified `MedicationIncident` (GI upset, `PROBABLE`) → `Intervention` (`DOSE_ADJUSTED`) → `Outcome` (`IMPROVED`) → 2 `MedicationEvent`s; **plus** 1 unverified `PENDING_REVIEW` `PATIENT_REPORTED` `MedicationIncident` (`Lisinopril` dry cough).
   - **P003 & P004:** Each has an `Urgent Care` `Encounter` + verified `Amoxicillin` rash `MedicationIncident` (`VERIFIED`) + `DISCONTINUED` `Intervention` so hospital pattern analytics exceed `PATTERN_MIN_CASE_THRESHOLD = 3`.
6. **Sample Document (`ensureSampleDocumentDraft`, `seedService.js:68-150`):**
   - `Synthetic_Followup_Note_P002.txt` stored in `backend/uploads/` (`f9e950c0-16cd-488f-828a-c74062c1725a.txt` currently on disk) with a `PENDING_REVIEW` `DocumentExtraction` for `Lisinopril 10 mg daily`.
7. **Outbox Jobs:** `ensureSyncForVerifiedIncidents` creates `MemoryBank`s for `P001`–`P004` and queues `PENDING` `RETAIN_EXPERIENCE` jobs for all verified incidents.

---

## 9. Live Data Flow & Database Persistence

### Data Persistence (`backend/src/config/db.js`)
- **Development Default (`MONGODB_URI=""`):** `connectDatabase()` uses `mongodb-memory-server` with `storageEngine: "wiredTiger"` and `dbPath: "./.local-mongodb"` (`backend/.local-mongodb` exists on disk). **Records survive server restarts.**
- **External MongoDB / Production:** When `MONGODB_URI` is set (required when `NODE_ENV=production`), Mongoose connects directly to that MongoDB/Atlas instance and `seedSyntheticDemoData()` does **not** auto-run.
- **Inspecting in MongoDB Compass:** Because `MongoMemoryServer` starts `mongod` on a random port only while `backend/src/server.js` is running, Compass inspection is easiest by either configuring `MONGODB_URI=mongodb://127.0.0.1:27017/medrecall` against a standard local MongoDB daemon or reading the live port spawned while `npm run dev` is active.
- **Running with an Empty Database:** Set `ALLOW_SYNTHETIC_SEED=false` in `backend/.env` (or provide a clean `MONGODB_URI`) and remove `backend/.local-mongodb`. New `PATIENT` users can self-register via Google OAuth (`POST /auth/google/...` -> `POST /patient/onboarding`), though creating `Hospital` staff (`ADMIN`, `DOCTOR`, `PHARMACIST`) requires an initial `ADMIN` or DB insert because no public staff sign-up exists.

### Live Clinical & Safety Data Flow Diagram

```mermaid
sequenceDiagram
  actor Clinician
  actor Patient
  participant UI as React Frontend
  participant API as Express /api/v1
  participant DB as MongoDB (22 Collections)
  participant Outbox as MemorySync Worker
  participant HS as Hindsight API

  Patient->>UI: Report medication experience / Upload PDF or TXT
  UI->>API: POST /patient/experiences or /patient/documents
  API->>DB: Save MedicationIncident / DocumentExtraction (PENDING_REVIEW)
  Note over DB,HS: Patient-reported & extracted drafts NEVER sync to Hindsight automatically

  Clinician->>UI: Verify incident or Approve document draft
  UI->>API: POST /incidents/:id/verify or /documents/:id/approve
  API->>DB: Update to VERIFIED / CORRECTED + Enqueue MemorySync (PENDING)

  loop Startup + Every 15s (or Admin manual trigger)
    Outbox->>DB: Atomic claim (status = PROCESSING, attempts++)
    Outbox->>HS: PUT bank + POST /memories (Patient bank + Institutional bank)
    HS-->>Outbox: OK / Error (backoff 10s..300s, max 5 attempts)
  end

  Clinician->>UI: Run Medication Review (MedicationReviewPage)
  UI->>API: POST /medication-reviews (patientId, medicationId)
  API->>DB: Query PatientAllergy + MedicationIncident (verified & unverified)
  API->>HS: POST /memories/recall + conditional /reflect
  HS-->>API: Memories + based_on IDs (or HTTP 404 EMPTY / Timeout UNAVAILABLE)
  API->>DB: Cross-verify every cited source_incident_id & causality against MongoDB
  API-->>UI: Return AlertCard payload (SUCCESS / PARTIAL / EMPTY / UNAVAILABLE)
```

---

## 10. Hardcoded and Mock Data Inventory

| File & Symbol | Lines | Contents | Classification |
| :--- | :--- | :--- | :--- |
| `frontend/src/components/RecallPreview.tsx` (`EVENTS`) | `L5-10`, `L49-73` | Static 4-event timeline for `Synthetic Patient P001` (`12–18 Mar 2025`, `Amoxicillin` rash, `Azithromycin` switch) + non-interactive alert buttons | `HARDCODED` |
| `frontend/src/pages/LandingPage.tsx` | `L13-38`, `L143-202` | `STEPS`, `ROLES` (contains outdated `"Safety reviewers"`), `SAFEGUARDS`, `STATS`, marquee copy, floating chip `"Patient P001 · Amoxicillin"` | `HARDCODED` |
| `frontend/src/pages/LoginPage.tsx` (`DEMO_ACCOUNTS`) | `L11-16`, `L45-46` | 4 demo login emails, prefilled `doctor@medrecall.demo` / `Pass@1234` | `HARDCODED` |
| `frontend/src/components/GuidedDemo.tsx` | `L79-136` | Role walkthrough copy targeting hardcoded `patientCode === "P001"` | `HARDCODED` |
| `frontend/src/components/review/RecallInFlight.tsx` & `ReviewStepper.tsx` | `L5` | UI progress phase labels | `HARDCODED` |
| `frontend/src/components/journey/options.ts` & `DocumentsPage.tsx` | `L2-16` / `L18-20` | Static clinical dropdown enums (duplicated & mismatched: `options.ts` has 7 `INCIDENT_TYPES`, `DocumentsPage.tsx` has 5) | `HARDCODED` |
| `frontend/src/pages/SafetyInsightsPage.tsx` (`InsightsSkeleton`) | `L46`, `L197` | Skeleton bar heights `[40,85,20,10,30]`; `RankedBars max={100}` | `HARDCODED` |
| `backend/src/services/medNormalizer.js` (`BRAND_TO_INGREDIENT`) | `L3-17` | 13 brand-to-generic mappings (`amoxil`, `augmentin`, `lipitor`, `glucophage`, `norvasc`, `coumadin`, `zestril`, `prinivil`, `tylenol`, `paracetamol`, `advil`, `motrin`, `lasix`) | `HARDCODED` |
| `backend/src/services/extractorService.js` | `L8-21`, `L227-232` | Deterministic regex rules (`INCIDENT_KEYWORDS`, `SEVERITY_KEYWORDS`) & constant `confidenceJson` values (`0.85`/`0.82`/`0.78`/`0.6`) | `HARDCODED` fallback |
| `backend/tests/*.js` (`fakeHindsight`, `stubClient`) | Multiple | In-memory Hindsight & Google OAuth stubs inside Vitest suites | `MOCKED` *(test suite only)* |

---

## 11. Hindsight & AI Architecture Audit

### HTTP Integration (`backend/src/integrations/hindsightClient.js`)
- **Transport:** Native `fetch` with `AbortSignal.timeout(env.hindsightTimeoutMs)` (default `1500 ms` in `env.js:27`, `.env.example` sets `10` s). Sends `Authorization: Bearer ${apiKey}` when `HINDSIGHT_API_KEY` is present.
- **API Endpoints Used:**
  - `GET /health` -> `"ok"` or `"unavailable"`.
  - `PUT /v1/default/banks/${bankId}` -> creates/updates bank (`name`, `mission`).
  - `POST /v1/default/banks/${bankId}/memories` -> retains `{ items: [{ content, document_id, metadata }] }`.
  - `POST /v1/default/banks/${bankId}/memories/recall` -> recalls `{ query, max_tokens: 1500, limit }`.
  - `POST /v1/default/banks/${bankId}/reflect` -> reflects `{ query, budget: "low", include: { facts: {} } }`.

### Bank Naming & Tenant/Patient Isolation
- **Patient bank:** `medrecall_t_${tenantId}_p_${patientId}` (`hindsightClient.js:3-5`).
- **Institutional bank:** `medrecall_t_${tenantId}_institutional` (`hindsightClient.js:7-9`). Populated on verified patient sync (`memorySyncWorker.js:121-153, 212`), **never queried anywhere** in the app (`patternService.js` aggregates MongoDB instead).
- MongoDB `MemoryBank` enforces unique `hindsightBankRef` and unique `(hospitalId, scope, patientId)`.

### What Is Retained vs Excluded (`backend/src/workers/memorySyncWorker.js:15-119`)
- **Patient Bank (`RETAIN_EXPERIENCE` / `RECONCILE_EXPERIENCE`):** Retains `TENANT_REF`, `SOURCE_INCIDENT_ID`, `SOURCE_ENCOUNTER_ID`, `EVENT_DATE`, `MEDICATION_ID`, `MEDICATION_LABEL` (`genericName (normalizedIngredient)`), `INCIDENT_TYPE`, `DESCRIPTION`, `SEVERITY`, `CAUSALITY_STATUS`, `INTERVENTIONS`, `ALTERNATIVES`, `OUTCOMES`, `VERIFICATION_STATUS`, `SOURCE_DOCUMENT_IDS`, `RECORD_VERSION`.
  - **Excluded:** Structured patient PII (`displayName`, `patientCode`, `dateOfBirth`, `gender`, `contact*`, `address`, `emergencyContact*`, `medicalHistorySummary`).
  - **Not retained at all:** `PatientAllergy` and `Prescription` histories are stored only in MongoDB, not Hindsight.
- **Institutional Bank (`RETAIN_INSTITUTIONAL`):** Month-level period (`YYYY-MM`), ingredient, incident type, severity, causality, intervention types, latest outcome status. Excludes `patientId`, `encounterId`, descriptions, timestamps.
- **Verification Gate:** Only `VERIFIED` and `CORRECTED` `MedicationIncident` records enqueue `MemorySync` (`incidentRoutes.js:348-368`, `documentRoutes.js:398-413`). Unverified `PATIENT_REPORTED` and `DOCUMENT_EXTRACTED` drafts stay isolated in MongoDB.

### Recall & Reflect Verification (`backend/src/services/recallService.js:76-318`)
1. Resolves medication via `resolveMedicationIdentity` + loads MongoDB `MedicationIncident` and `PatientAllergy`.
2. Calls `recallPatient`. Maps HTTP `404` -> `EMPTY`; network/timeout/5xx -> `UNAVAILABLE` (`hindsightClient.js:171-185`).
3. **Citation Cross-Check (`recallService.js:173-201`):** Extracts `source_incident_id` / `documentId` from returned memories and re-queries MongoDB (`hospitalId`, `patientId`, `VERIFIED`/`CORRECTED`, `deletedAt: null`). Dropped IDs increment `unresolvedCount` -> sets `retrievalStatus = "PARTIAL"`.
4. **Reflect Guard (`verifyReflectClaims`, `recallService.js:76-112`):** Only runs when Recall returned `SUCCESS` and verified incidents exist. Checks that every ID in `reflectRes.basedOn` matches a verified incident and rejects summaries containing `\bconfirmed\b` if no source incident is `CONFIRMED`.

### AI Document Extraction (`backend/src/services/extractorService.js`)
- Validates `.pdf` (`%PDF-` magic bytes) and `.txt` (no NUL bytes) up to `10 MB`; PDF text via `pdf-parse` (no OCR for image scans).
- Optional OpenAI-compatible `POST ${LLM_API_BASE_URL}/chat/completions` (`temperature: 0`, `response_format: json_object`, `5000 ms` timeout, wraps up to 6,000 chars in `<<<UNTRUSTED_CLINICAL_DOCUMENT>>>`, overrides `"CONFIRMED"` -> `"PROBABLE"`).
- Deterministic keyword/regex fallback guarantees `PENDING_REVIEW` drafts without an LLM key.

### Identified AI, Hallucination & Leakage Risks
1. **Unredacted PHI & Prompt Injection in Free Text:** `incident.description`, `intervention.description`, and `outcome.description` are transmitted verbatim to Hindsight, and raw document text (up to 6,000 chars) is sent verbatim to `LLM_API_BASE_URL`. A patient self-report or uploaded note containing instructions that passes clinician approval becomes persistent Hindsight memory fed to `Reflect`.
2. **Post-Verification Sync Drift:** `POST /incidents/:id/interventions` (`incidentRoutes.js:405-465`) and `POST /incidents/:id/outcomes` (`incidentRoutes.js:489-539`) do **not** increment `incident.version` or queue `RECONCILE_EXPERIENCE`, leaving Hindsight missing later follow-up interventions/outcomes.
3. **Version Duplication in Hindsight:** `reconcilePatientMemory` posts `${id}_v2` without deleting `_v1` (`hindsightClient.js:113-119`), so superseded text can still be recalled.
4. **Shallow Reflect Verification:** `verifyReflectClaims` does not check drug names, dates, outcomes, or synonyms (`"definitely caused"`, `"proven"`), and empty `based_on` silently drops the summary (`omittedUnsupported: false`) without marking `PARTIAL`.
5. **Extractor Blind Spots:** Deterministic fallback is negation-blind (`"denies rash"` matches `ADVERSE_REACTION`), stops after the first medication/incident line (`break`), and hardcodes `confidenceJson` numbers (`0.85`/`0.82`/`0.78`/`0.6`) even when LLM runs; LLM `medicationLabel` is accepted without verifying it exists in the document text.
6. **Stale Outbox & Unlinked Meds:** No lease timeout if `MemorySync` worker dies mid-`PROCESSING`; admin retry does not reset `attempts`; `medicationId: null` incidents (unmatched brand/generic) are invisible to `recallService.js:149`.

---

## 12. External Medical Knowledge & Dataset Audit

A repository-wide search across all backend, frontend, config, and test files confirms:

| Knowledge Source | Status | Code Findings |
| :--- | :--- | :--- |
| **FDA FAERS / OpenFDA / AEMS** | `NOT IMPLEMENTED` | Zero API clients, env vars, endpoints, or data files. |
| **DailyMed (SPL Drug Labels)** | `NOT IMPLEMENTED` | Zero references in codebase. |
| **RxNorm / NDF-RT / Anatomical Classes** | `NOT IMPLEMENTED` | Replaced only by 13-entry hardcoded `BRAND_TO_INGREDIENT` map in `medNormalizer.js:3-17` and 5 seeded `Medication` docs. |
| **SIDER (Drug-Side-Effect Database)** | `NOT IMPLEMENTED` | Zero references in codebase. |
| **UMLS / SNOMED CT / MedDRA / ICD-10** | `NOT IMPLEMENTED` | Incident types & severities are app-local strings in `enums.js`. |
| **Drug-Drug Interaction (DDI) Database** | `NOT IMPLEMENTED` | `"DRUG_INTERACTION"` exists only as an enum label (`enums.js:8`) and extraction regex keyword. |
| **Contraindications / Clinical Guidelines** | `NOT IMPLEMENTED` | Zero guideline stores or contraindication rules exist. |
| **Local Reference Datasets (CSV/JSON/Parquet)** | `NOT IMPLEMENTED` | None exist (only `backend/uploads/f9e950c0-...txt`, a 261-byte synthetic sample note). |

---

## 13. Patient-Specific Intelligence Audit

| Capability | Current Status | What Exists vs What Is Missing |
| :--- | :--- | :--- |
| **Individual Patient History in Review** | `PARTIALLY IMPLEMENTED` | `runMedicationReview` retrieves exact-ingredient `PatientAllergy`, `MedicationIncident`, `Intervention`, `Outcome`, and Hindsight patient bank memories (`recallService.js:140-201`). **Missing:** ignores `Patient.dateOfBirth` (age), `gender`, `medicalHistorySummary`, active/concomitant `Prescription`s, `MedicationEvent`s, and free-text/unmatched `medicationId: null` incidents. |
| **Concept Normalization & Cross-Reactivity** | `PARTIALLY IMPLEMENTED` | Exact string match on `normalizedIngredient` (`medNormalizer.js`). **Missing:** combo drugs and class cross-reactivity fail (`amoxicillin` allergy does **not** trigger when checking `amoxicillin-clavulanate` / `augmentin`, nor cephalosporins/penicillins/ACE-inhibitors). |
| **General Medical Knowledge Synthesis** | `NOT IMPLEMENTED` | Cannot pull population-level drug labels, known ADRs, DDIs, renal/age dosing warnings, or clinical guidelines. |
| **Proactive Clinical Decision Triggers** | `NOT IMPLEMENTED` | Creating a prescription (`POST /prescriptions`) does **not** check allergies or past incidents automatically; `POST /medication-reviews` only runs when manually triggered by a clinician, and `Patient` onboarding/profile edits do not generate a Patient-Context Overview. |

---

## 14. Authentication & Authorization Audit

### Role Matrix (4 Active Roles; `SAFETY_REVIEWER` Removed)

| Capability | `DOCTOR` | `PHARMACIST` | `PATIENT` | `ADMIN` |
| :--- | :---: | :---: | :---: | :---: |
| Email/Password + Google OAuth Login & `/me` | Yes | Yes | Yes | Yes |
| Dashboard (`GET /analytics/dashboard`) | Yes (Doctor metrics) | Yes (Rx queue metrics) | Own `/patient/dashboard` | Yes (Governance metrics) |
| Patient CRUD & Archive (`POST/PATCH/DELETE /patients`) | Yes | Read/Search only | Own read-only `/patient/profile` + onboarding/token link | Metadata list (`GET /admin/patients`) only |
| Clinical Timeline / Incidents / Allergies / Docs | Yes | Yes (UI hides Docs from Pharmacist sidebar) | Own timeline/allergies/docs + `PATIENT_REPORTED` experience | **Denied (`403`)** |
| Encounters & New/Discontinue Prescriptions | Yes | Dose/status `PATCH` only | Read own Rx only (`403` write) | **Denied (`403`)** |
| Medication Review Recall (`POST /medication-reviews`) | Yes | Backend allows / UI route Doctor-only | **Denied (`403`)** | **Denied (`403`)** |
| User Provisioning, Link Tokens, Audit, Outbox, Patterns | **Denied (`403`)** | **Denied (`403`)** | **Denied (`403`)** | Yes |

### Token & Google OAuth Architecture (`auth.js`, `authRoutes.js`, `googleOAuthService.js`)
- **Passwords:** `bcryptjs` hashing; `change-password` validates current password and revokes all active `RefreshToken`s.
- **JWT & Refresh:** Access JWT (`30m`) re-queries `User` on every `requireAuth` call to block deactivated or `pendingRoleReconciliation` users immediately. Refresh JWT (`7d`) is SHA-256 hashed in `RefreshToken` (TTL-indexed). **Gap:** `POST /auth/refresh` does not rotate refresh tokens, and `PATCH /admin/users/:userId` revokes tokens on deactivation but **not** on role change.
- **Google OAuth 2.0:** Authorization Code + `S256` PKCE + HMAC-SHA256 signed `HttpOnly` cookie (`medrecall_oauth_tx`) + OIDC `nonce` + strict verification of `iss`, `aud`, `exp`, `email_verified`. Links existing accounts preserving original `role`/`hospitalId`; new Google accounts default strictly to `PATIENT` (`patientId: null`). **Gap:** `pendingTransactions` and `pendingExchanges` use process-local `Map`s (single-instance only).

---

## 15. Security & Clinical Safety Audit

- **Tenant Isolation (`assertTenantAccess`):** Enforced consistently on `Patient`, `Encounter`, `Prescription`, `MedicationIncident`, `Document`, `MedicationReview`, `MemorySync`, `AuditLog`, `User`, and `PatientLinkToken` queries.
- **Patient Ownership (`assertPatientOwnership`):** Verified on every `/api/v1/patient/*` endpoint including document downloads (`/patient/documents/:id/file`). Patients cannot claim charts by `patientCode` or ID — only via `POST /patient/onboarding` (creates new `Patient`) or atomic redemption of SHA-256 hashed `PatientLinkToken`.
- **Rate Limiting & Transport Security:** `helmet()`, `cors()`, `2mb` JSON limit, plus route-level limiters (`loginLimiter`, `uploadLimiter`, `patientUploadLimiter`, `recallLimiter`). **Gaps:** No `trust proxy` setting, no rate limiter on `/auth/refresh` / `/auth/change-password` / `/patient/link-record`, and `env.js:19-22` permits default `"dev-insecure-..."` JWT secrets in production if env vars are unset.
- **Clinical Safety Boundaries:**
  - `POST /patient/experiences` strictly forces `reportedSource: "PATIENT_REPORTED"`, `verificationStatus: "PENDING_REVIEW"`, `causalityStatus: "UNASSESSED"` (`patientPortalRoutes.js:739-741`).
  - Document extraction never promotes incidents to verified or enters Hindsight without clinician `POST /documents/:id/approve`.
  - AI/LLM extractor enforces `"PROBABLE"` if LLM attempts `"CONFIRMED"`.
  - `MedicationReview` records clinician disposition explicitly (`ACKNOWLEDGED`, `ALTERNATIVE_CONSIDERED`, `PROCEEDED_WITH_MONITORING`, `DEFERRED`, or reopened `PENDING`).

---

## 16. UI/UX Inventory (Preservation Baseline)

### Design Tokens (`frontend/tailwind.config.js`, `frontend/src/index.css`, `frontend/src/main.tsx`)
- **Warm Paper Surface Ramp:** `#f7f4ee` (`paper` / `slate-50`), `#fdfbf7` (`surface`), `#efe9df` (`raised` / `slate-100`), borders `rgba(31, 27, 22, 0.09)` (`line`), ink `#1f1b16` / `#5e554a` / `#7b7266`.
- **Forest-Green Accent Ramp:** `#2f5524` (`accent` / `teal-700`), `#4f8236` (`accent-mark` / `teal-500`), `#e8efdf` (`accent-soft`), `#16241a` (`forest`).
- **Typography:** `@fontsource/instrument-sans` (`sans`, OpenType `"ss01"`), `@fontsource/newsreader` (`display`), `tabular-nums` on tables/metrics.
- **Shapes, Shadows & Motion:** Radii `control: 10px`, `card: 14px`, `panel: 18px`; shadows `soft` & `float`; easing `calm: cubic-bezier(0.22, 1, 0.36, 1)`; `prefers-reduced-motion` respected globally.

### Reusable Architecture & Animations to Preserve
- **Landing Page (`LandingPage.tsx`, `DnaHelix.tsx`, `RecallPreview.tsx`):** Three.js WebGL double-helix + bloom composer + `IntersectionObserver` pause, Vanta `NET`, Lenis smooth scroll, GSAP `SplitText` + scrubbed storytelling.
- **App Shell (`Layout.tsx`, `GuidedDemo.tsx`, `Toast.tsx`, `ui.tsx`, `StatusBadges.tsx`):** Desktop `248px` sticky warm-paper sidebar + mobile sticky top header with horizontal-scroll nav strip (no hamburger drawer).
- **Clinical Visualizations:** Custom SVG `ColumnChart`, `LineChart`, `RankedBars`, `StackedBar`, `JourneyTimeline` (chronological vertical spine), `ReviewStepper`, `RecallInFlight`, `AlertCard`.

---

## 17. Testing Results (Observed Live Execution)

Executed without altering code, uploads, or database records:

### Backend (`cd backend; npm run lint; npm test`) — **ALL PASSING**
- **ESLint (`eslint src tests`):** Exit code `0` (`0` errors, `0` warnings).
- **Vitest (`vitest run`, v3.2.7):** **7 / 7 test files passed, 24 / 24 tests passed** (`58.35s` duration):
  - `tests/health.test.js` (`3` tests)
  - `tests/auth.test.js` (`5` tests)
  - `tests/clinical.test.js` (`2` tests)
  - `tests/recall.test.js` (`4` tests)
  - `tests/documentsAndAnalytics.test.js` (`2` tests)
  - `tests/fullWorkflows.test.js` (`3` tests)
  - `tests/googleAndPatientPortal.test.js` (`5` tests)

### Frontend (`cd frontend; npm run lint; npm test; npm run build`) — **ALL PASSING**
- **ESLint (`eslint src`):** Exit code `0`.
- **Vitest (`vitest run`, v5.1.2, jsdom):** **1 / 1 test file (`src/test/roleAndPortal.test.tsx`), 6 / 6 tests passed** (`34.54s` duration).
- **TypeScript + Vite Production Build (`tsc -b && vite build`):** Exit code `0`, `1,668` modules transformed (`13.91s`), emitted bundle-size warning (`index-DNH3KVh9.js` `616.07 kB`, `LandingPage-YK0rF-Sd.js` `686.17 kB`).

### Test Coverage Gaps
- **Zero Playwright/Cypress real-browser E2E tests** (frontend tests use mocked `fetch` in `jsdom`).
- **No live HTTP integration test against a running Google OAuth server or live Hindsight instance** (both stubbed in unit/integration tests).
- **Untested bug:** `POST /api/v1/patient/experiences` was only tested on `P001` (who already has a seeded `Encounter`), hiding the `Encounter.clinicianId: null` bug for freshly onboarded patients without encounters.

---

## 18. Known Bugs & Technical Debt

### High / Functional Bugs
1. **Newly onboarded patients cannot submit medication experiences (`backend/src/routes/patientPortalRoutes.js:721` vs `Encounter.js:8`):** `POST /api/v1/patient/experiences` creates an `Encounter` with `clinicianId: null` when the patient has no prior encounters, failing `Encounter.clinicianId` `required: true` (`400 VALIDATION_ERROR`).
2. **Hardcoded insecure JWT secrets permitted in production (`backend/src/config/env.js:19-22`):** Fallback dev strings remain active when `NODE_ENV=production` if `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` are omitted.
3. **Post-verification interventions & outcomes never sync to Hindsight (`backend/src/routes/incidentRoutes.js:405-539`):** Adding an intervention or outcome to an already-verified incident does not bump `incident.version` or enqueue `RECONCILE_EXPERIENCE`.
4. **Landing page stale role copy (`frontend/src/pages/LandingPage.tsx:22-23`):** Still displays obsolete `"Safety reviewers"`, omits `"Patients"`, and says `"Pharmacists"` run medication reviews while `/medication-review` is Doctor-only in `App.tsx:193`.
5. **Pharmacist sees broken Doctor-only link (`frontend/src/pages/PatientDetailPage.tsx:395`) and lacks Documents nav link (`frontend/src/components/Layout.tsx:48-56`):** Clicking `"Check a new medication"` redirects Pharmacists back to `/pharmacist/dashboard`, and `/documents` is missing from Pharmacist sidebar navigation despite backend + route permission.

### Medium Bugs & Edge Cases
6. **`DocumentsPage` notes textarea crushed to 1 line (`frontend/src/pages/DocumentsPage.tsx:383`):** Uses `.field` (`h-10`) without `h-auto py-2`.
7. **`PatientProfilePage` & `PatientTimelinePage` render skeleton below error alert (`frontend/src/pages/patient/PatientPortalPages.tsx:353-357, 574-579`):** Missing `!error` guard on skeleton branch.
8. **`MedicationHistoryDirectoryPage` swallows errors (`frontend/src/pages/ClinicalDirectoryPages.tsx:374-380`):** No `catch` block or error alert.
9. **Archived `Patient.patientCode` permanently blocked (`backend/src/models/Patient.js:30`) & soft-delete leaks (`clinicalRoutes.js`, `documentRoutes.js`):** Unique index lacks `partialFilterExpression: { deletedAt: null }`; prescription/document endpoints don't filter archived patients.
10. **Unhandled `MulterError`, `11000` duplicate-key, `CastError`, and unvalidated query dates (`backend/src/middleware/errorHandler.js:29-52`):** Return `500 INTERNAL_ERROR` instead of clean `400`/`409`/`413`.
11. **`POST /auth/logout` requires valid access token (`authRoutes.js:348`), refresh tokens do not rotate, and role changes do not revoke refresh tokens (`adminRoutes.js:161`).**
12. **`MemorySync` stale `PROCESSING` recovery missing (`memorySyncWorker.js`), and retry doesn't reset `attempts` (`adminRoutes.js:390-421`).**
13. **`GuidedDemo` double-mounts & double-fetches (`Layout.tsx:119,170`, `GuidedDemo.tsx:79-91`), `AdminPage` over-fetches 5 APIs on every sub-tab and lacks empty states, `env.js:25` (`localhost:8888`) differs from `.env.example` (`https://api.hindsight.vectorize.io`), and `README.md` states 18 models instead of 22.**

---

## 19. Requirements Gap Analysis (Current State vs Intended Intelligence Engine)

| Intended Capability | Current State | Gap Summary |
| :--- | :--- | :--- |
| **Source A: Full Patient Longitudinal Memory** | `PARTIALLY IMPLEMENTED` | Only exact-drug verified incidents + Hindsight incident summaries exist. `Patient` demographics, `medicalHistorySummary`, active `Prescription`s, `PatientAllergy`, `MedicationEvent`, and follow-up outcomes added post-verification are missing from Recall/Hindsight. |
| **Source B: General Medical Knowledge (FAERS, DailyMed, RxNorm, SIDER, DDI)** | `NOT IMPLEMENTED` | Zero external medical APIs, local datasets, DDI checks, contraindication rules, or therapeutic class hierarchies exist. |
| **Normalization & Concept Matching** | `PARTIALLY IMPLEMENTED` | 13-entry `BRAND_TO_INGREDIENT` map fails on combination products (`amoxicillin` vs `amoxicillin-clavulanate`), drug classes, and medical condition/ADR terminology (no RxNorm/MedDRA/SNOMED normalization). |
| **Automated Patient-Context Overview (on registration/change)** | `NOT IMPLEMENTED` | No patient-context overview model, generator, or change trigger exists. |
| **Combined Medication-Specific Intelligence** | `PARTIALLY IMPLEMENTED` | `POST /medication-reviews` only inspects single-ingredient patient history; cannot combine patient profile/concurrent meds with external labeling, interactions, or population signals; does not auto-trigger at prescribing time. |
| **Granular Multi-Source Evidence Provenance** | `PARTIALLY IMPLEMENTED` | Provenance distinguishes only `MedicationIncident` (`CLINICIAN`/`PHARMACIST`/`DOCUMENT_EXTRACTED`/`PATIENT_REPORTED`), `PatientAllergy`, and `Hindsight`. No source tags for Official Drug Labeling, Published Research, Public Adverse-Event Reports (FAERS), or DDI Databases. |
| **Safety, Non-Causation & Explainability Guards** | `PARTIALLY IMPLEMENTED` | Strong gating for `PENDING_REVIEW` and `"confirmed"` word check, but lacks FAERS non-incidence disclaimers, missing-data reporting panels, and semantic LLM verification. |

---

## 20. Recommended Architecture for the Intended Intelligence Engine

To reach the intended dual-source intelligence architecture without disturbing MedRecall's existing MERN stack, MongoDB schemas, Hindsight isolation, or warm-paper/forest-green UI:

```mermaid
flowchart LR
  subgraph Triggers["Clinical Triggers"]
    T1["Patient Registered / Updated"]
    T2["Medication Selected / Ordered"]
    T3["Incident Verified / Document Approved"]
  end

  subgraph Orch["Intelligence Orchestrator Service"]
    NORM["RxNorm / Concept Normalizer\n(Ingredient · Class · Salt · Combo)"]
    CTX["Source A: Patient Context Assembler\n(Demographics · Conditions · Active Rx · Allergies · Verified Incidents · Hindsight Recall/Reflect)"]
    MED["Source B: General Medical Evidence Retriever\n(DailyMed Labeling · OpenFDA FAERS · SIDER/DDI · Guidelines)"]
    SYN["Grounded Synthesis & Safety Verifier\n(Provenance Tagging · Correlation≠Causation · Missing-Data Check · No Invented % Confidence)"]
  end

  subgraph Stores["Existing + Additive Collections"]
    MDB[("MongoDB: Existing 22 + Reference Cache / PatientContextSnapshot / IntelligenceBrief")]
    HS["Hindsight Patient Bank\n(Allergies + Active Rx + Incidents + Outcomes)"]
  end

  T1 & T2 --> NORM --> CTX & MED
  CTX <--> MDB
  CTX <--> HS
  MED <--> MDB
  CTX & MED --> SYN --> UI["Existing MedicationReview / PatientHeader / AlertCard UI"]
  T3 -->|Outbox Reconcile| HS
```

### Key Architectural Additions (Additive, Non-Breaking)
1. **Normalize Concepts First (`rxnormNormalizer`):** Resolve brand/generic/combination strings to canonical active ingredients + RxNorm RxCUI + therapeutic classes (e.g., `Beta-Lactams` / `Penicillins`, `ACE Inhibitors`), fixing the `amoxicillin` ↔ `amoxicillin-clavulanate` gap.
2. **External Knowledge Cache & Adapter Layer (`medicalKnowledgeService`):**
   - **Official Labeling & Contraindications:** DailyMed SPL / OpenFDA Drug Label API (`/drug/label.json`), cached in a TTL MongoDB collection (`MedicalKnowledgeCache`) with exact SPL `setid` and effective dates.
   - **Public Adverse Event Signals:** OpenFDA FAERS API (`/drug/event.json`) returning disproportionality/report counts with mandatory label: *"Spontaneous FAERS counts do not measure incidence, probability, or clinical causality."*
   - **Drug-Drug Interactions:** RxNav/OpenFDA/curated structured DDI table evaluated against the patient's live `Prescription` (`status: "ACTIVE"`) list.
3. **Complete Source A Context Assembler (`patientContextService`):** Aggregate `Patient` age/sex/`medicalHistorySummary`, active `Prescription`s, `PatientAllergy`, `VERIFIED`/`CORRECTED` incidents, unverified candidates (explicitly tagged unverified), and Hindsight Recall (with `PatientAllergy` and `Prescription` changes also retained in Hindsight).
4. **Evidence-Provenance Envelope:** Extend `MedicationReview.evidence` (and an optional `PatientContextOverview` snapshot) so every finding carries an explicit `evidenceSource` enum (`VERIFIED_PATIENT_HISTORY`, `PATIENT_REPORTED_UNVERIFIED`, `CLINICIAN_REVIEWED_DOCUMENT`, `OFFICIAL_DRUG_LABELING`, `DRUG_INTERACTION_DATABASE`, `PUBLIC_ADVERSE_EVENT_REPORT`, `PUBLISHED_RESEARCH`) plus explicit `missingInformation` gaps (e.g., `"Renal function / eGFR not recorded"`, `"Patient age missing"`).

---

## 21. Prioritized Implementation Roadmap

| Priority | Phase | Scope | Key Target Files |
| :--- | :--- | :--- | :--- |
| **P0 (Immediate Bug & Security Fixes)** | Stabilize & Secure Current Platform | 1. Allow optional `Encounter.clinicianId` (or dedicated system/self-report marker) for `POST /patient/experiences`.<br>2. Reject default JWT secrets when `NODE_ENV=production`.<br>3. Enqueue Hindsight `RECONCILE_EXPERIENCE` on `interventions`/`outcomes` + reconcile/delete superseded `_v1` docs.<br>4. Fix `Patient.patientCode` partial unique index & archived-patient filters.<br>5. Fix UI bugs (`LandingPage.tsx` stale roles, `PatientDetailPage.tsx:395` Pharmacist link, Pharmacist sidebar `Documents`, `DocumentsPage.tsx` textarea height, `PatientProfilePage`/`PatientTimelinePage` skeleton+error, `MedicationHistoryDirectoryPage` catch). | `Encounter.js`, `patientPortalRoutes.js`, `env.js`, `incidentRoutes.js`, `hindsightClient.js`, `Patient.js`, `errorHandler.js`, `LandingPage.tsx`, `Layout.tsx`, `PatientDetailPage.tsx`, `DocumentsPage.tsx`, `PatientPortalPages.tsx`, `ClinicalDirectoryPages.tsx` |
| **P1 (Concept Normalization & Richer Patient Memory)** | Upgrade Source A | 1. Expand `medNormalizer.js` to combo-ingredient tokenization + drug-class/cross-reactivity mapping.<br>2. Include demographics, `medicalHistorySummary`, active `Prescription`s, and `PatientAllergy` in `runMedicationReview` + Hindsight bank sync.<br>3. Build Patient-Context Overview generator triggered on patient onboarding/clinical updates. | `medNormalizer.js`, `recallService.js`, `memorySyncWorker.js`, `patientRoutes.js` |
| **P2 (General Medical Knowledge Adapters)** | Build Source B | 1. Implement cached OpenFDA Label + DailyMed SPL + OpenFDA FAERS + RxNorm adapters with graceful `UNAVAILABLE` degradation.<br>2. Add active-prescription DDI & contraindication evaluator.<br>3. Enforce strict safety wording (no FAERS incidence claims, no invented probabilities). | New `services/knowledge/*` + `models/MedicalKnowledgeCache.js` |
| **P3 (Dual-Source Intelligence Synthesis & UI Reuse)** | Combine Source A + Source B | 1. Synthesize Source A + Source B findings with 7-tier `evidenceSource` provenance and explicit `missingData` notices.<br>2. Surface dual-source sections inside existing `AlertCard.tsx`, `PatientHeader.tsx`, and `MedicationReviewPage.tsx` using current design tokens (`#f7f4ee`, `#fdfbf7`, `#2f5524`).<br>3. Add optional pre-prescribing review warning inside `PatientDetailPage` Medications tab. | `recallService.js`, `AlertCard.tsx`, `MedicationReviewPage.tsx`, `PatientDetailPage.tsx` |
| **P4 (Verification, Production Hardening & Ops)** | QA & Deployment | 1. Redis/Mongo-backed OAuth transaction store, refresh token rotation, `trust proxy`, `MulterError` handling.<br>2. Automated tests for new-patient self-reporting, DDI/cross-reactivity, and live external API fallbacks.<br>3. Add `Dockerfile` / deployment manifests if needed. | `googleOAuthService.js`, `authRoutes.js`, `backend/tests/*`, `frontend/src/test/*` |

---

## 22. Risks, Dependencies & Configuration Requirements

- **External API Availability & Rate Limits (OpenFDA / DailyMed / RxNav):** Public NIH/FDA APIs can throttle (`429`) or time out; MedRecall **must** cache responses locally in MongoDB with TTLs and degrade to `KNOWLEDGE_UNAVAILABLE` without blocking clinicians (mirroring Hindsight's `UNAVAILABLE` vs `EMPTY` pattern).
- **Google OAuth Credentials (`NEEDS VERIFICATION` Live):** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_CALLBACK_URL` are blank in `.env.example`; real end-to-end Google login awaits valid Google Cloud Console credentials configured in `backend/.env`.
- **Hindsight & LLM Secrets:** Production requires a running Hindsight instance (`HINDSIGHT_BASE_URL` + `HINDSIGHT_API_KEY`) and, if LLM extraction is desired beyond deterministic regexes, `LLM_API_KEY` + `LLM_API_BASE_URL` (ensuring a BAA / zero-retention enterprise endpoint before any non-synthetic PHI is ever handled).
- **PHI & De-identification Boundary:** Currently, free-text incident/document descriptions are sent unredacted to Hindsight and `LLM_API_BASE_URL`. A PHI scrubber/redaction gate must precede any non-synthetic deployment.
- **Regulatory / Clinical Liability Risk:** External FAERS data contains unverified, duplicate, and biased spontaneous reports. Every UI card and AI summary must preserve the non-causation boundary and clinician sign-off authority already established in MedRecall.
