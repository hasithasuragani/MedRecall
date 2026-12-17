"""Recall service: merges PostgreSQL structured history with verified Hindsight memories."""

from typing import Any

from app.integrations.hindsight_client import HindsightGateway
from app.services.med_normalizer import normalize_medication


async def check_recall(
    tenant_id: str,
    patient_id: str,
    medication_query: str,
    hindsight: HindsightGateway,
) -> dict[str, Any]:
    """Retrieve structured records and fail-safe Hindsight context for a medication check."""
    normalized = normalize_medication(medication_query)
    memory_res = await hindsight.recall_patient(
        tenant_id=tenant_id,
        patient_id=patient_id,
        query=medication_query,
        active_ingredient=normalized.active_ingredient,
    )
    # TODO: Query PostgreSQL for structured history and verify memory_res.items against source_record_id.
    return {
        "normalized_medication": {
            "generic_name": normalized.generic_name,
            "active_ingredient": normalized.active_ingredient,
        },
        "memory_status": memory_res.memory_status,
        "structured_records": [],
        "verified_memories": [],
    }
