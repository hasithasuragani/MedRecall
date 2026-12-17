"""Institutional pattern service: de-identified tenant-scoped safety signal aggregation."""

from typing import Any


async def get_institutional_patterns(
    tenant_id: str,
    medication_id: str | None = None,
    window_days: int = 180,
) -> dict[str, Any]:
    """Return de-identified aggregate signals with sample size, window, and non-causal disclaimer."""
    return {
        "tenant_id": tenant_id,
        "medication_id": medication_id,
        "window_days": window_days,
        "sample_size": 0,
        "signals": [],
        "notice": "Aggregate signal for clinician/safety review only; does not establish causality.",
    }
