from __future__ import annotations

import logging
import os
from typing import Any

import httpx

logger = logging.getLogger("blackwire.radar")

RADAR_ANNOTATIONS_URL = "https://api.cloudflare.com/client/v4/radar/annotations/outages"


def normalize_radar_annotation(item: dict[str, Any]) -> dict[str, Any]:
    """Normalize a Cloudflare Radar outage annotation payload into a clean record."""
    outage = item.get("outage") or {}
    locations = item.get("locations") or []
    country_iso = str(locations[0]).upper() if locations else None
    data_source = str(item.get("dataSource") or "")
    scope = item.get("scope")

    return {
        "annotation_id": str(item.get("id") or ""),
        "country_iso": country_iso,
        "start_ts": item.get("startDate"),
        "end_ts": item.get("endDate"),
        "outage_cause": outage.get("outageCause"),
        "outage_type": outage.get("outageType"),
        "description": item.get("description") or "",
        "data_source": data_source,
        "scope": scope,
        "verified": str(item.get("eventType") or "").upper() == "OUTAGE"
        and bool(item.get("isInstantaneous") is not True),
        "raw_payload": item,
    }


class CloudflareRadarClient:
    """Async client for Cloudflare Radar Outage Annotations API (optional free token)."""

    def __init__(self, token: str | None = None, timeout: float = 15.0) -> None:
        self.token = (token if token is not None else os.getenv("CLOUDFLARE_RADAR_TOKEN", "")).strip()
        self.timeout = timeout

    @property
    def configured(self) -> bool:
        return bool(self.token)

    async def fetch_outage_annotations(
        self,
        date_start: str,
        date_end: str,
        location: str | None = None,
        limit: int = 50,
    ) -> dict[str, Any]:
        """Fetch outage annotations for an ISO-8601 UTC window."""
        if not self.configured:
            return {"status": "unconfigured", "annotations": []}

        params: dict[str, Any] = {
            "dateStart": date_start,
            "dateEnd": date_end,
            "limit": max(1, min(limit, 100)),
            "format": "json",
        }
        if location:
            params["location"] = location.upper()

        headers = {"Authorization": f"Bearer {self.token}"}
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            resp = await client.get(RADAR_ANNOTATIONS_URL, params=params, headers=headers)
            resp.raise_for_status()
            payload = resp.json()

        raw_items = (payload.get("result") or {}).get("annotations") or []
        annotations = [normalize_radar_annotation(i) for i in raw_items if i.get("id")]
        return {"status": "ok", "annotations": annotations}
