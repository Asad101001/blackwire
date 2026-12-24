from __future__ import annotations

import logging
import os
import time
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx

from app.agent import run_investigation
from app.clients.ioda import IODAClient
from app.clustering import find_cooldown_match
from app.config import settings
from app.detector import assess_signal_series, evaluate_corroboration

logger = logging.getLogger("blackwire.pipeline")

USGS_FEED_URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"
DEFAULT_WATCHLIST = ["PK", "EG", "SD", "NG", "IR", "TO", "VN", "LB"]
DEFAULT_SIGNALS = ["bgp", "ping-slash24", "merit-nt"]


def _supabase():
    from supabase import create_client

    return create_client(settings.supabase_url, settings.supabase_service_role_key)


def log_pipeline_run(
    sb: Any,
    source: str,
    status: str,
    rows_in: int = 0,
    rows_out: int = 0,
    duration_ms: int = 0,
    error_msg: str | None = None,
) -> str:
    run_id = str(uuid.uuid4())
    try:
        sb.schema("raw").table("pipeline_runs").insert(
            {
                "run_id": run_id,
                "source": source,
                "status": status,
                "rows_in": rows_in,
                "rows_out": rows_out,
                "duration_ms": duration_ms,
                "error_msg": error_msg,
                "finished_at": datetime.now(timezone.utc).isoformat(),
            }
        ).execute()
    except Exception as exc:
        logger.warning("pipeline_runs_log_failed source=%s err=%s", source, exc)
    return run_id


def flatten_ioda_series(
    entity_type: str,
    entity_id: str,
    payload: dict[str, Any],
) -> tuple[list[dict[str, Any]], dict[str, list[float | None]]]:
    """Return (clean_rows, values_by_source) while keeping missing points as None."""
    rows: list[dict[str, Any]] = []
    by_source: dict[str, list[float | None]] = {}

    for group in payload.get("data") or []:
        series_list = group if isinstance(group, list) else [group]
        for series in series_list:
            if not isinstance(series, dict):
                continue
            source = str(series.get("datasource") or "unknown")
            from_ts = series.get("from")
            step = int(series.get("step") or 300)
            values = series.get("values") or []
            if from_ts is None:
                continue
            parsed_vals: list[float | None] = []
            for idx, val in enumerate(values):
                b_iso = datetime.fromtimestamp(int(from_ts) + idx * step, tz=timezone.utc).isoformat()
                v = None if val is None else float(val)
                parsed_vals.append(v)
                rows.append(
                    {
                        "entity_type": entity_type,
                        "entity_id": entity_id.upper(),
                        "source": source,
                        "bucket_ts": b_iso,
                        "metric_value": v,
                        "is_missing": v is None,
                    }
                )
            by_source[source] = parsed_vals
    return rows, by_source


def same_time_baseline(values: list, step: int, recent: int = 6) -> list:
    """Points within 1h of the same time of day on earlier days; all history if too few."""
    per_day, width, last = 86400 // step, 3600 // step, len(values) - 1
    history = values[:-recent]
    picked = [
        v for i, v in enumerate(history)
        if last - i > per_day // 2 and min((last - i) % per_day, -(last - i) % per_day) <= width
    ]
    return picked if sum(v is not None for v in picked) >= 4 else history


def notify(text: str) -> None:
    token, chat = os.getenv("TELEGRAM_BOT_TOKEN"), os.getenv("TELEGRAM_CHAT_ID")
    if not token or not chat:
        return
    try:
        httpx.post(f"https://api.telegram.org/bot{token}/sendMessage", json={"chat_id": chat, "text": text}, timeout=10)
    except Exception as exc:
        logger.warning("telegram_failed err=%s", type(exc).__name__)


def count_todays_investigations(sb: Any) -> int:
    start_of_day = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0).isoformat()
    res = (
        sb.schema("gold")
        .table("case_files")
        .select("case_id", count="exact")
        .gte("created_at", start_of_day)
        .execute()
    )
    return int(res.count or 0)


async def sync_usgs_quakes(days: int = 7, min_magnitude: float = 4.5) -> dict[str, Any]:
    """Pull recent M4.5+ earthquakes into raw.raw_usgs_events and clean.fct_quakes."""
    started = time.monotonic()
    sb = _supabase()
    now_dt = datetime.now(timezone.utc)
    start_iso = datetime.fromtimestamp(now_dt.timestamp() - days * 86400, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    end_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%S")

    raw_rows: list[dict[str, Any]] = []
    clean_rows: list[dict[str, Any]] = []

    try:
        async with httpx.AsyncClient(timeout=20.0) as http:
            resp = await http.get(
                USGS_FEED_URL,
                params={
                    "format": "geojson",
                    "starttime": start_iso,
                    "endtime": end_iso,
                    "minmagnitude": min_magnitude,
                },
            )
            resp.raise_for_status()
            payload = resp.json()

        for feat in payload.get("features") or []:
            eid = str(feat.get("id") or "")
            props = feat.get("properties") or {}
            geom = feat.get("geometry") or {}
            coords = geom.get("coordinates") or []
            if not eid or len(coords) < 2:
                continue
            lon, lat = float(coords[0]), float(coords[1])
            time_ms = props.get("time")
            if time_ms is None:
                continue
            ev_iso = datetime.fromtimestamp(float(time_ms) / 1000.0, tz=timezone.utc).isoformat()
            raw_rows.append({"event_id": eid, "payload": feat})
            clean_rows.append(
                {
                    "event_id": eid,
                    "magnitude": props.get("mag"),
                    "place": props.get("place"),
                    "event_ts": ev_iso,
                    "geom": {"type": "Point", "coordinates": [lon, lat]},
                }
            )

        for i in range(0, len(raw_rows), 100):
            sb.schema("raw").table("raw_usgs_events").upsert(raw_rows[i : i + 100]).execute()
        for i in range(0, len(clean_rows), 100):
            sb.schema("clean").table("fct_quakes").upsert(clean_rows[i : i + 100]).execute()

        duration_ms = int((time.monotonic() - started) * 1000)
        log_pipeline_run(sb, "usgs_quakes", "ok", rows_in=len(raw_rows), rows_out=len(clean_rows), duration_ms=duration_ms)
        return {"status": "ok", "quakes_synced": len(clean_rows), "duration_ms": duration_ms}
    except Exception as exc:
        duration_ms = int((time.monotonic() - started) * 1000)
        log_pipeline_run(sb, "usgs_quakes", "failed", duration_ms=duration_ms, error_msg=str(exc))
        raise


async def run_poll_cycle(
    countries: list[str] | None = None,
    lookback_hours: int = 168,
    auto_investigate: bool = True,
) -> dict[str, Any]:
    """Execute one full Bronze -> Silver -> Detect -> Cooldown -> Gold -> Agent cycle."""
    started = time.monotonic()
    watchlist = [c.upper() for c in (countries or DEFAULT_WATCHLIST)]
    sb = _supabase()
    ioda = IODAClient()

    now_ts = int(time.time())
    # Lag end cursor by 15 min so unpublished buckets aren't mistaken for drops
    end_ts = now_ts - 900
    start_ts = end_ts - (lookback_hours * 3600)

    total_rows_in = 0
    total_rows_out = 0
    opened: list[dict[str, Any]] = []
    merged: list[str] = []
    errors: list[str] = []

    existing = (
        sb.schema("gold")
        .table("incidents")
        .select("incident_id,entity_type,entity_id,start_ts,end_ts,severity_score,status")
        .order("start_ts", desc=True)
        .limit(500)
        .execute()
        .data
        or []
    )
    investigations_used = count_todays_investigations(sb)

    for iso in watchlist:
        assessments = []
        entity_clean_rows: list[dict[str, Any]] = []
        try:
            for ds in DEFAULT_SIGNALS:
                payload = await ioda.fetch_signals("country", iso, start_ts, end_ts, datasource=ds)
                total_rows_in += 1
                sb.schema("raw").table("raw_ioda_events").upsert(
                    {
                        "entity_type": "country",
                        "entity_id": iso,
                        "source": ds,
                        "window_from": start_ts,
                        "window_until": end_ts,
                        "payload": payload,
                    },
                    on_conflict="entity_type,entity_id,source,window_from,window_until",
                ).execute()
                rows, by_src = flatten_ioda_series("country", iso, payload)
                entity_clean_rows.extend(rows)
                vals = by_src.get(ds) or (next(iter(by_src.values()), []))
                if len(vals) >= 12:
                    recent = vals[-6:]
                    series = payload.get("data") or []
                    while series and isinstance(series[0], list):
                        series = series[0]
                    step = int(series[0].get("step") or 300) if series else 300
                    baseline = same_time_baseline(vals, step)
                    assessments.append(assess_signal_series(ds, recent, baseline))

            deduped = {
                (r["entity_type"], r["entity_id"], r["source"], r["bucket_ts"]): r
                for r in entity_clean_rows
            }
            clean_list = list(deduped.values())
            for i in range(0, len(clean_list), 200):
                sb.schema("clean").table("fct_signals_5m").upsert(clean_list[i : i + 200]).execute()
            total_rows_out += len(clean_list)

            decision = evaluate_corroboration("country", assessments)
            if not decision.should_open:
                healthy = [a for a in assessments if a.z_score_mod is not None and not a.breached]
                if len(healthy) >= 2 and len(healthy) == len(assessments):
                    sb.schema("gold").table("incidents").update(
                        {"status": "resolved", "end_ts": datetime.fromtimestamp(end_ts, tz=timezone.utc).isoformat()}
                    ).eq("entity_id", iso).eq("status", "open").eq("is_backtest", False).execute()
                continue

            now_iso = datetime.fromtimestamp(end_ts, tz=timezone.utc).isoformat()
            match = find_cooldown_match(existing, "country", iso, now_iso, cooldown_hours=6)
            if match:
                new_sev = max(float(match.get("severity_score") or 0), decision.severity_score)
                sb.schema("gold").table("incidents").update(
                    {"end_ts": now_iso, "severity_score": new_sev, "updated_at": datetime.now(timezone.utc).isoformat()}
                ).eq("incident_id", match["incident_id"]).execute()
                merged.append(match["incident_id"])
                continue

            inc_row = {
                "entity_type": "country",
                "entity_id": iso,
                "country_iso": iso,
                "title": f"Corroborated disruption detected ({iso})",
                "start_ts": now_iso,
                "severity_score": decision.severity_score,
                "corroborated_signals": decision.corroborated_signals,
                "status": "open",
                "is_backtest": False,
            }
            inserted = sb.schema("gold").table("incidents").insert(inc_row).execute().data[0]
            existing.append(inserted)
            opened.append(inserted)
            notify(f"Blackwire: {iso} disruption, severity {decision.severity_score}. {decision.reason}")

            if auto_investigate and investigations_used < settings.agent_daily_cap:
                outcome = await run_investigation(inserted)
                verdict = outcome["verdict"]
                sb.schema("gold").table("case_files").upsert(
                    {
                        "incident_id": inserted["incident_id"],
                        "primary_verdict": verdict["primary_verdict"],
                        "confidence": verdict["confidence"],
                        "alternative_hypotheses": verdict.get("alternative_hypotheses", []),
                        "supporting_evidence": verdict.get("supporting_evidence", []),
                        "contradicting_evidence": verdict.get("contradicting_evidence", []),
                        "summary": verdict["summary"],
                        "tool_calls_used": verdict.get("tool_calls_used", len(outcome["trace_json"])),
                        "trace_json": outcome["trace_json"],
                    },
                    on_conflict="incident_id",
                ).execute()
                investigations_used += 1
        except Exception as exc:
            logger.warning("poll_cycle_country_failed iso=%s err=%s", iso, exc)
            errors.append(f"{iso}: {type(exc).__name__}: {exc}")

    duration_ms = int((time.monotonic() - started) * 1000)
    status = "ok" if not errors else ("failed" if len(errors) == len(watchlist) else "ok")
    run_id = log_pipeline_run(
        sb,
        source="ioda_poll_cycle",
        status=status,
        rows_in=total_rows_in,
        rows_out=total_rows_out,
        duration_ms=duration_ms,
        error_msg="; ".join(errors)[:500] if errors else None,
    )
    return {
        "run_id": run_id,
        "watchlist": watchlist,
        "raw_payloads": total_rows_in,
        "clean_buckets": total_rows_out,
        "opened_count": len(opened),
        "merged_cooldown_count": len(merged),
        "investigations_used_today": investigations_used,
        "errors": errors,
        "duration_ms": duration_ms,
    }
