from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.detector import assess_signal_series, evaluate_corroboration
from app.pipeline import same_time_baseline

# Publicly documented historical outage windows used for reproducible blind replay.
# Windows include warmup history prior to the documented event start.
HISTORICAL_CASES: dict[str, dict[str, Any]] = {
    "tonga_2022": {
        "id": "tonga_2022",
        "title": "Tonga Volcanic Eruption & Subsea Cable Cut",
        "entity_type": "country",
        "entity_id": "TO",
        "fetch_from": "2022-01-08T00:00:00Z",
        "fetch_until": "2022-01-20T00:00:00Z",
        "expected_cause": "SUBSEA_CABLE_FAULT",
        "ground_truth": [
            {
                "start_ts": "2022-01-15T05:40:00Z",
                "end_ts": "2022-01-19T23:59:00Z",
                "label": "Hunga Tonga-Hunga Ha'apai eruption severed domestic and international cables",
            }
        ],
    },
    "red_sea_2024_eg": {
        "id": "red_sea_2024_eg",
        "title": "Red Sea Cable Cuts Window (Egypt Corridor)",
        "entity_type": "country",
        "entity_id": "EG",
        "fetch_from": "2024-02-17T00:00:00Z",
        "fetch_until": "2024-02-28T00:00:00Z",
        "expected_cause": "SUBSEA_CABLE_FAULT",
        "ground_truth": [
            {
                "start_ts": "2024-02-24T00:00:00Z",
                "end_ts": "2024-02-26T23:59:00Z",
                "label": "Documented Red Sea subsea cable disruptions (AAE-1, Seacom, EIG)",
            }
        ],
    },
    "sudan_2024_feb": {
        "id": "sudan_2024_feb",
        "title": "Sudan Nationwide Connectivity Blackout",
        "entity_type": "country",
        "entity_id": "SD",
        "fetch_from": "2024-01-27T00:00:00Z",
        "fetch_until": "2024-02-12T00:00:00Z",
        "expected_cause": "SUSPECTED_SHUTDOWN",
        "ground_truth": [
            {
                "start_ts": "2024-02-02T00:00:00Z",
                "end_ts": "2024-02-11T23:59:00Z",
                "label": "Multi-carrier outage affecting major Sudanese operators",
            }
        ],
    },
    "pakistan_2022_aug": {
        "id": "pakistan_2022_aug",
        "title": "Pakistan Monsoon Flood Fiber Outage",
        "entity_type": "country",
        "entity_id": "PK",
        "fetch_from": "2022-08-12T00:00:00Z",
        "fetch_until": "2022-08-22T00:00:00Z",
        "expected_cause": "LOCAL_ISP_OR_POWER",
        "ground_truth": [
            {
                "start_ts": "2022-08-19T04:00:00Z",
                "end_ts": "2022-08-20T04:00:00Z",
                "label": "Reported fiber cuts during severe flooding across southern Pakistan",
            }
        ],
    },
}


def _iso_from_unix(ts: int) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def replay_series(
    entity_type: str,
    entity_id: str,
    by_source: dict[str, list[float | None]],
    timestamps: list[int],
    step_seconds: int = 300,
    warmup_points: int = 288,
    recent_window: int = 6,
    cooldown_seconds: int = 6 * 3600,
) -> list[dict[str, Any]]:
    """Run a strictly causal (no future peeking) sliding-window replay over IODA buckets.

    Returns detected outage windows merged across consecutive breached steps and
    separated by cooldown_seconds.
    """
    if not by_source or not timestamps:
        return []

    n = min(len(timestamps), *(len(vals) for vals in by_source.values()))
    if n <= max(warmup_points, recent_window + 12):
        return []

    windows: list[dict[str, Any]] = []
    active: dict[str, Any] | None = None
    last_breach_ts = -1

    for idx in range(warmup_points, n):
        assessments = []
        for source, vals in by_source.items():
            prefix = vals[: idx + 1]
            recent = prefix[-recent_window:]
            baseline = same_time_baseline(prefix, step_seconds, recent=recent_window)
            assessments.append(assess_signal_series(source, recent, baseline))

        decision = evaluate_corroboration(entity_type, assessments)
        cur_ts = timestamps[idx]

        if decision.should_open:
            last_breach_ts = cur_ts
            if active is None:
                active = {
                    "entity_type": entity_type,
                    "entity_id": entity_id,
                    "start_ts": _iso_from_unix(cur_ts),
                    "end_ts": _iso_from_unix(cur_ts),
                    "peak_severity": decision.severity_score,
                    "corroborated_signals": sorted(set(decision.corroborated_signals)),
                    "reason": decision.reason,
                    "_start_unix": cur_ts,
                    "_end_unix": cur_ts,
                }
            else:
                active["end_ts"] = _iso_from_unix(cur_ts)
                active["_end_unix"] = cur_ts
                if decision.severity_score > active["peak_severity"]:
                    active["peak_severity"] = decision.severity_score
                    active["reason"] = decision.reason
                active["corroborated_signals"] = sorted(
                    set(active["corroborated_signals"]) | set(decision.corroborated_signals)
                )
        elif active is not None and (cur_ts - last_breach_ts) > cooldown_seconds:
            active.pop("_start_unix", None)
            active.pop("_end_unix", None)
            windows.append(active)
            active = None

    if active is not None:
        active.pop("_start_unix", None)
        active.pop("_end_unix", None)
        windows.append(active)

    return windows
