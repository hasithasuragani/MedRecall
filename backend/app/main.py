"""FastAPI entrypoint and API v1 router registration."""

from fastapi import FastAPI

app = FastAPI(
    title="MedRecall API",
    version="0.1.0",
    description="Outcome-aware medication safety intelligence prototype",
)


@app.get("/api/v1/health")
async def health() -> dict[str, str]:
    """Liveness check endpoint."""
    return {"status": "ok"}
