# MedRecall — Outcome-Aware Medication Safety Intelligence

> **Every medication experience should inform the next decision.**

**MedRecall** is an outcome-aware clinical memory and medication safety intelligence prototype built on the **MERN stack** (MongoDB + Mongoose, Express.js, React 19 + Vite + TypeScript + Tailwind CSS, Node.js) with **Hindsight** as a long-term contextual memory layer.

It preserves the connected story of a patient's medication experiences—what was prescribed, what reaction occurred, why therapy changed, what intervention was performed, and what follow-up outcome was documented—and brings **evidence-verified, source-linked history** back into the prescribing workflow right before the next medication order.

> **Clinical Boundary & Disclaimer:** MedRecall is a clinical information-support prototype for **synthetic/demo data only**. It does **not** diagnose, prescribe, discontinue medications, determine clinical causality, or replace clinician judgement.

---

## Why MedRecall?

In clinical workflows, medication context is often fragmented across prescriptions, encounter notes, discharge PDFs, and incident logs. When a clinician reviews a new order:

1. **Unverified claims must not become memory.** Extracted document drafts and patient-reported experiences stay isolated (`PENDING_REVIEW`) until an authorised clinician verifies them.
2. **Memory outages must never look like "no history."** MedRecall explicitly distinguishes `SUCCESS`, `EMPTY`, `PARTIAL`, and `UNAVAILABLE` retrieval states.
3. **Every recalled claim must trace to a source record.** Hindsight `Recall` and `Reflect` outputs are cross-checked against authoritative MongoDB records; unsupported citations or inflated causality labels (such as claiming `"confirmed"` without a `CONFIRMED` source record) are dropped automatically.
4. **Strict tenant and patient isolation.** Patient memories live in isolated server-side banks (`medrecall_t_<tenant>_p_<patient>`) with zero direct PHI in memory payloads, and institutional analytics only surface de-identified aggregate signals meeting the `PATTERN_MIN_CASE_THRESHOLD` (`3+` cases).

---

## System Architecture

```mermaid
flowchart LR
  UI["React 19 + Vite + Tailwind UI<br/>(Doctor · Pharmacist · Patient · Admin)"] -->|HTTPS / Bearer JWT| API["Express REST API (/api/v1)<br/>RBAC · Tenant & Ownership Guards"]
  API -->|Source of Truth| DB[("MongoDB / Mongoose<br/>(24 Collections)")]
  API -->|Private Uploads| FS["Local Private Storage<br/>(SHA-256 · UUID keys)"]
  DB -->|Transactional Outbox| Worker["MemorySync Outbox Worker<br/>(Idempotent · Stale Recovery · Backoff)"]
  Worker -->|PHI-Redacted Retain / Reconcile| HS["Hindsight Memory Service<br/>(Isolated Patient & Tenant Banks)"]
  API -->|Recall / Reflect| HS
  API -->|RxNorm · DailyMed · OpenFDA Label & FAERS| KB["General Medical Knowledge Layer<br/>(TTL MongoDB Cache + Rate-Limit Handling)"]
  API -->|Claim & Source Verification| DB
```

### Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, Vite 6, Tailwind CSS 3, React Router 7, GSAP, Three.js/Vanta, Lenis |
| **Backend** | Node.js (ESM), Express 4, Zod validation, Helmet, CORS, Express Rate Limit, Multer, `pdf-parse` |
| **Database** | MongoDB + Mongoose 8 (with persistent local WiredTiger fallback via `mongodb-memory-server` in dev) |
| **Authentication** | JWT access tokens + SHA-256 hashed refresh tokens with revocation, Google OAuth 2.0 (PKCE `S256` + HttpOnly signed state cookie + `google-auth-library`) |
| **Memory Layer** | Hindsight HTTP Gateway (`Retain`, `Recall`, `Reflect`, `Reconcile`) + MongoDB Outbox Worker (with PHI redaction) |
| **Medical Knowledge** | NIH RxNorm/RxNav, NIH DailyMed SPL, OpenFDA Drug Labels & FAERS + `MedicalKnowledgeCache` (TTL) |
| **Testing & Lint** | Vitest, Supertest, React Testing Library, jsdom, ESLint 9 |

---

## Role-Based Access Control (4 Active Roles)

MedRecall enforces centralized role, tenant (`hospitalId`), and patient-ownership checks at both the Express middleware/service layer and React Router guards:

| Role | Default Dashboard | Core Workspace & Capabilities | Restricted From |
| :--- | :--- | :--- | :--- |
| **`DOCTOR`** | `/doctor/dashboard` | Patient CRUD/archive, encounters, prescriptions (create, dose adjust, discontinue, version history), incident verification/correction, interventions & outcomes, document review/approval, Medication Review Recall, profile/password | Admin governance, cross-tenant data |
| **`PHARMACIST`** | `/pharmacist/dashboard` | Prescription queue, permitted dosage/status updates, patient search & timelines, medication history, incident & document review, profile/password | Creating/discontinuing prescriptions, patient creation/archive, Admin governance |
| **`PATIENT`** | `/patient/dashboard` | Isolated Patient Portal: read-only medical profile, prescriptions & medication history, allergies, `JourneyTimeline`, document upload/download, self-reported experiences (`PATIENT_REPORTED` + `PENDING_REVIEW`), account & Google linking | Other patients' records (`403`), clinician verification, Hindsight recall, Admin routes |
| **`ADMIN`** | `/admin/dashboard` | User & role provisioning, legacy role reconciliation, single-use expiring `PatientLinkToken` issuance/revocation, system health, tenant-scoped `MemorySync` outbox runs/retries, audit logs, de-identified Institutional Insights (`3+` cases) | Unrestricted clinical patient timelines, prescribing, incident editing |

---

## Key Capabilities

### 1. Clinical Core, Patient Context & Dual-Source Intelligence
* **Patient Context Assembler ([patientContextService.js](backend/src/services/patientContextService.js)) & Overview ([patientOverviewService.js](backend/src/services/patientOverviewService.js)):** Aggregates demographics/age, conditions, allergies, active/previous prescriptions, verified incidents, interventions, outcomes, and pending unverified patient/document reports. Automatically generates and refreshes `PatientContextOverview` on patient creation and clinical updates (`GET /patients/:patientId/overview`, `POST /patients/:patientId/overview/refresh`).
* **Medication Normalization ([medNormalizer.js](backend/src/services/medNormalizer.js)):** Splits combination products (e.g. `Amoxicillin-Clavulanate` → `["amoxicillin", "clavulanate"]`) and resolves standardized drug concepts, RxCUIs, and EPC/ATC drug classes via **NIH RxNav / RxNorm** ([rxnormAdapter.js](backend/src/services/knowledge/rxnormAdapter.js)) with ambiguity detection and local fallback.
* **General Medical Knowledge Engine ([knowledgeService.js](backend/src/services/knowledge/knowledgeService.js)) & Cache ([MedicalKnowledgeCache.js](backend/src/models/MedicalKnowledgeCache.js)):** Integrates **RxNorm**, **DailyMed SPL**, **OpenFDA Drug Labels** (contraindications, boxed warnings, warnings, interactions section), and **OpenFDA FAERS** (spontaneous signal counts strictly accompanied by non-causation disclaimers), cached in MongoDB with TTL freshness, `429`/timeout retry, and honest `KNOWLEDGE_UNAVAILABLE` reporting. External structured DDI APIs (`DDI_API_BASE_URL`) and optional research data (**SIDER 4.1**, non-commercial `CC-BY-NC-SA 4.0`, unmaintained since 2015 via `SIDER_DATA_PATH`) are cleanly isolated and never fabricated (note: NIH RxNav's DDI endpoint was retired by NLM).
* **Dual-Source Intelligence & Privacy Boundary ([clinicalIntelligenceService.js](backend/src/services/clinicalIntelligenceService.js), [phiRedactor.js](backend/src/services/phiRedactor.js)):** Combines Source A (structured MongoDB + PHI-redacted Hindsight patient bank for verified incidents, verified allergies, and prescriptions) with Source B (official labeling, FAERS, label interaction checks), detects missing clinical gaps, rejects ungrounded or causal LLM claims, and preserves clinician disposition sign-off (`GET /medication-reviews/:reviewId`).
* **Versioned Prescriptions & Event Ledger:** Every initiation, dose change, hold, discontinuation, allergy, incident verification, intervention (including post-verification Hindsight reconciliation), and outcome writes to `PrescriptionHistory` and `MedicationEvent`.

### 2. Google OAuth 2.0 & Secure Patient Record Linking
* **Google Sign-In ([googleOAuthService.js](backend/src/services/googleOAuthService.js)):** Server-side Authorization Code flow with PKCE (`S256`), HMAC-signed HttpOnly state cookie (`medrecall_oauth_tx`), OIDC `nonce` check, and backend ID token validation (`iss`, `aud`, `exp`, `email_verified`).
* **Safe Role Preservation & Account Linking:** Existing Doctor, Pharmacist, Patient, or Admin accounts with a matching verified email link securely while preserving their assigned role and hospital. Brand-new Google registrants are assigned `PATIENT` only and routed to `/patient/onboarding`.
* **Single-Use Expiring Patient Link Tokens ([PatientLinkToken.js](backend/src/models/PatientLinkToken.js)):** Patients cannot claim an existing hospital chart by entering a patient ID. They either create a new personal chart during onboarding or redeem an administrator-issued, SHA-256 hashed, single-use expiring invitation token. See [docs/GOOGLE_OAUTH_SETUP.md](docs/GOOGLE_OAUTH_SETUP.md) for Google Cloud Console setup.

### 3. Guarded Document Pipeline & Institutional Safety Insights
* **Document Extraction & Clinician Gate ([extractorService.js](backend/src/services/extractorService.js)):** Validates `.pdf` (`%PDF-` magic bytes) and `.txt` files up to `10 MB`, stores privately with UUID keys and SHA-256 checksums, extracts candidate fields with line/page provenance (via optional OpenAI-compatible LLM or deterministic fallback, never outputting `CONFIRMED` causality), and distinguishes `VERIFIED` vs `CORRECTED` on clinician approval.
* **De-identified Pattern Analytics ([patternService.js](backend/src/services/patternService.js)):** Aggregates verified tenant incidents by normalized ingredient and reaction type, suppressing any group below `PATTERN_MIN_CASE_THRESHOLD` (`3` by default) and excluding soft-deleted records.

---

## Project Structure

```text
MedRecall/
├── backend/
│   ├── src/
│   │   ├── config/          # Env loader, MongoDB + local WiredTiger setup, structured logger
│   │   ├── integrations/    # Hindsight HTTP gateway (Retain, Recall, Reflect, Reconcile)
│   │   ├── middleware/      # JWT auth, RBAC, tenant & patient ownership guards, error envelope
│   │   ├── models/          # 24 Mongoose schemas (UUID keys, schema v1.2.0)
│   │   ├── routes/          # auth, patientPortal, patients, clinical, incidents, documents, reviews, analytics, admin
│   │   ├── scripts/         # seedSynthetic.js & migrateUsersAndRoles.js
│   │   ├── services/        # clinicalIntelligence, patientContext, patientOverview, phiRedactor, knowledge/*, recall, Google OAuth, extractor, pattern analytics, medNormalizer
│   │   └── workers/         # Outbox MemorySync worker (idempotent sync, stale recovery, exponential backoff)
│   └── tests/               # Vitest + Supertest integration suite (9 files, 30 tests)
├── frontend/
│   ├── src/
│   │   ├── components/      # Layout, AlertCard, GuidedDemo, DnaHelix, RecallPreview, charts, journey timeline
│   │   ├── lib/             # API client (401 refresh retry), AuthProvider, types, formatting
│   │   ├── pages/           # Role dashboards, clinical pages, Patient Portal, Admin console, Profile
│   │   └── test/            # Vitest + React Testing Library role & portal tests
│   └── vitest.config.ts
├── docs/
│   └── GOOGLE_OAUTH_SETUP.md
├── .env.example
└── README.md
```

---

## Quickstart

### Prerequisites
* **Node.js** `18+` (recommended `20+`) and `npm`
* *(Optional)* External MongoDB / Atlas URI — if `MONGODB_URI` is left blank in development, MedRecall automatically starts a persistent local WiredTiger MongoDB in `backend/.local-mongodb` and seeds synthetic demo data.
* *(Optional)* Running Hindsight server (`HINDSIGHT_BASE_URL`) — if unavailable, clinical writes still persist safely and Medication Review displays `MEMORY_UNAVAILABLE` alongside available structured records.

### 1. Install Dependencies

**Windows PowerShell:**
```powershell
cd backend; npm install
cd ..\frontend; npm install
```

**macOS / Linux (Bash):**
```bash
cd backend && npm install
cd ../frontend && npm install
```

### 2. Configure Environment Variables (Optional for Local Demo)

Copy `.env.example` to `.env` inside `backend/` and `frontend/`. Local defaults work out of the box without any manual `.env` setup.

| Variable (`backend/.env`) | Default / Example | Purpose |
| :--- | :--- | :--- |
| `PORT` | `8000` | Express API port |
| `MONGODB_URI` | *(empty in dev)* | External MongoDB URI (required when `NODE_ENV=production`) |
| `MONGODB_LOCAL_DATA_DIR` | `./.local-mongodb` | Local WiredTiger data directory when `MONGODB_URI` is empty |
| `ALLOW_SYNTHETIC_SEED` | `true` | Auto-seeds synthetic demo accounts & patients `P001`–`P004` in dev |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | *(dev fallback)* | Signing secrets for access (`30m`) & refresh (`7d`) JWTs |
| `HINDSIGHT_BASE_URL` | `http://localhost:8888` | Hindsight memory service base URL |
| `HINDSIGHT_API_KEY` | *(empty)* | Optional bearer token for hosted Hindsight |
| `UPLOAD_DIR` / `UPLOAD_MAX_BYTES` | `./uploads` / `10485760` | Private document storage folder & max upload size (10 MB) |
| `LLM_API_KEY` / `LLM_API_BASE_URL` / `LLM_MODEL` | *(empty)* | Optional OpenAI-compatible extractor (falls back to deterministic extractor) |
| `PATTERN_MIN_CASE_THRESHOLD` | `3` | Minimum verified cases required before surfacing an institutional signal |
| `CORS_ORIGIN` / `FRONTEND_URL` | `http://localhost:5173` | Allowed frontend origin and OAuth redirect base URL |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_CALLBACK_URL` | *(empty)* | Google OAuth 2.0 credentials ([setup guide](docs/GOOGLE_OAUTH_SETUP.md)) |
| `EXTERNAL_KNOWLEDGE_ENABLED` | `true` *(false in Vitest)* | Enables RxNorm, DailyMed, and OpenFDA external API lookups |
| `OPENFDA_API_KEY` / `DDI_API_BASE_URL` / `SIDER_DATA_PATH` | *(empty)* | Optional OpenFDA rate-limit key, licensed DDI API, or local SIDER 4.1 TSV |
| `KNOWLEDGE_API_TIMEOUT_MS` / `KNOWLEDGE_CACHE_TTL_HOURS` | `4000` / `24` | External medical API timeout and `MedicalKnowledgeCache` TTL |
| `TRUST_PROXY` | `false` *(1 in prod)* | Express `trust proxy` setting for reverse-proxy rate limiting |

Frontend (`frontend/.env`):
* `VITE_API_URL=http://localhost:8000/api/v1`

### 3. Migrate & Seed (If Using an External `MONGODB_URI`)

```powershell
cd backend; npm run migrate; npm run seed
```

### 4. Start Backend & Frontend

**Terminal 1 — Backend API (`http://localhost:8000`):**
```powershell
cd backend; npm run dev
```

**Terminal 2 — Frontend UI (`http://localhost:5173`):**
```powershell
cd frontend; npm run dev
```

---

## Synthetic Demo Accounts (`Pass@1234`)

All four roles are available as one-click demo buttons on `/login` in development:

| Role | Email | Password | Landing Route |
| :--- | :--- | :--- | :--- |
| **Doctor** | `doctor@medrecall.demo` | `Pass@1234` | `/doctor/dashboard` |
| **Pharmacist** | `pharmacist@medrecall.demo` | `Pass@1234` | `/pharmacist/dashboard` |
| **Patient** | `patient@medrecall.demo` *(linked to `P001`)* | `Pass@1234` | `/patient/dashboard` |
| **Admin** | `admin@medrecall.demo` | `Pass@1234` | `/admin/dashboard` |

### Seeded Clinical Scenarios
* **`P001`:** Complete connected medication story — `Amoxicillin` (`500 mg TID`) → generalized maculopapular rash (`SUSPECTED`, clinician-verified) → switched to `Azithromycin` → outcomes `IMPROVED` & `RESOLVED`, plus a verified allergy record and `MedicationEvent` ledger.
* **`P002`:** `Metformin` history (`DOSE_ADJUSTED` → `IMPROVED`), a `PENDING_REVIEW` `PATIENT_REPORTED` `Lisinopril` dry cough incident (ideal for demonstrating the **Before → Verify/Retain → After Recall** flow), and a pending document extraction draft (`Synthetic_Followup_Note_P002.txt`).
* **`P003` & `P004`:** Additional verified `Amoxicillin` reactions so institutional pattern analytics trigger above the `3+` threshold on `/admin/insights`.

---

## Verification & Automated Tests

Run the full lint, unit/integration test, and production build checks:

```powershell
# Backend: ESLint + Vitest + Supertest (9 test files, 30 tests)
cd backend; npm run lint; npm test

# Frontend: ESLint + Vitest + React Testing Library (7 tests) + TypeScript & Vite build
cd frontend; npm run lint; npm test; npm run build
```

* **Backend suite (`backend/tests/`):** Covers health & error envelopes, JWT + refresh rotation/revocation, RBAC & audit logging, combination-drug normalization, versioned prescriptions & outcomes, Hindsight Retain/Recall/Reflect/Reconcile verification & PHI redaction, `UNAVAILABLE` vs `EMPTY` vs `PARTIAL` states, RxNorm/DailyMed/OpenFDA Label/FAERS/cache/429 handling, dual-source clinical intelligence, automatic patient context overviews, PDF/TXT upload & approval gating, de-identified pattern thresholds, Google OAuth PKCE/CSRF/ID-token validation, Patient Portal ownership & self-report onboarding, single-use `PatientLinkToken` redemption, legacy `SAFETY_REVIEWER` safe migration, and Phase 1 production/security regressions.
* **Frontend suite (`frontend/src/test/roleAndPortal.test.tsx`):** Covers `LoginPage` Google sign-in + 4 demo roles, role-based navigation and cross-role route blocking for `DOCTOR`, `PHARMACIST`, `PATIENT`, and `ADMIN`, `AlertCard` disposition reopening (`PENDING`), dual-source intelligence provenance & FAERS disclaimers, `PatientOverviewPanel` rendering/refresh, and `ProfilePage` password updates.
