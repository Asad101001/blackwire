from __future__ import annotations

from dataclasses import dataclass
from typing import Sequence

import numpy as np

EPSILON = 1e-6


@dataclass(frozen=True)
class SignalAssessment:
    source: str
    current_value: float | None
    baseline_median: float | None
    z_score_mod: float | None
    pct_drop: float | None
    breached: bool
    severe_single: bool
    gap: bool = False


@dataclass(frozen=True)
class IncidentDecision:
    should_open: bool
    severity_score: float
    corroborated_signals: list[str]
    reason: str


def modified_z_score(value: float, baseline: Sequence[float]) -> tuple[float, float, float]:
    """Compute (baseline_median, z_score_mod, pct_drop) using robust MAD."""
    arr = np.asarray(baseline, dtype=float)
    med = float(np.median(arr))
    mad = float(np.median(np.abs(arr - med)))
    scale = max(mad, abs(med) * 0.02, EPSILON)
    z_mod = 0.6745 * (value - med) / scale
    pct_drop = (med - value) / max(med, EPSILON)
    return med, float(z_mod), float(pct_drop)


def assess_signal_series(
    source: str,
    recent_values: Sequence[float | None],
    baseline_values: Sequence[float | None],
    z_threshold: float = -3.5,
    drop_threshold: float = 0.25,
    severe_drop_threshold: float = 0.60,
    consecutive_required: int = 3,
) -> SignalAssessment:
    """Evaluate one signal series while keeping missing values as None (never zero)."""
    clean_baseline = [float(v) for v in baseline_values if v is not None]
    tail = list(recent_values[-consecutive_required:]) if consecutive_required > 0 else []

    if len(clean_baseline) < 4 or len(tail) < consecutive_required or any(v is None for v in tail):
        return SignalAssessment(
            source=source,
            current_value=tail[-1] if tail else None,
            baseline_median=float(np.median(clean_baseline)) if clean_baseline else None,
            z_score_mod=None,
            pct_drop=None,
            breached=False,
            severe_single=False,
            gap=len(clean_baseline) >= 4 and bool(tail) and all(v is None for v in tail),
        )

    all_breached = True
    all_severe = True
    last_med = last_z = last_drop = 0.0

    for val in tail:
        assert val is not None
        med, z_mod, pct_drop = modified_z_score(float(val), clean_baseline)
        last_med, last_z, last_drop = med, z_mod, pct_drop
        if not (z_mod <= z_threshold and pct_drop >= drop_threshold):
            all_breached = False
        if pct_drop < severe_drop_threshold:
            all_severe = False

    return SignalAssessment(
        source=source,
        current_value=float(tail[-1]),
        baseline_median=last_med,
        z_score_mod=last_z,
        pct_drop=last_drop,
        breached=all_breached,
        severe_single=all_severe,
    )


def evaluate_corroboration(
    entity_type: str,
    assessments: Sequence[SignalAssessment],
) -> IncidentDecision:
    """Apply the zero-LLM corroboration gate across independent signal assessments."""
    breached = [a for a in assessments if a.breached]
    severe_country = [
        a
        for a in assessments
        if entity_type == "country" and a.severe_single and a.source in ("bgp", "ping-slash24")
    ]

    gaps = [a for a in assessments if a.gap]
    if breached and gaps:
        return IncidentDecision(
            should_open=True,
            severity_score=min(100.0, round(max(a.pct_drop or 0.0 for a in breached) * 70.0 + 10.0, 1)),
            corroborated_signals=[a.source for a in breached],
            reason=f"Drop plus telemetry gap on {', '.join(a.source for a in gaps)}",
        )

    if len(breached) >= 2:
        max_drop = max((a.pct_drop or 0.0) for a in breached)
        severity = min(100.0, round((max_drop * 70.0) + (len(breached) * 10.0), 1))
        return IncidentDecision(
            should_open=True,
            severity_score=severity,
            corroborated_signals=[a.source for a in breached],
            reason=f"{len(breached)} independent signals breached simultaneously",
        )

    if severe_country:
        top = max(severe_country, key=lambda a: a.pct_drop or 0.0)
        severity = min(100.0, round((top.pct_drop or 0.0) * 90.0, 1))
        return IncidentDecision(
            should_open=True,
            severity_score=severity,
            corroborated_signals=[top.source],
            reason=f"Severe country-level drop >= 60% on {top.source}",
        )

    return IncidentDecision(
        should_open=False,
        severity_score=0.0,
        corroborated_signals=[],
        reason="Corroboration gate not met",
    )
