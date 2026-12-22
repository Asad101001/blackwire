from __future__ import annotations

import logging
import time
import uuid
from typing import Any

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from app.clients.ioda import IODAClient, chunk_window
from app.clients.ripestat import RIPEstatClient, extract_upstream_asns
from app.detector import assess_signal_series, evaluate_corroboration

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s %(message)s",
)
logger = logging.getLogger("blackwire.worker")

app = FastAPI(title="Blackwire ETL Worker", version="0.1.0")
ioda_client = IODAClient()
ripestat_client = RIPEstatClient()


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


@app.get("/health")
async def health() -> dict[str, Any]:
    return {"status": "ok", "service": "blackwire-worker"}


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
    neighbours = await ripestat_client.get_asn_neighbours(asn)
    routing = await ripestat_client.get_routing_status(asn)
    upstreams = extract_upstream_asns(neighbours)
    return {
        "asn": asn,
        "upstream_asns": upstreams,
        "routing_status": routing.get("data", {}),
    }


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
