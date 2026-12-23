from app.tools import evaluate_cable_risk, parse_usgs_features


def test_parse_usgs_features_extracts_fields() -> None:
    payload = {
        "features": [
            {
                "id": "us123",
                "properties": {"mag": 5.4, "place": "Arabian Sea", "time": 1700000000000},
                "geometry": {"coordinates": [64.1, 22.5, 10.0]},
            }
        ]
    }
    hits = parse_usgs_features(payload)
    assert len(hits) == 1
    assert hits[0]["event_id"] == "us123"
    assert hits[0]["magnitude"] == 5.4
    assert hits[0]["lat"] == 22.5


def test_evaluate_cable_risk_flags_spof() -> None:
    risk = evaluate_cable_risk("TO", [{"name": "Tonga Cable"}])
    assert risk["single_point_of_failure"] is True
    assert risk["landing_point_count"] == 1


def test_evaluate_cable_risk_redundant_country() -> None:
    pts = [{"name": f"Landing {i}"} for i in range(5)]
    risk = evaluate_cable_risk("EG", pts)
    assert risk["single_point_of_failure"] is False
    assert risk["landing_point_count"] == 5
