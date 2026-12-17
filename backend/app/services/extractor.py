"""Document extraction service: parses PDFs/text into unverified clinician review drafts."""

from typing import Any


async def extract_document_draft(document_id: str, file_bytes: bytes) -> dict[str, Any]:
    """Extract medication experience candidates with page/section provenance as an unverified draft."""
    _ = file_bytes
    return {
        "document_id": document_id,
        "status": "draft",
        "candidates": [],
    }
