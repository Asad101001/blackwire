from __future__ import annotations

import logging
import time
import uuid
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from app.clients.ioda import IODAClient, chunk_window
from app.detector import assess_signal_series, evaluate_corroboration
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

app = FastAPI(title="Blackwire ETL Worker", version="0.2.0")
ioda_client = IODAClient()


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


@app.get("/health")
async def health() -> dict[str, Any]:
    return {"status": "ok", "service": "blackwire-worker", "version": "0.2.0"}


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


# =========================================================
# 5 Read-Only Forensic Agent Tools
# =========================================================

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
