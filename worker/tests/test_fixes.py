from app.detector import assess_signal_series, evaluate_corroboration
from app.pipeline import same_time_baseline


def test_gap_plus_drop_opens():
    gap = assess_signal_series("bgp", [None] * 6, [100] * 20)
    drop = assess_signal_series("ping-slash24", [10] * 6, [100] * 20)
    assert gap.gap and evaluate_corroboration("asn", [gap, drop]).should_open
    assert not evaluate_corroboration("country", [gap]).should_open


def test_baseline_uses_same_time_of_day():
    day = [100.0] * 144 + [20.0] * 144
    assert set(same_time_baseline((day * 4)[:-72], 300)) == {20.0}
