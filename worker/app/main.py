from __future__ import annotations

import logging
import os
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field

from app.agent import run_investigation
from app.clients.ioda import IODAClient, chunk_window
from app.config import settings
from app.detector import assess_signal_series, evaluate_corroboration
from app.clustering import find_shared_upstream_clusters
from app.evaluation import compute_detection_metrics
from app.replay import HISTORICAL_CASES
from app.grader import grade_incident
from app.pipeline import run_poll_cycle, sync_usgs_quakes
from app.tools import (
    tool_check_cross_border_correlation,
    tool_check_seismic_hits,
    tool_get_asn_blast_radius,
    tool_get_country_cable_risk,
    tool_search_recent_news,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("blackwire.worker")

def require_key(request: Request, x_api_key: str = Header(default="")) -> None:
    key = os.getenv("BLACKWIRE_API_KEY", "")
    if key and request.url.path != "/health" and not secrets.compare_digest(x_api_key.encode(), key.encode()):
        raise HTTPException(status_code=401, detail="Invalid API key")


app = FastAPI(title="Blackwire ETL Worker", version="0.5.0", dependencies=[Depends(require_key)])
ioda_client = IODAClient()


def _supabase():
    if not settings.supabase_url or not settings.supabase_service_role_key:
        raise HTTPException(status_code=500, detail="Supabase credentials missing in worker .env")
    from supabase import create_client

    return create_client(settings.supabase_url, settings.supabase_service_role_key)


class IODAWindowRequest(BaseModel):
    entity_type: str = Field(pattern="^(country|asn)$")
    entity_code: str
    start_ts: int
    end_ts: int
    datasource: str | None = None


class SignalInput(BaseModel):
    source: str
    recent_values: list[float | None]
    baseline_values: list[float | None]


class DetectRequest(BaseModel):
    entity_type: str = Field(pattern="^(country|asn)$")
    entity_id: str
    signals: list[SignalInput]


class SeismicToolRequest(BaseModel):
    country_iso: str
    start_iso: str
    end_iso: str
    radius_km: int = 500
    min_magnitude: float = 4.5


class CrossBorderRequest(BaseModel):
    country_iso: str
    start_ts: int
    end_ts: int


class NewsToolRequest(BaseModel):
    query: str
    max_records: int = 5


class InvestigateRequest(BaseModel):
    incident_id: str


class SeedIncidentRequest(BaseModel):
    entity_type: str = "country"
    entity_id: str = "PK"
    country_iso: str = "PK"
    title: str = "Smoke-test incident (PK)"
    severity_score: float = 42.0
    corroborated_signals: list[str] = ["bgp", "merit-nt"]


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "blackwire-worker",
        "version": "0.4.0",
        "supabase_configured": bool(settings.supabase_url and settings.supabase_service_role_key),
    }


@app.post("/etl/ioda-window")
async def fetch_ioda_window(req: IODAWindowRequest) -> dict[str, Any]:
    run_id = str(uuid.uuid4())
    started = time.monotonic()
    try:
        chunks = chunk_window(req.start_ts, req.end_ts)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    results = []
    for chunk_start, chunk_end in chunks:
        payload = await ioda_client.fetch_signals(
            entity_type=req.entity_type,
            entity_code=req.entity_code,
            start_ts=chunk_start,
            end_ts=chunk_end,
            datasource=req.datasource,
        )
        results.append({"from": chunk_start, "until": chunk_end, "payload": payload})

    duration_ms = int((time.monotonic() - started) * 1000)
    logger.info(
        "ioda_window_ok run_id=%s entity=%s/%s chunks=%d duration_ms=%d",
        run_id,
        req.entity_type,
        req.entity_code,
        len(chunks),
        duration_ms,
    )
    return {"run_id": run_id, "chunks": len(chunks), "duration_ms": duration_ms, "data": results}


@app.get("/etl/ripestat-asn/{asn}")
async def fetch_ripestat_asn(asn: int) -> dict[str, Any]:
    return await tool_get_asn_blast_radius(asn)


@app.post("/detect/evaluate")
async def detect_evaluate(req: DetectRequest) -> dict[str, Any]:
    assessments = [
        assess_signal_series(
            source=s.source,
            recent_values=s.recent_values,
            baseline_values=s.baseline_values,
        )
        for s in req.signals
    ]
    decision = evaluate_corroboration(req.entity_type, assessments)
    return {
        "entity_type": req.entity_type,
        "entity_id": req.entity_id,
        "should_open": decision.should_open,
        "severity_score": decision.severity_score,
        "corroborated_signals": decision.corroborated_signals,
        "reason": decision.reason,
        "assessments": [a.__dict__ for a in assessments],
    }


@app.get("/tools/asn-blast-radius/{asn}")
async def get_asn_blast_radius(asn: int) -> dict[str, Any]:
    return await tool_get_asn_blast_radius(asn)


@app.get("/tools/country-cable-risk/{country_iso}")
async def get_country_cable_risk(country_iso: str) -> dict[str, Any]:
    return await tool_get_country_cable_risk(country_iso)


@app.post("/tools/seismic-hits")
async def check_seismic_hits(req: SeismicToolRequest) -> dict[str, Any]:
    return await tool_check_seismic_hits(
        country_iso=req.country_iso,
        start_iso=req.start_iso,
        end_iso=req.end_iso,
        radius_km=req.radius_km,
        min_magnitude=req.min_magnitude,
    )


@app.post("/tools/cross-border")
async def check_cross_border(req: CrossBorderRequest) -> dict[str, Any]:
    return await tool_check_cross_border_correlation(
        country_iso=req.country_iso,
        start_ts=req.start_ts,
        end_ts=req.end_ts,
    )


@app.post("/tools/news")
async def search_news(req: NewsToolRequest) -> dict[str, Any]:
    return await tool_search_recent_news(query=req.query, max_records=req.max_records)


@app.post("/demo/seed-incident")
async def seed_incident(req: SeedIncidentRequest) -> dict[str, Any]:
    sb = _supabase()
    now = datetime.now(timezone.utc)
    row = {
        "entity_type": req.entity_type,
        "entity_id": req.entity_id.upper(),
        "country_iso": req.country_iso.upper(),
        "title": req.title,
        "start_ts": (now - timedelta(hours=3)).isoformat(),
        "end_ts": (now - timedelta(hours=1)).isoformat(),
        "severity_score": req.severity_score,
        "corroborated_signals": req.corroborated_signals,
        "status": "open",
        "is_backtest": True,
    }
    res = sb.schema("gold").table("incidents").insert(row).execute()
    return {"inserted": res.data}


@app.post("/agent/investigate")
async def investigate(req: InvestigateRequest) -> dict[str, Any]:
    sb = _supabase()
    inc_res = (
        sb.schema("gold")
        .table("incidents")
        .select("*")
        .eq("incident_id", req.incident_id)
        .limit(1)
        .execute()
    )
    if not inc_res.data:
        raise HTTPException(status_code=404, detail="Incident not found")
    incident = inc_res.data[0]

    outcome = await run_investigation(incident)
    verdict = outcome["verdict"]
    case_row = {
        "incident_id": req.incident_id,
        "primary_verdict": verdict["primary_verdict"],
        "confidence": verdict["confidence"],
        "alternative_hypotheses": verdict.get("alternative_hypotheses", []),
        "supporting_evidence": verdict.get("supporting_evidence", []),
        "contradicting_evidence": verdict.get("contradicting_evidence", []),
        "summary": verdict["summary"],
        "tool_calls_used": verdict.get("tool_calls_used", len(outcome["trace_json"])),
        "trace_json": outcome["trace_json"],
    }
    sb.schema("gold").table("case_files").upsert(case_row, on_conflict="incident_id").execute()

    return {"mode": outcome["mode"], "case_file": case_row}


@app.post("/grade/run-48h")
async def run_48h_grading() -> dict[str, Any]:
    sb = _supabase()
    cutoff = (datetime.now(timezone.utc) - timedelta(hours=48)).isoformat()
    incidents = (
        sb.schema("gold")
        .table("incidents")
        .select("*")
        .lte("start_ts", cutoff)
        .eq("status", "resolved")
        .execute()
        .data
        or []
    )
    graded: list[dict[str, Any]] = []
    for inc in incidents:
        cf_res = (
            sb.schema("gold")
            .table("case_files")
            .select("primary_verdict")
            .eq("incident_id", inc["incident_id"])
            .limit(1)
            .execute()
        )
        verdict = cf_res.data[0]["primary_verdict"] if cf_res.data else "INCONCLUSIVE"
        try:
            score = await grade_incident(inc, verdict)
        except Exception as exc:
            logger.warning("grade_deferred id=%s err=%s", inc["incident_id"], exc)
            continue
        sb.schema("gold").table("scorecard").upsert(score, on_conflict="incident_id").execute()
        sb.schema("gold").table("incidents").update({"status": "graded"}).eq(
            "incident_id", inc["incident_id"]
        ).execute()
        graded.append(score)
    return {"graded_count": len(graded), "results": graded}
class PollCycleRequest(BaseModel):
    countries: list[str] | None = None
    lookback_hours: int = 168
    auto_investigate: bool = True


class ClusterRequest(BaseModel):
    asn_to_upstreams: dict[int, list[int]]
    min_cluster_size: int = 3


@app.post("/pipeline/run-cycle")
async def pipeline_run_cycle(req: PollCycleRequest) -> dict[str, Any]:
    return await run_poll_cycle(
        countries=req.countries,
        lookback_hours=req.lookback_hours,
        auto_investigate=req.auto_investigate,
    )


@app.post("/etl/sync-quakes")
async def etl_sync_quakes(days: int = 7, min_magnitude: float = 4.5) -> dict[str, Any]:
    return await sync_usgs_quakes(days=days, min_magnitude=min_magnitude)


@app.post("/detect/cluster-upstreams")
async def detect_cluster_upstreams(req: ClusterRequest) -> dict[str, Any]:
    clusters = find_shared_upstream_clusters(
        req.asn_to_upstreams,
        min_cluster_size=req.min_cluster_size,
    )
    return {"cluster_count": len(clusters), "clusters": clusters}


class ScoreWindowsRequest(BaseModel):
    detected_windows: list[dict[str, Any]]
    ground_truth_windows: list[dict[str, Any]]
    tolerance_minutes: float = 60.0


@app.get("/replay/cases")
async def list_replay_cases() -> dict[str, Any]:
    return {"case_count": len(HISTORICAL_CASES), "cases": list(HISTORICAL_CASES.values())}


@app.post("/etl/sync-radar")
async def etl_sync_radar(
    hours: int = 48,
    location: str | None = None,
) -> dict[str, Any]:
    radar = CloudflareRadarClient()
    if not radar.configured:
        return {
            "status": "skipped",
            "reason": "CLOUDFLARE_RADAR_TOKEN is not configured in .env",
            "rows_out": 0,
        }
    end_dt = datetime.now(timezone.utc)
    start_dt = end_dt - timedelta(hours=max(1, min(hours, 720)))
    res = await radar.fetch_outage_annotations(
        date_start=start_dt.isoformat().replace("+00:00", "Z"),
        date_end=end_dt.isoformat().replace("+00:00", "Z"),
        location=location,
    )
    annotations = res.get("annotations") or []
    sb = _supabase()
    rows = [
        {
            "annotation_id": a["annotation_id"],
            "country_iso": a["country_iso"],
            "start_ts": a["start_ts"],
            "end_ts": a["end_ts"],
            "outage_cause": a["outage_cause"],
            "outage_type": a["outage_type"],
            "verified": a["verified"],
            "raw_payload": a["raw_payload"],
        }
        for a in annotations
    ]
    if rows:
        sb.schema("raw").table("raw_radar_annotations").upsert(
            rows, on_conflict="annotation_id"
        ).execute()
    return {"status": "ok", "rows_out": len(rows), "annotations": annotations}


@app.post("/eval/score-windows")
async def eval_score_windows(req: ScoreWindowsRequest) -> dict[str, Any]:
    return compute_detection_metrics(
        detected_windows=req.detected_windows,
        ground_truth_windows=req.ground_truth_windows,
        tolerance_minutes=req.tolerance_minutes,
    )
