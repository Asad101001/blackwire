from app.clients.ioda import chunk_window, normalize_signal_values
from app.detector import assess_signal_series, evaluate_corroboration


def test_chunk_window_splits_over_31_days() -> None:
    day = 86400
    chunks = chunk_window(0, 40 * day)
    assert len(chunks) == 2
    assert chunks[0] == (0, 31 * day)
    assert chunks[1] == (31 * day, 40 * day)


def test_missing_values_stay_none() -> None:
    assert normalize_signal_values([10.0, None, 0.0]) == [10.0, None, 0.0]


def test_normal_traffic_stays_quiet() -> None:
    baseline = [100.0, 98.0, 102.0, 99.0, 101.0, 100.0, 97.0, 103.0]
    a1 = assess_signal_series("bgp", [99.0, 98.0, 97.0], baseline)
    a2 = assess_signal_series("ping-slash24", [100.0, 99.0, 101.0], baseline)
    decision = evaluate_corroboration("country", [a1, a2])
    assert not decision.should_open
    assert decision.severity_score == 0.0


def test_single_moderate_glitch_does_not_open() -> None:
    baseline = [100.0, 99.0, 101.0, 100.0, 98.0, 102.0, 100.0, 99.0]
    a1 = assess_signal_series("bgp", [60.0, 58.0, 55.0], baseline)
    a2 = assess_signal_series("ping-slash24", [99.0, 100.0, 98.0], baseline)
    decision = evaluate_corroboration("country", [a1, a2])
    assert not decision.should_open


def test_two_corroborated_drops_open_incident() -> None:
    baseline = [100.0, 99.0, 101.0, 100.0, 98.0, 102.0, 100.0, 99.0]
    a1 = assess_signal_series("bgp", [60.0, 58.0, 55.0], baseline)
    a2 = assess_signal_series("ping-slash24", [50.0, 48.0, 45.0], baseline)
    decision = evaluate_corroboration("country", [a1, a2])
    assert decision.should_open
    assert decision.corroborated_signals == ["bgp", "ping-slash24"]
    assert decision.severity_score > 0


def test_missing_tail_bucket_prevents_false_alarm() -> None:
    baseline = [100.0, 99.0, 101.0, 100.0, 98.0, 102.0, 100.0, 99.0]
    a1 = assess_signal_series("bgp", [10.0, 10.0, None], baseline)
    assert not a1.breached
    assert a1.current_value is None


def test_severe_single_country_signal_opens() -> None:
    baseline = [100.0, 99.0, 101.0, 100.0, 98.0, 102.0, 100.0, 99.0]
    a1 = assess_signal_series("bgp", [20.0, 18.0, 15.0], baseline)
    decision = evaluate_corroboration("country", [a1])
    assert decision.should_open
    assert decision.corroborated_signals == ["bgp"]
