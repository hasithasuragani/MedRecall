# MedRecall

Outcome-aware medication safety intelligence prototype using **PostgreSQL** as the authoritative clinical store and **Hindsight** as the long-term contextual memory layer.

> **Disclaimer:** Clinical information-support prototype for synthetic/demo data only. Does not diagnose, prescribe, determine causality, or replace clinician judgement.

## Structure

- `docs/` — PRD, SRS, and architecture documents
- `infra/` — Docker Compose environment (`postgres`, `hindsight`, `api`, `web`)
- `backend/` — FastAPI API, SQLAlchemy models, recall/extraction services, Hindsight adapter, outbox worker
- `frontend/` — Next.js App Router UI
