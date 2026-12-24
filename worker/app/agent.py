from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

from app.tools import (
    tool_check_cross_border_correlation,
    tool_check_seismic_hits,
    tool_get_asn_blast_radius,
    tool_get_country_cable_risk,
    tool_search_recent_news,
)

logger = logging.getLogger("blackwire.agent")

VALID_VERDICTS = {
    "SUBSEA_CABLE_FAULT",
    "UPSTREAM_TRANSIT_OUTAGE",
    "LOCAL_ISP_OR_POWER",
    "SUSPECTED_SHUTDOWN",
    "BGP_ROUTE_LEAK_OR_HIJACK",
    "INCONCLUSIVE",
}


def synthesize_deterministic_verdict(
    entity_type: str,
    country_iso: str,
    corroborated_signals: list[str],
    tool_trace: list[dict[str, Any]],
) -> dict[str, Any]:
    """Deterministic fault-tree fallback used when no LLM API key is configured or on LLM error."""
    by_tool = {t["tool"]: t["result"] for t in tool_trace}
    cable = by_tool.get("get_country_cable_risk", {})
    seismic = by_tool.get("check_seismic_hits", {})
    border = by_tool.get("check_cross_border_correlation", {})
    blast = by_tool.get("get_asn_blast_radius", {})
    news = by_tool.get("search_recent_news", {})

    supporting: list[str] = []
    contradicting: list[str] = []

    quake_hits = seismic.get("count", 0) or 0
    correlated_neighbors = [
        c for c in (border.get("correlated_events") or []) if c.get("event_count")
    ]
    spof = bool(cable.get("single_point_of_failure"))
    news_articles = news.get("articles") or []

    if corroborated_signals:
        supporting.append(f"Corroborated signals triggered: {', '.join(corroborated_signals)}")
    if quake_hits > 0:
        supporting.append(f"{quake_hits} M4.5+ seismic event(s) detected within 500 km window")
    elif seismic.get("status", "ok") != "ok":
        contradicting.append("Seismic check unavailable, so an earthquake cannot be ruled out")
    else:
        contradicting.append("No M4.5+ seismic event detected near coastal centroid during window")
    if correlated_neighbors:
        names = ", ".join(c["country_iso"] for c in correlated_neighbors)
        supporting.append(f"Neighboring countries dipped in same window: {names}")
    if spof:
        supporting.append(f"{country_iso} shows low subsea cable redundancy (SPOF)")
    if news_articles:
        supporting.append(f"{len(news_articles)} GDELT news mention(s) found (secondary clue)")

    coastal = bool(cable.get("single_point_of_failure")) or (cable.get("landing_point_count") or 0) > 0
    border_clear = bool(border.get("neighbors_checked")) and not border.get("correlated_events")

    if quake_hits > 0 and correlated_neighbors and coastal:
        verdict = "SUBSEA_CABLE_FAULT"
        confidence = 0.72
        alts = [{"verdict": "UPSTREAM_TRANSIT_OUTAGE", "likelihood": 0.18, "reason": "Shared regional transit possible"}]
    elif entity_type == "asn" and (blast.get("upstream_count") or 0) <= 2:
        verdict = "UPSTREAM_TRANSIT_OUTAGE"
        confidence = 0.61
        alts = [{"verdict": "LOCAL_ISP_OR_POWER", "likelihood": 0.25, "reason": "Isolated ASN failure possible"}]
    elif len(correlated_neighbors) >= 2 and spof:
        verdict = "SUBSEA_CABLE_FAULT"
        confidence = 0.64
        alts = [{"verdict": "UPSTREAM_TRANSIT_OUTAGE", "likelihood": 0.24, "reason": "Cross-border transit overlap"}]
    elif seismic.get("status") == "ok" and quake_hits == 0 and border_clear:
        verdict = "LOCAL_ISP_OR_POWER"
        confidence = 0.45
        alts = [{"verdict": "SUSPECTED_SHUTDOWN", "likelihood": 0.25, "reason": "Telemetry alone cannot separate this from a power failure"}]
    else:
        verdict = "INCONCLUSIVE"
        confidence = 0.35
        alts = [{"verdict": "LOCAL_ISP_OR_POWER", "likelihood": 0.30, "reason": "Insufficient multi-source separation"}]

    summary = (
        f"Automated fault-tree check for {country_iso} ({entity_type}) returned {verdict} "
        f"(confidence {confidence:.2f}) based on {len(tool_trace)} deterministic tool checks."
    )
    return {
        "primary_verdict": verdict,
        "confidence": confidence,
        "alternative_hypotheses": alts,
        "supporting_evidence": supporting,
        "contradicting_evidence": contradicting,
        "summary": summary,
        "tool_calls_used": len(tool_trace),
    }


async def _try_llm_synthesis(
    incident: dict[str, Any],
    tool_trace: list[dict[str, Any]],
) -> dict[str, Any] | None:
    api_key = os.getenv("LLM_API_KEY", "").strip()
    if not api_key or api_key == "your_llm_api_key":
        return None

    base_url = os.getenv("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    model = os.getenv("LLM_MODEL", "gpt-4o-mini").strip()

    system_prompt = (
        "You are Blackwire, a strict internet-outage forensic investigator. "
        "Return ONLY valid JSON with keys: primary_verdict, confidence, alternative_hypotheses, "
        "supporting_evidence, contradicting_evidence, summary. "
        f"primary_verdict must be one of: {sorted(VALID_VERDICTS)}. "
        "Prefer INCONCLUSIVE when evidence conflicts. Never fabricate citations."
    )
    user_payload = json.dumps({"incident": incident, "tool_trace": tool_trace})

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "model": model,
                    "temperature": 0.1,
                    "response_format": {"type": "json_object"},
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_payload},
                    ],
                },
            )
            resp.raise_for_status()
            raw = resp.json()["choices"][0]["message"]["content"]
            parsed = json.loads(raw)
            if parsed.get("primary_verdict") not in VALID_VERDICTS:
                return None
            conf = float(parsed.get("confidence", 0.3))
            parsed["confidence"] = max(0.0, min(1.0, conf))
            parsed["tool_calls_used"] = len(tool_trace)
            return parsed
    except Exception as exc:
        logger.warning("llm_synthesis_fallback err=%s", exc)
        return None


async def run_investigation(incident: dict[str, Any]) -> dict[str, Any]:
    """Execute up to 5 bounded forensic tools, then synthesize a validated case file."""
    entity_type = str(incident.get("entity_type") or "country")
    entity_id = str(incident.get("entity_id") or "")
    country_iso = str(incident.get("country_iso") or (entity_id if entity_type == "country" else "PK")).upper()
    start_ts_str = str(incident["start_ts"])
    start_dt = datetime.fromisoformat(start_ts_str.replace("Z", "+00:00"))
    end_dt = (
        datetime.fromisoformat(str(incident["end_ts"]).replace("Z", "+00:00"))
        if incident.get("end_ts")
        else datetime.now(timezone.utc)
    )

    seis_start = (start_dt - timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M:%S")
    seis_end = (end_dt + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%S")

    trace: list[dict[str, Any]] = []

    cable_res = await tool_get_country_cable_risk(country_iso)
    trace.append({"tool": "get_country_cable_risk", "result": cable_res})

    seismic_res = await tool_check_seismic_hits(country_iso, seis_start, seis_end)
    trace.append({"tool": "check_seismic_hits", "result": seismic_res})

    border_res = await tool_check_cross_border_correlation(
        country_iso, int(start_dt.timestamp()), int(end_dt.timestamp())
    )
    trace.append({"tool": "check_cross_border_correlation", "result": border_res})

    if entity_type == "asn" and entity_id.isdigit():
        blast_res = await tool_get_asn_blast_radius(int(entity_id))
        trace.append({"tool": "get_asn_blast_radius", "result": blast_res})

    news_res = await tool_search_recent_news(f"{country_iso} internet outage")
    trace.append({"tool": "search_recent_news", "result": news_res})

    verdict = await _try_llm_synthesis(incident, trace)
    mode = "llm"
    if verdict is None:
        verdict = synthesize_deterministic_verdict(
            entity_type=entity_type,
            country_iso=country_iso,
            corroborated_signals=list(incident.get("corroborated_signals") or []),
            tool_trace=trace,
        )
        mode = "deterministic_fallback"

    return {
        "mode": mode,
        "verdict": verdict,
        "trace_json": trace,
    }
