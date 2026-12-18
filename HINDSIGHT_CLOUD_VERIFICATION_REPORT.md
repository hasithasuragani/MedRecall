# MedRecall — Hindsight Cloud Integration & Verification Report

**Target Service:** `https://api.hindsight.ai` (Hindsight Cloud API v1.3.0)  
**Configured Bank ID:** `medrecall` (`HINDSIGHT_BANK_ID=medrecall`)  
**API Key Status:** Configured via gitignored `backend/.env` (`hsk_4dcdae...6042`, redacted; zero credentials in tracked source files)  
**Authoritative Database:** MongoDB (`backend/.local-mongodb`, database `medrecall`, zero resets/deletions performed)

---

## 1. Architecture & Compatibility Changes

Before connecting the live bank, an OpenAPI (`GET /openapi.json`) and live Hindsight Cloud `1.3.0` probe identified four compatibility mismatches between the prior client code and Hindsight Cloud, which were fixed while preserving backwards-compatible per-patient bank behavior for unit tests:

1. **Shared Bank Mode + Strict Patient Isolation (`backend/src/integrations/hindsightClient.js`, `backend/src/config/env.js`):**
   - Added `HINDSIGHT_BANK_ID` (`env.hindsightBankId`) support in `HindsightGateway`.
   - When `HINDSIGHT_BANK_ID=medrecall` is configured:
     - All patient records use `tags: ["tenant:<hospitalId>", "patient:<patientId>", "scope:patient"]`, `observation_scopes: [["tenant:<hospitalId>", "patient:<patientId>", "scope:patient"]]`, and namespaced `document_id` (`t_<hospitalId>_p_<patientId>_<documentId>`).
     - All de-identified institutional signals use `tags: ["tenant:<hospitalId>", "scope:institution"]`, `observation_scopes: [["tenant:<hospitalId>", "scope:institution"]]`, and `document_id` (`inst_t_<hospitalId>_<documentId>`).
     - Every `recallPatient()` and `reflectPatient()` call passes `tags_match: "all_strict"` with the patient's exact `(tenant, patient, scope:patient)` tags **and** enforces secondary client-side tag/metadata verification before unwrapping `document_id`.
   - When `HINDSIGHT_BANK_ID` is unset (`""`), `HindsightGateway` preserves the legacy dynamic `medrecall_t_<tenantId>_p_<patientId>` / `medrecall_t_<tenantId>_institutional` bank naming.

2. **Cloud OpenAPI Schema Fixes (`backend/src/integrations/hindsightClient.js`):**
   - Coerced all `metadata` map values to strings (`dict[str, str]`), preventing Hindsight Cloud `422` errors on numeric `schema_version` or boolean `reconciled` flags.
   - Updated document reconciliation deletion to use Hindsight Cloud's actual `DELETE /v1/default/banks/{bank_id}/documents/{document_id}` route (replacing the non-existent `/memories/{document_id}` path).
   - Fixed `reflectPatient()` `based_on` extraction to support Hindsight Cloud `1.3.0`'s `{ memories: [...], mental_models: [...], directives: [...] }` object shape alongside flat arrays.
   - Set `HINDSIGHT_TIMEOUT_SECONDS=20` in `backend/.env` (and `15` in `.env.example`), resolving the prior `1.5s` default timeout failures observed across `.local-mongodb` (`RETAIN` took `3.2s–7.5s`; `REFLECT` took `4.8s–7.4s`).
   - Isolated `dotenv.config()` in `backend/src/config/env.js` from Vitest (`NODE_ENV !== "test" && !process.env.VITEST`) so local `.env` secrets/toggles do not bleed into automated unit tests.

3. **Reflect Claim Grounding Fix (`backend/src/services/clinicalIntelligenceService.js`):**
   - Updated `verifyReflectClaims()` to allow consolidated Hindsight `observation` nodes (`document_id: null`, `metadata: null`) only when raw source-grounded `world`/`experience` facts exist in `based_on` and resolve strictly to authoritative verified MongoDB records (`MedicationIncident`, `VERIFIED`/`CORRECTED` `PatientAllergy`, and `Prescription` history including `DISCONTINUED` prescriptions).
   - Rejects any ungrounded/bogus reference (`omittedUnsupported: true`) and continues enforcing cautious uncertainty wording.

4. **Verified Record Seeding & Structured Logging (`backend/src/services/seedService.js`, `backend/src/workers/memorySyncWorker.js`, `backend/src/integrations/hindsightClient.js`):**
   - Extended `ensureSyncForVerifiedIncidents()` to idempotently enqueue verified allergies (`RETAIN_PATIENT_ALLERGY`) and prescriptions (`RETAIN_PATIENT_PRESCRIPTION`) alongside verified incidents (`RETAIN_EXPERIENCE`), while continuing to exclude unverified `PATIENT_REPORTED` / `PENDING_REVIEW` reports.
   - Added PHI-safe structured operational logging (`HINDSIGHT_BANK_VERIFY`, `HINDSIGHT_RETAIN`, `HINDSIGHT_RECONCILE_DELETE`, `HINDSIGHT_RETAIN_INSTITUTIONAL`, `HINDSIGHT_RECALL`, `HINDSIGHT_REFLECT`, and `MemorySync` job outcomes) logging IDs, status, bank ref, document ref, and latency with zero clinical narrative or patient PII/PHI.

---

## 2. Live Verification Results (`https://api.hindsight.ai`, bank `medrecall`)

### 2.1 Connectivity & Bank Configuration
- **`verifyConfiguredBank()`:** `PUT /v1/default/banks/medrecall` -> `200 OK` (`latencyMs: 1729`–`1951`, mission configured).
- **`GET /api/v1/health/ready`:** `200 OK` -> `{"status":"ok","database":"ok","hindsight":"ok"}`.
- **`GET /api/v1/admin/system-health` (post-sync):** `200 OK` -> `{"api":"ok","database":"ok","hindsight":"ok","syncHealth":{"SYNCED":11},"failedExtractionsCount":0,"pendingDocumentReviewsCount":1}`.

### 2.2 Outbox Recovery & Synchronization (No Database Reset)
- Initial `.local-mongodb` outbox state contained `4` `FAILED` `RETAIN_EXPERIENCE` jobs (`attempts: 5`, `lastError: "fetch failed"`) plus `3` newly queued verified allergy/prescription jobs (`PENDING: 3, FAILED: 4`).
- Retried all `4` `FAILED` jobs via `POST /api/v1/admin/memory-sync/:id/retry` (`200 OK -> status: "RETRY"`), then ran `POST /api/v1/admin/memory-sync/run`:
  - **Outbox Pass 1:** `200 OK` -> `{"processed":11}`
  - **Final MongoDB `MemorySync` Counts:** `{"SYNCED": 11}` (`0` failed, `0` pending):
    - `4` patient experience records (`P001` Amoxicillin rash + Azithromycin switch, `P002` Metformin GI upset + XR adjustment, `P003` Amoxicillin rash, `P004` Amoxicillin rash)
    - `1` verified allergy (`P001` moderate `amoxicillin` allergy)
    - `2` prescription records (`P001` `DISCONTINUED` Amoxicillin v2, `P002` `ACTIVE` Metformin v1)
    - `4` de-identified institutional signals (`inst_t_<hospitalId>_inst_<incidentId>_v1`)
- **Hindsight Cloud Bank Snapshot (`GET /v1/default/banks`):**
  - `bank_id`: `"medrecall"`
  - `fact_count`: **`46`**
  - `last_write_at`: `"2026-12-18T13:46:08.033000+00:00"`
- **Clinical Safety Check:** `P002`'s unverified `PATIENT_REPORTED` (`PENDING_REVIEW`) Lisinopril dry cough incident (`3ce95175-...`) has **no `MemorySync` job (`null`)** and did **not** enter Hindsight memory (`P002` recall for `"Lisinopril dry cough"` returned `0` Lisinopril items).

### 2.3 Real `RECALL`, `REFLECT`, and Intelligence Integration (`P001` + Amoxicillin)
- **`POST /api/v1/medication-reviews` (`P001` + Amoxicillin):**
  - HTTP `201 Created`, `retrievalStatus: "SUCCESS"`, `recallLatencyMs: 8707`, `evidenceCount: 1`
  - **Live Hindsight `RECALL`:** `status: "SUCCESS"`, `resultCount: 10`, `latencyMs: 1992` (returned `P001` verified Amoxicillin allergy, discontinued Rx v2, and verified rash/Azithromycin switch incident + observations)
  - **Live Hindsight `REFLECT`:** `status: "SUCCESS"`, `basedOnCount: 11`, `latencyMs: 6576`; all source-backed facts matched `P001`'s authoritative MongoDB records and preserved `"causality status ... suspected"` without claiming confirmed causality.
- **`POST /api/v1/patients/:id/overview/refresh` (`P001`):**
  - HTTP `200 OK`, `hindsightStatus: "SUCCESS"`, `contextVersion: 4`.

### 2.4 Cross-Patient Isolation Verification
- **`P002` `RECALL` querying `"Amoxicillin maculopapular rash Azithromycin allergy"`:**
  - Returned **`0` `P001` documents** (`8` items returned; every document item belonged strictly to `patientId: 716a4b58-ab06-46b2-b47d-741253359637` (`P002`, Metformin)).
- **`P002` `REFLECT` asking `"Does this patient have any Amoxicillin rash, Amoxicillin allergy, or Azithromycin switch?"`:**
  - Response: *"The available clinical records for this patient do not indicate any history of Amoxicillin rash, Amoxicillin allergy, or an Azithromycin switch. The documented medication experiences for this patient are limited to Metformin..."*
  - `based_on` patient IDs/tags strictly matched only `P002` (`716a4b58-...`).
- **`P003` `RECALL` querying `"Metformin gastrointestinal upset extended-release"`:**
  - Returned **`0` `P002` documents** (`4` items returned; every document item belonged strictly to `patientId: 789b9c6a-7ad4-4900-a8b0-9198e87e72cf` (`P003`, Amoxicillin)).

---

## 3. Environment Variables Reference

Configure these in `backend/.env` (gitignored):
- `HINDSIGHT_BASE_URL=https://api.hindsight.ai`
- `HINDSIGHT_BANK_ID=medrecall`
- `HINDSIGHT_API_KEY=<redacted-cloud-api-key>`
- `HINDSIGHT_TIMEOUT_SECONDS=20`

---

## 4. Automated Lint, Test & Build Verification

- **Backend Lint & Vitest (`cd backend; npm run lint; npm test`):**
  - ESLint: `0` errors
  - Vitest: **`9/9` test files passed, `31/31` tests passed** (including the new shared-bank `tags`/`all_strict`/`documents DELETE`/`based_on.memories` test in `backend/tests/recall.test.js`)
- **Frontend Lint, Vitest & Build (`cd frontend; npm run lint; npm test; npm run build`):**
  - ESLint: `0` errors
  - Vitest: **`1/1` test file passed, `7/7` tests passed**
  - Production Build (`tsc -b && vite build`): passed cleanly (`dist/` built)

