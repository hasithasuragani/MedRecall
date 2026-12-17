"""Outbox worker syncing verified PostgreSQL experiences to Hindsight."""


async def process_pending_outbox(batch_size: int = 25) -> int:
    """Process pending memory_sync_outbox rows and return count of synced items."""
    _ = batch_size
    return 0
