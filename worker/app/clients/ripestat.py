from __future__ import annotations

from typing import Any

import httpx
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from app.config import settings


class RIPEstatClient:
    """Keyless RIPEstat Data API client passing sourceapp on every request."""

    def __init__(self, base_url: str | None = None, sourceapp: str | None = None) -> None:
        self.base_url = (base_url or settings.ripestat_base_url).rstrip("/")
        self.sourceapp = sourceapp or settings.ripestat_sourceapp

    @retry(
        stop=stop_after_attempt(3),
        wait=wait_exponential(multiplier=1, min=1, max=8),
        retry=retry_if_exception_type((httpx.TimeoutException, httpx.HTTPStatusError)),
        reraise=True,
    )
    async def _get(self, endpoint: str, resource: str) -> dict[str, Any]:
        params = {"resource": resource, "sourceapp": self.sourceapp}
        async with httpx.AsyncClient(timeout=settings.http_timeout_seconds) as client:
            resp = await client.get(f"{self.base_url}/{endpoint}/data.json", params=params)
            resp.raise_for_status()
            return resp.json()

    async def get_routing_status(self, asn: int | str) -> dict[str, Any]:
        return await self._get("routing-status", f"AS{str(asn).lstrip('ASas')}")

    async def get_asn_neighbours(self, asn: int | str) -> dict[str, Any]:
        return await self._get("asn-neighbours", f"AS{str(asn).lstrip('ASas')}")

    async def get_network_info(self, resource: str) -> dict[str, Any]:
        return await self._get("network-info", resource)


def extract_upstream_asns(neighbours_payload: dict[str, Any]) -> list[int]:
    """Extract unique left (upstream provider) ASNs from a RIPEstat asn-neighbours response."""
    neighbours = neighbours_payload.get("data", {}).get("neighbours", [])
    upstreams = {
        int(item["asn"])
        for item in neighbours
        if item.get("type") == "left" and "asn" in item
    }
    return sorted(upstreams)
