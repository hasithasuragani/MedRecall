"""HindsightGateway adapter with strict tenant/patient bank isolation and fail-safe handling."""

from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class RecallResult:
    """Normalized memory recall response."""

    memory_status: str  # "ok" | "unavailable"
    items: list[dict[str, Any]]
    error: str | None = None


def patient_bank_id(tenant_id: str, patient_id: str) -> str:
    """Return isolated patient-scoped Hindsight bank identifier."""
    return f"medrecall_t_{tenant_id}_p_{patient_id}"


def institutional_bank_id(tenant_id: str) -> str:
    """Return de-identified tenant-scoped Hindsight bank identifier."""
    return f"medrecall_t_{tenant_id}_institutional"


class HindsightGateway:
    """Adapter wrapping deployed Hindsight client/API calls."""

    def __init__(self, base_url: str, timeout_seconds: float = 1.5) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = timeout_seconds

    async def retain_patient_experience(
        self,
        tenant_id: str,
        patient_id: str,
        content: str,
        metadata: dict[str, Any],
    ) -> None:
        """Persist a verified patient medication experience into the patient bank."""
        _ = patient_bank_id(tenant_id, patient_id)
        raise NotImplementedError("Bind to deployed Hindsight SDK/HTTP retain endpoint")

    async def retain_institutional_signal(
        self,
        tenant_id: str,
        deidentified_content: str,
        metadata: dict[str, Any],
    ) -> None:
        """Persist a de-identified signal into the tenant institutional bank."""
        _ = institutional_bank_id(tenant_id)
        raise NotImplementedError("Bind to deployed Hindsight SDK/HTTP retain endpoint")

    async def recall_patient(
        self,
        tenant_id: str,
        patient_id: str,
        query: str,
        active_ingredient: str,
    ) -> RecallResult:
        """Query patient memory bank; fail safely by returning memory_status='unavailable'."""
        _ = patient_bank_id(tenant_id, patient_id)
        return RecallResult(
            memory_status="unavailable",
            items=[],
            error="Hindsight adapter not yet bound to deployed instance",
        )
