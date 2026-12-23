from datetime import datetime, timedelta, timezone

from app.clustering import find_cooldown_match, find_shared_upstream_clusters


def test_shared_upstream_groups_three_children() -> None:
    mapping = {
        17557: [174, 3356],
        56167: [174, 1299],
        9541: [174, 6762],
        13335: [1299],
    }
    clusters = find_shared_upstream_clusters(mapping, min_cluster_size=3)
    assert len(clusters) == 1
    assert clusters[0]["upstream_asn"] == 174
    assert clusters[0]["child_asns"] == [9541, 17557, 56167]


def test_no_cluster_below_threshold() -> None:
    mapping = {
        100: [1],
        200: [1],
        300: [2],
    }
    assert find_shared_upstream_clusters(mapping, min_cluster_size=3) == []


def test_cooldown_matches_within_6_hours() -> None:
    now = datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc)
    existing = [
        {
            "incident_id": "abc",
            "entity_type": "country",
            "entity_id": "PK",
            "start_ts": (now - timedelta(hours=3)).isoformat(),
            "end_ts": (now - timedelta(hours=2)).isoformat(),
        }
    ]
    hit = find_cooldown_match(existing, "country", "PK", now, cooldown_hours=6)
    assert hit is not None
    assert hit["incident_id"] == "abc"


def test_cooldown_allows_new_incident_after_6_hours() -> None:
    now = datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc)
    existing = [
        {
            "incident_id": "old",
            "entity_type": "country",
            "entity_id": "PK",
            "start_ts": (now - timedelta(hours=10)).isoformat(),
            "end_ts": (now - timedelta(hours=8)).isoformat(),
        }
    ]
    assert find_cooldown_match(existing, "country", "PK", now, cooldown_hours=6) is None
