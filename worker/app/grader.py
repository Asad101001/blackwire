from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from app.clients.ioda import IODAClient

logger = logging.getLogger("blackwire.grader")


def classify_grade(
    primary_verdict: str,
    gtr_event_count: int,
) -> tuple[str, str, str]:
    """Return (confirmed_outage, cause_match, notes)."""
    if gtr_event_count > 0:
        if primary_verdict == "INCONCLUSIVE":
            return (
                "true",
                "unverifiable",
                f"IODA recorded {gtr_event_count} outage event(s); initial verdict remained INCONCLUSIVE.",
            )
        return (
            "true",
            "partial",
            f"Confirmed by {gtr_event_count} IODA outage event(s); cause attribution needs human/post-mortem review.",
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
    start_unix = int(start_dt.timestamp()) - 21600
    end_unix = int(end_dt.timestamp()) + 21600

    event_count = 0
    try:
        ioda = IODAClient()
        payload = await ioda.fetch_outage_events(entity_type, entity_id, start_unix, end_unix)
        event_count = len(payload.get("data") or [])
    except Exception as exc:
        logger.warning("grade_ioda_failed id=%s err=%s", incident.get("incident_id"), exc)

    confirmed, match, notes = classify_grade(primary_verdict, event_count)
    return {
        "incident_id": incident["incident_id"],
        "confirmed_outage": confirmed,
        "cause_match": match,
        "ground_truth_ref": f"ioda:events:{entity_type}/{entity_id}",
        "notes": notes,
    }
