# MEDRECALL — DATA REALITY CHECK & PROVENANCE AUDIT

**Verification Date:** `2026-12-18` (`13:19–13:22 UTC` / `18:49–18:52 IST`)  
**Scope:** Live inspection of `c:\Users\Srinivas\Desktop\med\MedRecall\backend\.local-mongodb`, filesystem `.env*` / datasets, live NIH/FDA API adapters, `MedicalKnowledgeCache`, end-to-end `P001` workflow, and frontend component-to-source tracing — performed **without** modifying application code, resetting MongoDB, or deleting existing records.

---

## 1. Complete MongoDB Patient & Seeded Data Inventory

Inspected directly against persistent local WiredTiger MongoDB (`backend/.local-mongodb`, DB `medrecall`) at `2026-12-18T13:19:56Z` (pre-workflow baseline) and `13:21:57Z` (post-`P001` E2E run).

### Collection Counts & Classification

| Category | Model / Collection | Pre-E2E Count | Origin Classification | Generator / Writer Location | Frontend Hardcoded Equivalent? |
| :--- | :--- | :---: | :--- | :--- | :--- |
| **Hospital** | `Hospital` (`hospitals`) | `1` | Synthetic Demo | `backend/src/services/seedService.js` (`"MedRecall Demo General Hospital"`) | No (text copy in `LandingPage.tsx` only) |
| **Users (Doctors / Pharmacists / Admins / Patients / Legacy)** | `User` (`users`) | `5` | Synthetic Demo (`4` active + `1` disabled legacy `SAFETY_REVIEWER`) | `seedService.js` (`doctor@`, `pharmacist@`, `admin@`, `patient@medrecall.demo`); legacy `safety@medrecall.demo` (`role: null`, `isActive: false`) from pre-Phase-1 DB migrated by `migrationService.js` | `LoginPage.tsx` hardcodes `DEMO_ACCOUNTS` list (`doctor`, `pharmacist`, `patient`, `admin`) as login quick-fill buttons |
| **Patients** | `Patient` (`patients`) | `4` | Synthetic Demo (`isSynthetic: true`) | `seedService.js`: `P001` (`Synthetic Patient P001`, DOB `1986-04-12`), `P002` (DOB `1978-09-23`), `P003` (DOB `1991-02-10`), `P004` (DOB `1969-11-05`). *(Note: DB predates later seed additions so `P001` has `gender: null`, `medicalHistorySummary: null`.)* | `RecallPreview.tsx` & `LandingPage.tsx` hardcode illustrative `P001` timeline/chip; `GuidedDemo.tsx` queries `q=P001` |
| **Medications** | `Medication` (`medications`) | `5` | Synthetic Demo | `seedService.js`: `Amoxicillin` (`Amoxil`), `Azithromycin` (`Zithromax`), `Metformin` (`Glucophage`), `Atorvastatin` (`Lipitor`), `Lisinopril` (`Zestril`). *(All 5 currently have `rxCui: null`, `ingredients: []`, `drugClasses: []` in MongoDB.)* | Patient Portal & Clinical forms fetch `/medications` dynamically |
| **Allergies** | `PatientAllergy` (`patientallergies`) | `1` | Synthetic Demo | `seedService.js`: `P001` → `amoxicillin` (`MODERATE`, `VERIFIED`, recorded by `PharmD Priya Nair`) | `RecallPreview.tsx` mentions `"suspected amoxicillin allergy"` statically |
| **Prescriptions** | `Prescription` (`prescriptions`) & `PrescriptionHistory` | `2` / `3` | Synthetic Demo | `seedService.js`: `P001` `Amoxicillin 500 mg TID` (`DISCONTINUED`, v2) and `P002` `Metformin 500 mg BID` (`ACTIVE`, v1) | Static `RecallPreview.tsx` mirrors `P001` |
| **Medication Incidents** | `MedicationIncident` (`medicationincidents`) | `5` | Synthetic Demo (`4` verified, `1` pending) | `seedService.js`: `P001` `Amoxicillin` rash (`VERIFIED`), `P002` `Metformin` GI upset (`VERIFIED`), `P003` & `P004` `Amoxicillin` rash (`VERIFIED`), `P002` `Lisinopril` dry cough (`PATIENT_REPORTED`, `PENDING_REVIEW`) | Static `RecallPreview.tsx` shows `P001` rash |
| **Interventions & Outcomes** | `Intervention` / `Outcome` | `4` / `3` | Synthetic Demo | `seedService.js`: `P001` switched to `Azithromycin` → `IMPROVED` + `RESOLVED`; `P002` `DOSE_ADJUSTED` → `IMPROVED`; `P003`/`P004` `DISCONTINUED` | Static `RecallPreview.tsx` shows `P001` switch + outcome |
| **Documents & Extractions** | `Document` / `DocumentExtraction` | `1` / `1` | Synthetic Demo | `seedService.js` + file `backend/uploads/f9e950c0-16cd-488f-828a-c74062c1725a.txt` (`Synthetic_Followup_Note_P002.txt`, `261 B`, `deterministic-clinical-extractor`, `PENDING_REVIEW`) | None |
| **Encounters / MedicationEvents** | `Encounter` / `MedicationEvent` | `4` / `6` | Synthetic Demo | `seedService.js` (`P001`–`P004`) | None |
| **Prior MedicationReviews** | `MedicationReview` (`medicationreviews`) | `5` → `6` (post-E2E) | Real App Executions (against synthetic patients) | `4` pre-Phase-2 + `1` executed at `2026-12-18T13:14:49Z` (`P004` + `Amoxicillin`) + `1` executed during this verification (`P001` + `Amoxicillin`) | None |
| **Patient Context Overviews** | `PatientContextOverview` | `0` → `1` (post-E2E) | Real App Execution | Created at `13:21:56Z` (`contextVersion: 1`), refreshed to `contextVersion: 2` for `P001` | None |
| **Outbox Sync (`MemorySync` / `MemoryBank`)** | `MemorySync` / `MemoryBank` | `4` / `4` | Auto-queued by `seedService.js` | All `4` `RETAIN_EXPERIENCE` jobs have `status: "FAILED"`, `attempts: 5`, `lastError: "fetch failed"` (no Hindsight server at `http://localhost:8888`) | None |
| **Medical Knowledge Cache** | `MedicalKnowledgeCache` | `3` → `4` (post-E2E) | Real External NIH/FDA Responses | `DAILYMED:amoxicillin`, `OPENFDA_LABEL:amoxicillin`, `OPENFDA_FAERS:amoxicillin` (cached `13:14:47Z`) + `RXNORM:amoxicillin` (cached `13:21:53Z`) | None |
| **Audit / Tokens / Schema** | `AuditLog` / `RefreshToken` / `ClinicianReview` / `PatientLinkToken` / `SchemaMeta` | `53` / `8` / `0` / `0` / `1` | Real runtime auth/view audits | Generated during logins, reviews, and migrations (`SchemaMeta` v`1.2.0`) | None |

---

## 2. External Medical Data — Live Implementation & Verification

Note on `.env` files: **no active `.env` files exist** on disk (`only .env.example`, `backend/.env.example`, `frontend/.env.example`). Because `NODE_ENV=development` and `!process.env.VITEST`, `env.externalKnowledgeEnabled` defaults to **`true`**.

### RxNorm (`backend/src/services/knowledge/rxnormAdapter.js`)
- **Actually called?** **Yes.** Live `GET https://rxnav.nlm.nih.gov/REST/rxcui.json?name=amoxicillin&search=1` returned HTTP `200` (`{"idGroup":{"rxnormId":["133008","723"]}}`), followed by `/rxcui/133008/related.json`, `/rxcui/133008/properties.json`, and `/rxclass/class/byRxcui.json?rxcui=133008`.
- **Actual behavior & quirk observed:**
  - During the earlier `13:14:49Z` review (`P004`), RxNorm returned unavailable (`lookupSource: "LOCAL_FALLBACK"`, transient timeout or network error), whereas in direct live verification (`13:21:53Z`) it succeeded and cached `RXNORM:amoxicillin`!
  - Because RxNav returned `["133008", "723"]` (`133008` = `PIN` `"amoxicillin trihydrate"`, `723` = `IN` `"amoxicillin"`), selecting `rxnormIds[0]` (`133008`) returned `ingredients: ["amoxicillin", "amoxicillin trihydrate"]` and `isAmbiguous: true`, **but `drugClasses: []` and `brandNames: []`** because RxClass classes (`EPC`/`ATC`) and brand concepts attach to ingredient RxCUI `723` (`IN`), not `133008` (`PIN`).
- **Stored / Cached?** Cached in `MedicalKnowledgeCache` (`RXNORM:amoxicillin`), **NOT** written back onto the `Medication` document (`Medication.rxCui` remains `null`).

### DailyMed (`backend/src/services/knowledge/dailymedAdapter.js`)
- **Resolved to real SPL record?** **Yes.** Live `GET https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json?drug_name=amoxicillin&pagesize=3` returned HTTP `200` with 3 real SPLs (`66404ced-5ef4-4a31-9276-8c6f86add61c` `"AMOXICILLIN CAPSULE [PROFICIENT RX LP]"`, `Dec 14, 2026`, `splVersion: 4`, plus two Amoxicillin-Clavulanate SPLs).
- **Actual label retrieved / sections parsed?** **Metadata & URL only.** `dailymedAdapter.js` calls `/spls.json` (summary list), **not** `/spls/{setid}.xml`. It retains real `splSetId`, `title`, `publishedDate`, `splVersion`, and canonical `https://dailymed.nlm.nih.gov/dailymed/drugInfo.cfm?setid=...` URLs. All full-text sections (`contraindications`, `adverse_reactions`, `drug_interactions`, etc.) come from OpenFDA Drug Labels.

### OpenFDA Drug Labels (`backend/src/services/knowledge/openFdaLabelAdapter.js`)
- **Real query returns results?** **Yes.** Live `GET https://api.fda.gov/drug/label.json?search=...&limit=2` returned HTTP `200` (`OPENFDA_LABEL:amoxicillin`, `effectiveDate: "20260723"`, `splSetId: "00b86913-50c8-443f-8467-f4f499d358af"` and `"00cf4429-e37c-4490-b22d-3cd796124296"`).
- **Extracted fields & nuance observed:** Extracts real FDA `indications`, `contraindications`, `boxedWarning`, `adverseReactions`, `drugInteractionsText`, and `specificPopulations` (`pregnancy`, `pediatricUse`, `geriatricUse`, `renalOrHepatic`), plus DailyMed URLs per `splSetId`. **Two real-world quirks observed:** (a) searching `"amoxicillin"` without single-ingredient filtering returned `AMOXICILLIN AND CLAVULANATE POTASSIUM` labels as the top 2 hits; (b) `warningsAndPrecautions` was `null` because those specific SPL JSONs nested warnings under `warnings_and_precautions`? Wait: OpenFDA SPLs for those two labels omitted top-level `warnings_and_precautions`/`warnings` or exposed `boxed_warning: undefined` — only `contraindications`, `indications`, `adverse_reactions`, `drug_interactions`, and `specificPopulations` populated!

### OpenFDA FAERS (`backend/src/services/knowledge/openFdaFaersAdapter.js`)
- **Real query returns reports / grouped?** **Yes.** Live `GET https://api.fda.gov/drug/event.json?...&count=patient.reaction.reactionmeddrapt.exact&limit=10` returned HTTP `200` (`metaLastUpdated: "2026-10-28"`) grouped by top 10 MedDRA Preferred Terms: `DIARRHOEA (7039)`, `DRUG INEFFECTIVE (6176)`, `DYSPNOEA (6077)`, `NAUSEA (5850)`, `RASH (5431)`, `ACUTE KIDNEY INJURY (5395)`, `OFF LABEL USE (5175)`, `FATIGUE (5134)`, `CHRONIC KIDNEY DISEASE (5013)`, `PYREXIA (4960)`.
- **Safety framing:** Counts are raw spontaneous report counts only — **never** converted into percentages, incidence, or risk probabilities — and the mandatory non-causation disclaimer (`"Spontaneous FAERS reports do not establish causality and cannot be used to estimate the incidence or probability of an adverse reaction."`) is stored in cache, returned in `intelligence.adverseEffectEvidence.faersSignals.limitation`, and rendered prominently in `IntelligencePanels.tsx:374-376`.

### SIDER (`backend/src/services/knowledge/siderAdapter.js`)
- **Present locally?** **No.** `SIDER_DATA_PATH` is `""` (empty), and repository search found **zero** TSV/CSV dataset files locally.
- **Usage during review:** Returns `status: "NOT_CONFIGURED"` with explicit metadata (`SIDER 4.1 (October 2015)`, `CC-BY-NC-SA 4.0`, `UNMAINTAINED_SINCE_2015`). When configured, reads TSV columns `[0]=drug_name`, `[1]=umls_concept_id`, `[2]=meddra_side_effect_term` locally. Currently contributes **0 findings** to reviews.

### Drug Interactions (`backend/src/services/knowledge/drugInteractionAdapter.js`)
- **Structured DDI provider connected?** **No.** `DDI_API_BASE_URL` is `""`. NIH RxNav's legacy Drug Interaction API (`/REST/interaction/interaction.json`) was confirmed retired (`404 Not Found`).
- **Actual behavior:** Zero hardcoded interaction rules exist. The adapter **only** scans retrieved OpenFDA `drug_interactions` label text for active concurrent `Prescription` generic names/ingredients (`labelSectionInteractions`, attributed as `OFFICIAL_DRUG_LABELING`) and honestly reports `providerStatus: "NOT_CONFIGURED"`. Note: if the patient has `0` active concurrent prescriptions (as in `P001`, whose `Amoxicillin` Rx is `DISCONTINUED`), `labelSectionInteractions` is `[]`.

---

## 3. MongoDB `MedicalKnowledgeCache` Inspection

- **Pre-E2E count (`13:19:56Z`):** **`3` documents** (created during an earlier browser/API run at `13:14:47Z–13:14:49Z`):
  - `DAILYMED:amoxicillin` (`AVAILABLE`, `sourceRecordId: "66404ced-5ef4-4a31-9276-8c6f86add61c"`, retrieved `13:14:47.605Z`, expires `2026-12-19T13:14:48.699Z`)
  - `OPENFDA_LABEL:amoxicillin` (`AVAILABLE`, `sourceRecordId: "00b86913-50c8-443f-8467-f4f499d358af"`, retrieved `13:14:47.606Z`, expires `2026-12-19T13:14:49.035Z`)
  - `OPENFDA_FAERS:amoxicillin` (`AVAILABLE`, `sourceRecordId: "faers:amoxicillin"`, retrieved `13:14:47.607Z`, expires `2026-12-19T13:14:48.791Z`)
- **Post-E2E count (`13:21:57Z`):** **`4` documents** (after adding `RXNORM:amoxicillin`, `AVAILABLE`, `sourceRecordId: "133008"`, retrieved `13:21:53.413Z`, expires `2026-12-19T13:21:56.313Z`).
- **Nature & Reuse Verified:** All 4 documents contain **genuine external US government NIH/FDA API payloads** (zero test fixtures). During the `P001` E2E `POST /api/v1/medication-reviews` run at `13:21:57Z`, **all 4 providers hit `MedicalKnowledgeCache` (`cacheStatus: "HIT"`, `stale: false`)**, returning full clinical intelligence in **`55 ms`** total latency!

---

## 4. End-to-End `P001` + `Amoxicillin` Workflow Verification (`2026-12-18T13:21:56Z–57Z`)

Executed cleanly through Express `createApp()` against `backend/.local-mongodb`:

1. **Doctor Login (`POST /api/v1/auth/login` as `doctor@medrecall.demo`):** `200 OK` (Synthetic demo user `b16cb3f9-...`).
2. **Open `P001` Timeline (`GET /patients/7fc8b258.../timeline`):** `200 OK` — returned `1` encounter, `1` discontinued `Amoxicillin` prescription, `1` verified rash incident, `1` verified `amoxicillin` allergy, `4` medication events (all Synthetic seed records).
3. **Retrieve Patient-Context Overview (`GET /patients/7fc8b258.../overview`):** `200 OK` — on-demand generated `contextVersion: 1`, **`status: "PARTIAL"`**, **`hindsightStatus: "UNAVAILABLE"`** (no Hindsight daemon on `localhost:8888`), age `40`, `1` verified allergy, `1` previous discontinued Rx, `1` verified rash + resolved `Azithromycin` switch, plus `3` `missingInformation` items (`gender`, `medicalHistorySummary`, `organFunction`).
4. **Refresh Overview (`POST /patients/7fc8b258.../overview/refresh`):** `200 OK` — incremented cleanly to **`contextVersion: 2`**.
5. **Run Medication Review (`POST /api/v1/medication-reviews` for `P001` + `Amoxicillin`, `55 ms`):** `201 Created` (`reviewId: d3cb5ecd-ee95-4de4-b4ff-dcb9b5e67c6a`):
   - **Normalization:** `lookupSource: "RXNORM"` (`cacheStatus: "HIT"`), `rxCui: "133008"`, `ingredients: ["amoxicillin", "amoxicillin trihydrate"]`, `isAmbiguous: true` (`["133008", "723"]`), `drugClasses: []`.
   - **Patient-Specific Evidence (Synthetic MongoDB):** Matched `1` verified `amoxicillin` allergy (`PHARMACIST_VERIFIED`) + `1` verified `Amoxicillin` rash incident (`SWITCHED_MEDICATION` → `Azithromycin`, outcome `RESOLVED`).
   - **Hindsight Status:** **`"UNAVAILABLE"`** (`verifiedMemoryMatches: 0`, `retrievalStatus: "UNAVAILABLE"`, `alertCategory: "MEMORY_UNAVAILABLE_WITH_STRUCTURED"`). No Hindsight memory or LLM-generated summary was returned (`LLM` not configured; deterministic summary used).
   - **External Medical Knowledge (Live Cached NIH/FDA):**
     - OpenFDA Labels: `AVAILABLE` (`cacheStatus: "HIT"`, 2 SPLs with real contraindications, adverse reactions, renal/pediatric/geriatric guidance).
     - DailyMed: `AVAILABLE` (`cacheStatus: "HIT"`, 3 SPL links).
     - OpenFDA FAERS: `AVAILABLE` (`cacheStatus: "HIT"`, 10 spontaneous MedDRA reaction counts + non-causation disclaimer).
     - Drug Interactions: `NOT_CONFIGURED` (`0` active concurrent prescriptions on `P001`).
     - SIDER: `NOT_CONFIGURED`.
   - **Source Provenance Citations:** `clinicalConsiderations` tagged each finding cleanly as `VERIFIED_PATIENT_HISTORY`, `OFFICIAL_DRUG_LABELING`, or `PUBLIC_ADVERSE_EVENT_REPORT` with exact IDs (`03d268b6...`, `6829b34e...`, `00b86913...`, `faers:amoxicillin`) and live URLs.

---

## 5. Frontend Data Flow Trace & Hardcoded Check

| UI Component | Data Trace (`Component → Client → Route → Service → Store`) | Live Data vs Static / Gaps Observed |
| :--- | :--- | :--- |
| **`PatientOverviewPanel`** (`components/IntelligencePanels.tsx`) | `PatientDetailPage.tsx` → `apiRequest("/patients/:id/overview")` & `.../overview/refresh` → `patientRoutes.js` → `patientOverviewService.js` → `assemblePatientContext()` (`MongoDB`) + `HindsightGateway` → `PatientContextOverview` | Displays **100% live API data**. Static code consists solely of card labels, status badge CSS tones, and error fallback copy. |
| **`IntelligenceDetailsSection`** (`components/IntelligencePanels.tsx`) inside **`AlertCard.tsx`** | `MedicationReviewPage.tsx` → `apiRequest("/medication-reviews", POST)` → `reviewRoutes.js` → `recallService.js` → `clinicalIntelligenceService.js` → MongoDB (`Source A`) + `HindsightGateway` + `knowledgeService.js` (`MedicalKnowledgeCache` / NIH & FDA APIs) | Displays **100% live returned `intelligence` JSON** (`rxCui`, `ingredients`, `clinicalConsiderations`, `ddi`, OpenFDA contraindications/warnings, FAERS counts + limitation banner, missing info, provider status badges). **Static UI dictionaries:** `SOURCE_STYLE` (8 provenance labels) and `PROVIDER_LABELS`. **Observed UI gaps:** `dailyMedEntries` (`contraindicationsAndWarnings.dailyMedEntries`) and `adverseEffectEvidence.siderEvaluation` are returned by the backend & typed in `types.ts` cleanly, but not explicitly rendered inside `IntelligenceDetailsSection` yet (OpenFDA `labels` + provider status pills render instead). |

---

## 6. Complete Data Provenance Table

| Data | Source | Storage | Live Verified? | Used by Intelligence Engine? |
| :--- | :--- | :--- | :---: | :---: |
| **Patients, Users, Prescriptions, Allergies, Incidents, Interventions, Outcomes, Docs** | `seedService.js` (Synthetic Demo) + live UI mutations | MongoDB `backend/.local-mongodb` (`24` collections, `f9e950c0...txt`) | **Yes** | **Yes** (Source A authoritative clinical core) |
| **Patient Context Overview** | `patientOverviewService.js` (`MongoDB` + Hindsight status) | MongoDB `patientcontextoverviews` | **Yes** (`P001` v1 & v2) | **Yes** (surfaced in `PatientDetailPage` Journey tab) |
| **RxNorm Concepts / RxCUI / Classes** | `https://rxnav.nlm.nih.gov/REST` | MongoDB `medicalknowledgecaches` (`RXNORM:*`) | **Yes** (`200 OK`; quirk: PIN `133008` lacks `drugClasses`) | **Yes** (`medicationIdentification`, ingredient splitting) |
| **DailyMed SPL Directory** | `https://dailymed.nlm.nih.gov/dailymed/services/v2/spls.json` | MongoDB `medicalknowledgecaches` (`DAILYMED:*`) | **Yes** (`200 OK`; metadata + URL only) | **Partial** (merged into `contraindicationsAndWarnings.dailyMedEntries`, UI doesn't render DailyMed-only rows yet) |
| **OpenFDA Drug Labels** | `https://api.fda.gov/drug/label.json` | MongoDB `medicalknowledgecaches` (`OPENFDA_LABEL:*`) | **Yes** (`200 OK`, real SPL label sections) | **Yes** (contraindications, interactions text match, label warnings) |
| **OpenFDA FAERS** | `https://api.fda.gov/drug/event.json` | MongoDB `medicalknowledgecaches` (`OPENFDA_FAERS:*`) | **Yes** (`200 OK`, real MedDRA counts + non-causation disclaimer) | **Yes** (`adverseEffectEvidence.faersSignals`) |
| **Drug-Drug Interactions (Structured DB)** | Legacy RxNav DDI (retired `404`); optional `DDI_API_BASE_URL` | None configured (`""`) | **No** (`NOT_CONFIGURED`; label-text scan active) | **Fallback only** (FDA `drug_interactions` label scan for active meds) |
| **SIDER 4.1 Research Dataset** | Optional local TSV (`SIDER_DATA_PATH`) | Not present locally (`""`) | **No** (`NOT_CONFIGURED`) | **No** (adapter ready if academic TSV supplied) |
| **Hindsight Contextual Memory** | HTTP API at `HINDSIGHT_BASE_URL` (`http://localhost:8888`) | MongoDB `MemorySync` outbox (`4 FAILED` jobs); Hindsight server offline | **No** (`UNAVAILABLE` — `ECONNREFUSED` / `"fetch failed"`) | **Attempted & Degraded Safely** (`UNAVAILABLE` state, failsafe to MongoDB) |
| **LLM Synthesis & Extraction** | Optional OpenAI-compatible `LLM_API_BASE_URL` | Not configured (`""`) | **No** | **Fallback only** (deterministic extractor + deterministic summary) |
| **Landing Page Preview Timeline** | Hardcoded static `EVENTS` array (`RecallPreview.tsx`) & `ROLES` (`LandingPage.tsx`) | Static React bundle | **Yes** | **No** (public marketing preview only) |

---

## 7. Final Conclusion

1. **Are we currently using dummy patient data?**  
   **Yes.** All `4` patients (`P001`–`P004`), `4` active demo users (+ `1` disabled legacy `SAFETY_REVIEWER`), `5` medications, `2` prescriptions, `5` incidents, and `1` `.txt` document in `.local-mongodb` are synthetic demo records seeded by `seedService.js`.
2. **Are we using real medical knowledge from external sources?**  
   **Yes — partially.** In non-test runtime, RxNorm/RxNav, DailyMed SPL metadata, OpenFDA Drug Labels, and OpenFDA FAERS are **genuinely queried over HTTPS** and cached in MongoDB `MedicalKnowledgeCache` with real government SPL IDs, reaction counts, and FDA label text.
3. **Have we downloaded any complete medical datasets?**  
   **No.** Zero bulk datasets (RxNorm RRF, FAERS quarterly archives, DailyMed bulk XML, or SIDER TSVs) have been downloaded locally.
4. **Which actual datasets are present locally?**  
   None beyond the `5` seeded drugs in `Medication`, the `13`-entry `BRAND_TO_INGREDIENT` fallback map in `medNormalizer.js`, and the `4` live API cache records in `MedicalKnowledgeCache`.
5. **Which sources are only API adapters?**  
   `rxnormAdapter.js`, `dailymedAdapter.js`, `openFdaLabelAdapter.js`, and `openFdaFaersAdapter.js` are live REST API adapters backed by MongoDB caching; `drugInteractionAdapter.js` and `siderAdapter.js` are adapters whose dedicated external datasets (`DDI_API_BASE_URL`, `SIDER_DATA_PATH`) are unconfigured (`NOT_CONFIGURED`).
6. **Which sources are mocked in tests?**  
   In Vitest suites (`backend/tests/*.js`), HTTP requests to Hindsight (`fakeHindsight`), Google OAuth (`makeStubOAuthClient`), LLM synthesis (`llmSynthesizer`), and NIH/FDA endpoints (`makeStubFetch`) are stubbed/mocked, while MongoDB runs real WiredTiger via `mongodb-memory-server`.
7. **Is the medication review using actual external evidence?**  
   **Yes, for OpenFDA Drug Labels, OpenFDA FAERS, DailyMed links, and RxNorm (`RXNORM:amoxicillin` once cached)** — combined live with synthetic `P001` allergies and verified incidents. Notice `Medication` docs themselves still show `rxCui: null`, and structured DDI + SIDER are unconfigured.
8. **Is Hindsight retrieving real memories?**  
   **Not currently.** `HINDSIGHT_BASE_URL` defaults to `http://localhost:8888`, where no Hindsight server is running, so all `4` seeded `MemorySync` jobs are `FAILED` (`fetch failed`) and Hindsight `Recall`/`Reflect` returns `UNAVAILABLE` cleanly without breaking structured MongoDB recall.
9. **What is preventing a complete end-to-end demonstration?**  
   1. **No running Hindsight instance** (`HINDSIGHT_BASE_URL` / `HINDSIGHT_API_KEY` unset; port `8888` closed), leaving `MemorySync` failed and `retrievalStatus: "UNAVAILABLE"`.
   2. **No licensed structured DDI database** (`DDI_API_BASE_URL` unset; NIH RxNav DDI retired `404`).
   3. **Live RxNorm/OpenFDA matching quirks:** searching `"amoxicillin"` hit `PIN` RxCUI `133008` (`amoxicillin trihydrate`, yielding `drugClasses: []`) instead of resolving parent `IN` RxCUI `723`, and OpenFDA returned combo `Amoxicillin-Clavulanate` labels ahead of single-ingredient Amoxicillin.
   4. **Google OAuth & LLM `.env` unconfigured** (`GOOGLE_CLIENT_ID`/`SECRET` and `LLM_API_*` unset).
   5. **`P001` stale dev DB seed:** `.local-mongodb` still contains pre-Phase-2 `P001` (`gender: null`, `medicalHistorySummary: null`) because `seedService.js` skips updating already-seeded hospitals, and `P001` has `0` active prescriptions so FDA label interaction matching cannot be demonstrated on `P001` without adding an active Rx (e.g., Warfarin).
10. **Five most important remaining implementation tasks (without inventing anything):**
    1. **Configure & connect a real Hindsight server (`backend/.env` + `HINDSIGHT_BASE_URL` / `HINDSIGHT_API_KEY`)** and re-run outbox sync (`POST /admin/memory-sync/:id/retry` + `POST /admin/memory-sync/run`) so `P001`–`P004` sync from `FAILED` → `SYNCED`.
    2. **Improve RxNorm & OpenFDA query precision:** resolve `PIN` → parent `IN` RxCUI (`723`) in `rxnormAdapter.js` so `drugClasses` (`Penicillin-class`) & `brandNames` populate cleanly, and prefer exact single-ingredient OpenFDA labels (plus check `warnings` / `warnings_and_precautions`).
    3. **Render `dailyMedEntries` and `siderEvaluation` inside `IntelligenceDetailsSection`** (`frontend/src/components/IntelligencePanels.tsx`) so all backend-returned SPL links and evaluation notes are visible in the UI.
    4. **Connect an enterprise/licensed DDI dataset/API** (`DDI_API_BASE_URL` + `DDI_API_KEY`) if hospital policy requires structured DDI coverage beyond FDA label text scanning, plus optionally download SIDER 4.1 (`SIDER_DATA_PATH`) if academic research licensing is approved.
    5. **Configure Google OAuth credentials in `backend/.env`** (per `docs/GOOGLE_OAUTH_SETUP.md`) and enrich demo `P001` (or seed an active concurrent prescription like `Warfarin` for demo) so clinicians can verify live OAuth login + FDA label drug-interaction alerting end to end.
