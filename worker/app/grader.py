from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any

from app.clients.ioda import IODAClient
from app.clients.radar import CloudflareRadarClient
from app.evaluation import compare_cause_verdict

logger = logging.getLogger("blackwire.grader")


def classify_grade(
    primary_verdict: str,
    gtr_event_count: int,
) -> tuple[str, str, str]:
    """Fallback grading using IODA outage events (NOT independent verification)."""
    if gtr_event_count > 0:
        if primary_verdict == "INCONCLUSIVE":
            return (
                "true",
                "unverifiable",
                f"IODA recorded {gtr_event_count} event(s); initial verdict remained INCONCLUSIVE (not independent).",
            )
        return (
            "true",
            "partial",
            f"Overlaps {gtr_event_count} IODA outage event(s); cause unverified (same-source fallback, not independent).",
        )
    return (
        "unknown",
        "unverifiable",
        "No overlapping IODA outage summary found during delayed check.",
    )


async def grade_incident(incident: dict[str, Any], primary_verdict: str) -> dict[str, Any]:
    entity_type = str(incident.get("entity_type") or "country")
    entity_id = str(incident.get("entity_id") or "")
    start_dt = datetime.fromisoformat(str(incident["start_ts"]).replace("Z", "+00:00"))
    end_dt = (
        datetime.fromisoformat(str(incident["end_ts"]).replace("Z", "+00:00"))
        if incident.get("end_ts")
        else datetime.now(timezone.utc)
    )

    # Prefer independent Cloudflare Radar annotations when token is configured.
    radar = CloudflareRadarClient()
    if radar.configured and entity_type == "country":
        window_start = (start_dt - timedelta(hours=6)).isoformat().replace("+00:00", "Z")
        window_end = (end_dt + timedelta(hours=6)).isoformat().replace("+00:00", "Z")
        res = await radar.fetch_outage_annotations(
            date_start=window_start,
            date_end=window_end,
            location=entity_id,
        )
        annotations = res.get("annotations") or []
        if annotations:
            top = annotations[0]
            cause_match = compare_cause_verdict(primary_verdict, top.get("outage_cause"))
            return {
                "incident_id": incident["incident_id"],
                "confirmed_outage": "true",
                "cause_match": cause_match,
                "ground_truth_ref": f"cloudflare_radar:{top.get('annotation_id')}",
                "notes": (
                    f"Matched Cloudflare Radar annotation (cause={top.get('outage_cause') or 'UNKNOWN'}, "
                    f"type={top.get('outage_type') or 'N/A'})."
                ),
            }
        return {
            "incident_id": incident["incident_id"],
            "confirmed_outage": "unknown",
            "cause_match": "unverifiable",
            "ground_truth_ref": f"cloudflare_radar:{entity_id}",
            "notes": "No overlapping Cloudflare Radar outage annotation found in +/-6h window.",
        }

    # Fallback: IODA outage events (explicitly marked non-independent in notes).
    start_unix = int(start_dt.timestamp()) - 21600
    end_unix = int(end_dt.timestamp()) + 21600
    payload = await IODAClient().fetch_outage_events(entity_type, entity_id, start_unix, end_unix)
    event_count = len(payload.get("data") or [])

    confirmed, match, notes = classify_grade(primary_verdict, event_count)
    return {
        "incident_id": incident["incident_id"],
        "confirmed_outage": confirmed,
        "cause_match": match,
        "ground_truth_ref": f"ioda:events:{entity_type}/{entity_id}",
        "notes": notes,
    }
