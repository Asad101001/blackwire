from __future__ import annotations

import asyncio
import time
from typing import Any

import httpx
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from app.config import settings

MAX_WINDOW_SECONDS = 31 * 24 * 3600


def chunk_window(start_ts: int, end_ts: int, max_span: int = MAX_WINDOW_SECONDS) -> list[tuple[int, int]]:
    """Split an arbitrary UTC Unix-second range into IODA-compliant <= 31-day chunks."""
    if start_ts >= end_ts:
        raise ValueError("start_ts must be strictly less than end_ts")
    chunks: list[tuple[int, int]] = []
    cursor = start_ts
    while cursor < end_ts:
        chunk_end = min(cursor + max_span, end_ts)
        chunks.append((cursor, chunk_end))
        cursor = chunk_end
    return chunks


class IODAClient:
    """Keyless IODA client with strict single-flight >= 2s pacing."""

    def __init__(self, base_url: str | None = None, min_spacing: float | None = None) -> None:
        self.base_url = (base_url or settings.ioda_base_url).rstrip("/")
        self.min_spacing = settings.ioda_min_spacing_seconds if min_spacing is None else min_spacing
        self._lock = asyncio.Lock()
        self._last_request_at: float = 0.0

    async def _pace(self) -> None:
        elapsed = time.monotonic() - self._last_request_at
        wait_for = self.min_spacing - elapsed
        if wait_for > 0:
            await asyncio.sleep(wait_for)

    @retry(
        stop=stop_after_attempt(4),
        wait=wait_exponential(multiplier=2, min=2, max=16),
        retry=retry_if_exception_type((httpx.ConnectError, httpx.TimeoutException, httpx.HTTPStatusError)),
        reraise=True,
    )
    async def _get(self, path: str, params: dict[str, Any]) -> dict[str, Any]:
        async with self._lock:
            await self._pace()
            async with httpx.AsyncClient(timeout=settings.http_timeout_seconds) as client:
                resp = await client.get(f"{self.base_url}{path}", params=params)
                self._last_request_at = time.monotonic()
                if resp.status_code >= 500 or resp.status_code == 429:
                    resp.raise_for_status()
                resp.raise_for_status()
                return resp.json()

    async def fetch_signals(
        self,
        entity_type: str,
        entity_code: str,
        start_ts: int,
        end_ts: int,
        datasource: str | None = None,
    ) -> dict[str, Any]:
        """Fetch raw IODA signal series for a country or ASN."""
        params: dict[str, Any] = {"from": start_ts, "until": end_ts}
        if datasource:
            params["datasource"] = datasource
        path = f"/v2/signals/raw/{entity_type}/{entity_code}"
        return await self._get(path, params)

    async def fetch_outage_events(
        self,
        entity_type: str,
        entity_code: str,
        start_ts: int,
        end_ts: int,
    ) -> dict[str, Any]:
        """Fetch IODA outage event summaries within a <= 31-day window."""
        path = f"/v2/outages/events"
        params = {
            "entityType": entity_type,
            "entityCode": entity_code,
            "from": start_ts,
            "until": end_ts,
        }
        return await self._get(path, params)


def normalize_signal_values(values: list[float | None]) -> list[float | None]:
    """Preserve missing observations as None so unpublished buckets are never treated as zero."""
    normalized: list[float | None] = []
    for val in values:
        if val is None:
            normalized.append(None)
        else:
            normalized.append(float(val))
    return normalized
