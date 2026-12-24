from __future__ import annotations

from datetime import datetime, timezone
from statistics import median
from typing import Any

# Conservative mapping from Cloudflare Radar documented outageCause values
# to Blackwire's verdict taxonomy. Unmapped / UNKNOWN causes return None
# so they are graded as "unverifiable" rather than inflating accuracy.
RADAR_CAUSE_TO_VERDICT: dict[str, str | None] = {
    "CABLE_CUT": "SUBSEA_CABLE_FAULT",
    "POWER_OUTAGE": "LOCAL_ISP_OR_POWER",
    "GOVERNMENT_DIRECTED": "SUSPECTED_SHUTDOWN",
    "TECHNICAL_PROBLEM": None,
    "WEATHER": None,
    "MILITARY_ACTION": None,
    "CONFLICT": None,
    "CYBER_ATTACK": None,
    "UNKNOWN": None,
}


def _parse_ts(val: str | datetime) -> datetime:
    if isinstance(val, datetime):
        return val if val.tzinfo else val.replace(tzinfo=timezone.utc)
    return datetime.fromisoformat(str(val).replace("Z", "+00:00"))


def compare_cause_verdict(predicted_verdict: str, radar_cause: str | None) -> str:
    """Return 'match', 'mismatch', or 'unverifiable' against a Radar outage cause."""
    if not radar_cause:
        return "unverifiable"
    expected = RADAR_CAUSE_TO_VERDICT.get(str(radar_cause).upper())
    if expected is None:
        return "unverifiable"
    if predicted_verdict == "INCONCLUSIVE":
        return "unverifiable"
    return "match" if predicted_verdict == expected else "mismatch"


def _windows_match(
    det_start: datetime,
    det_end: datetime,
    gt_start: datetime,
    gt_end: datetime,
    tolerance_minutes: float,
) -> bool:
    tol_sec = tolerance_minutes * 60.0
    overlaps = det_start <= gt_end and det_end >= gt_start
    near_start = abs((det_start - gt_start).total_seconds()) <= tol_sec
    return overlaps or near_start


def compute_detection_metrics(
    detected_windows: list[dict[str, Any]],
    ground_truth_windows: list[dict[str, Any]],
    tolerance_minutes: float = 60.0,
) -> dict[str, Any]:
    """Compute precision, recall, F1, and detection delay (minutes) for outage windows.

    Each window dict must contain 'start_ts' and optionally 'end_ts' (ISO-8601 UTC).
    One-to-one greedy matching prioritizes the closest ground-truth start time.
    """
    det_parsed = [
        (_parse_ts(w["start_ts"]), _parse_ts(w.get("end_ts") or w["start_ts"]))
        for w in detected_windows
    ]
    gt_parsed = [
        (_parse_ts(w["start_ts"]), _parse_ts(w.get("end_ts") or w["start_ts"]))
        for w in ground_truth_windows
    ]

    matched_gt: set[int] = set()
    delays: list[float] = []
    tp = 0

    for d_start, d_end in det_parsed:
        candidates: list[tuple[float, int]] = []
        for gi, (g_start, g_end) in enumerate(gt_parsed):
            if gi in matched_gt:
                continue
            if _windows_match(d_start, d_end, g_start, g_end, tolerance_minutes):
                diff_min = (d_start - g_start).total_seconds() / 60.0
                candidates.append((abs(diff_min), gi))
        if candidates:
            candidates.sort(key=lambda x: x[0])
            best_gi = candidates[0][1]
            matched_gt.add(best_gi)
            tp += 1
            delays.append(round((d_start - gt_parsed[best_gi][0]).total_seconds() / 60.0, 2))

    fp = len(det_parsed) - tp
    fn = len(gt_parsed) - tp

    precision = round(tp / (tp + fp), 4) if (tp + fp) > 0 else (1.0 if not gt_parsed else 0.0)
    recall = round(tp / (tp + fn), 4) if (tp + fn) > 0 else (1.0 if not det_parsed else 0.0)
    f1 = (
        round((2.0 * precision * recall) / (precision + recall), 4)
        if (precision + recall) > 0
        else 0.0
    )

    return {
        "true_positives": tp,
        "false_positives": fp,
        "false_negatives": fn,
        "precision": precision,
        "recall": recall,
        "f1": f1,
        "delays_minutes": delays,
        "median_delay_minutes": round(float(median(delays)), 2) if delays else None,
        "tolerance_minutes": tolerance_minutes,
    }
