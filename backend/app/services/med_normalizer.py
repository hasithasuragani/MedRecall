"""Medication identity normalizer: maps brand or raw names to generic/active ingredient."""

from dataclasses import dataclass


@dataclass(frozen=True)
class NormalizedMedication:
    """Canonical medication representation."""

    query: str
    generic_name: str
    active_ingredient: str
    matched_catalog_id: str | None = None


def normalize_medication(raw_name: str) -> NormalizedMedication:
    """Normalize a medication name before PostgreSQL or Hindsight lookup."""
    cleaned = raw_name.strip().lower()
    return NormalizedMedication(
        query=raw_name,
        generic_name=cleaned,
        active_ingredient=cleaned,
        matched_catalog_id=None,
    )
