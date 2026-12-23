from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any


def find_shared_upstream_clusters(
    asn_to_upstreams: dict[int, list[int]],
    min_cluster_size: int = 3,
) -> list[dict[str, Any]]:
    """Group failing ASNs that share a common upstream provider into parent clusters.

    If >= min_cluster_size failing ASNs all depend on the same upstream ASN,
    treat them as one UPSTREAM_TRANSIT_OUTAGE blast radius instead of N separate alerts.
    """
    provider_to_children: dict[int, set[int]] = defaultdict(set)
    for child_asn, upstreams in asn_to_upstreams.items():
        for up in upstreams:
            if up != child_asn:
                provider_to_children[int(up)].add(int(child_asn))

    clusters: list[dict[str, Any]] = []
    for upstream_asn, children in provider_to_children.items():
        if len(children) >= min_cluster_size:
            clusters.append(
                {
                    "upstream_asn": upstream_asn,
                    "child_asns": sorted(children),
                    "child_count": len(children),
                }
            )

    clusters.sort(key=lambda c: c["child_count"], reverse=True)
    return clusters


def _parse_utc(ts: str | datetime) -> datetime:
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    return datetime.fromisoformat(str(ts).replace("Z", "+00:00"))


def find_cooldown_match(
    existing_incidents: list[dict[str, Any]],
    entity_type: str,
    entity_id: str,
    new_start_ts: str | datetime,
    cooldown_hours: int = 6,
) -> dict[str, Any] | None:
    """Return an existing incident to merge into if within cooldown_hours."""
    new_dt = _parse_utc(new_start_ts)
    cutoff = new_dt - timedelta(hours=cooldown_hours)
    target_id = entity_id.upper()

    for inc in existing_incidents:
        if inc.get("entity_type") != entity_type:
            continue
        if str(inc.get("entity_id") or "").upper() != target_id:
            continue
        ref_raw = inc.get("end_ts") or inc.get("start_ts")
        if not ref_raw:
            continue
        ref_dt = _parse_utc(ref_raw)
        if ref_dt >= cutoff:
            return inc
    return None
