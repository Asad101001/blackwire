from app.evaluation import compare_cause_verdict, compute_detection_metrics
from app.replay import replay_series


def test_precision_recall_and_delay_exact():
    detected = [
        {"start_ts": "2024-02-24T00:30:00Z", "end_ts": "2024-02-24T04:00:00Z"},
        {"start_ts": "2024-02-27T10:00:00Z", "end_ts": "2024-02-27T11:00:00Z"},
    ]
    truth = [
        {"start_ts": "2024-02-24T00:00:00Z", "end_ts": "2024-02-24T03:00:00Z"},
        {"start_ts": "2024-02-25T12:00:00Z", "end_ts": "2024-02-25T15:00:00Z"},
    ]
    m = compute_detection_metrics(detected, truth, tolerance_minutes=60)
    assert m["true_positives"] == 1
    assert m["false_positives"] == 1
    assert m["false_negatives"] == 1
    assert m["precision"] == 0.5
    assert m["recall"] == 0.5
    assert m["f1"] == 0.5
    assert m["median_delay_minutes"] == 30.0


def test_metrics_empty_inputs():
    m = compute_detection_metrics([], [], tolerance_minutes=60)
    assert m["true_positives"] == 0
    assert m["precision"] == 1.0
    assert m["recall"] == 1.0
    assert m["median_delay_minutes"] is None


def test_cause_verdict_mapping():
    assert compare_cause_verdict("SUBSEA_CABLE_FAULT", "CABLE_CUT") == "match"
    assert compare_cause_verdict("LOCAL_ISP_OR_POWER", "CABLE_CUT") == "mismatch"
    assert compare_cause_verdict("INCONCLUSIVE", "CABLE_CUT") == "unverifiable"
    assert compare_cause_verdict("SUBSEA_CABLE_FAULT", "UNKNOWN") == "unverifiable"
    assert compare_cause_verdict("SUBSEA_CABLE_FAULT", None) == "unverifiable"


def test_replay_detects_injected_multi_signal_drop_blind():
    step = 300
    total = 600
    timestamps = [1700000000 + i * step for i in range(total)]
    bgp = [100.0] * total
    ping = [50.0] * total
    # Inject a 2-hour outage starting at bucket 350
    for i in range(350, 374):
        bgp[i] = 20.0
        ping[i] = 10.0

    windows = replay_series(
        "country",
        "TO",
        {"bgp": bgp, "ping-slash24": ping},
        timestamps,
        step_seconds=step,
        warmup_points=288,
    )
    assert len(windows) == 1
    assert windows[0]["entity_id"] == "TO"
    assert "bgp" in windows[0]["corroborated_signals"]
    assert "ping-slash24" in windows[0]["corroborated_signals"]


def test_replay_detects_drop_plus_telemetry_gap():
    step = 300
    total = 500
    timestamps = [1700000000 + i * step for i in range(total)]
    bgp: list[float | None] = [100.0] * total
    ping: list[float | None] = [50.0] * total
    for i in range(350, 365):
        bgp[i] = None
        ping[i] = 15.0

    windows = replay_series(
        "country",
        "SD",
        {"bgp": bgp, "ping-slash24": ping},
        timestamps,
        step_seconds=step,
        warmup_points=288,
    )
    assert len(windows) == 1
    assert "telemetry gap" in windows[0]["reason"].lower()


def test_replay_ignores_normal_diurnal_cycle():
    import math

    step = 300
    per_day = 288
    # Smooth 24h diurnal wave (realistic day/night traffic swing) for 4 days
    day_bgp = [80.0 + 20.0 * math.sin(2.0 * math.pi * (i % per_day) / per_day) for i in range(per_day * 4)]
    day_ping = [40.0 + 10.0 * math.sin(2.0 * math.pi * (i % per_day) / per_day) for i in range(per_day * 4)]
    timestamps = [1700000000 + i * step for i in range(len(day_bgp))]

    windows = replay_series(
        "country",
        "PK",
        {"bgp": day_bgp, "ping-slash24": day_ping},
        timestamps,
        step_seconds=step,
        warmup_points=per_day * 2,
    )
    assert windows == []
