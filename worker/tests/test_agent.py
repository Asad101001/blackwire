from app.agent import synthesize_deterministic_verdict
from app.grader import classify_grade


def test_deterministic_inconclusive_when_thin() -> None:
    trace = [
        {"tool": "get_country_cable_risk", "result": {"single_point_of_failure": False}},
        {"tool": "check_seismic_hits", "result": {"count": 0}},
        {"tool": "check_cross_border_correlation", "result": {"correlated_events": []}},
        {"tool": "search_recent_news", "result": {"articles": []}},
    ]
    out = synthesize_deterministic_verdict("country", "PK", ["bgp", "merit-nt"], trace)
    assert out["primary_verdict"] == "INCONCLUSIVE"
    assert out["contradicting_evidence"]


def test_deterministic_subsea_with_quake_and_neighbors() -> None:
    trace = [
        {"tool": "get_country_cable_risk", "result": {"single_point_of_failure": True}},
        {"tool": "check_seismic_hits", "result": {"count": 1}},
        {"tool": "check_cross_border_correlation", "result": {"correlated_events": [{"country_iso": "IR", "event_count": 1}]}},
        {"tool": "search_recent_news", "result": {"articles": []}},
    ]
    out = synthesize_deterministic_verdict("country", "PK", ["bgp", "ping-slash24"], trace)
    assert out["primary_verdict"] == "SUBSEA_CABLE_FAULT"
    assert out["confidence"] >= 0.7


def test_classify_grade_confirmed() -> None:
    confirmed, match, _ = classify_grade("SUBSEA_CABLE_FAULT", 2)
    assert confirmed == "true"
    assert match == "partial"


def test_classify_grade_no_events() -> None:
    confirmed, match, _ = classify_grade("INCONCLUSIVE", 0)
    assert confirmed == "unknown"
    assert match == "unverifiable"
