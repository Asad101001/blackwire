from __future__ import annotations

import logging
from typing import Any

import httpx

from app.clients.ioda import IODAClient
from app.clients.ripestat import RIPEstatClient, extract_upstream_asns
from app.config import settings

logger = logging.getLogger("blackwire.tools")

USGS_URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"
GDELT_URL = "https://api.gdeltproject.org/api/v2/doc/doc"

# Starter neighbor map for rapid cross-border cable/transit correlation
NEIGHBOR_COUNTRIES: dict[str, list[str]] = {
    "PK": ["IN", "IR", "AE", "OM"],
    "IN": ["PK", "BD", "LK", "AE"],
    "EG": ["SA", "JO", "IT", "SD", "LY"],
    "SD": ["EG", "ET", "ER", "SA"],
    "IR": ["PK", "IQ", "TR", "AE"],
    "NG": ["GH", "CI", "CM", "BJ"],
    "GH": ["NG", "CI", "TG"],
    "ZA": ["NA", "MZ", "ZW", "AO"],
    "KE": ["TZ", "ET", "SO", "UG"],
    "TO": ["FJ", "WS", "NZ"],
    "VN": ["TH", "PH", "CN", "MY"],
    "ID": ["SG", "MY", "PH", "AU"],
    "BD": ["IN", "MM", "SG"],
    "LB": ["SY", "CY", "JO"],
    "YE": ["SA", "OM", "DJ", "SO"],
}

# Approximate country centroids (lat, lon) for USGS proximity checks when landing points lack ISO tags
COUNTRY_CENTROIDS: dict[str, tuple[float, float]] = {
    "PK": (24.86, 67.00),
    "IN": (19.07, 72.87),
    "EG": (31.20, 29.92),
    "SD": (19.61, 37.22),
    "IR": (27.18, 56.27),
    "NG": (6.45, 3.39),
    "GH": (5.56, -0.19),
    "ZA": (-33.92, 18.42),
    "KE": (-4.04, 39.67),
    "TO": (-21.14, -175.20),
    "VN": (10.82, 106.63),
    "ID": (-6.20, 106.85),
    "BD": (22.35, 91.78),
    "LB": (33.89, 35.50),
    "YE": (12.78, 45.03),
}


def parse_usgs_features(payload: dict[str, Any]) -> list[dict[str, Any]]:
    hits: list[dict[str, Any]] = []
    for feat in payload.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry") or {}
        coords = geom.get("coordinates") or []
        hits.append(
            {
                "event_id": feat.get("id"),
                "magnitude": props.get("mag"),
                "place": props.get("place"),
                "time_ms": props.get("time"),
                "lon": coords[0] if len(coords) >= 2 else None,
                "lat": coords[1] if len(coords) >= 2 else None,
            }
        )
    return hits


def evaluate_cable_risk(country_iso: str, matching_points: list[dict[str, Any]]) -> dict[str, Any]:
    count = len(matching_points)
    return {
        "country_iso": country_iso.upper(),
        "landing_point_count": count,
        "sample_points": [p.get("name") for p in matching_points[:10]],
        "single_point_of_failure": 0 < count <= 2,
        "note": "Exact cable counts improve as country_iso tags are enriched in clean.dim_landing_points.",
    }


async def tool_get_asn_blast_radius(asn: int, timeout_s: float = 15.0) -> dict[str, Any]:
    client = RIPEstatClient()
    neighbours = await client.get_asn_neighbours(asn)
    upstreams = extract_upstream_asns(neighbours)

    announced_v4 = None
    announced_v6 = None
    routing_note = "ok"
    try:
        async with httpx.AsyncClient(timeout=timeout_s) as http:
            resp = await http.get(
                f"{client.base_url}/routing-status/data.json",
                params={"resource": f"AS{asn}", "sourceapp": client.sourceapp},
            )
            resp.raise_for_status()
            data = resp.json().get("data", {})
            announced = data.get("announced_space", {})
            announced_v4 = announced.get("v4", {}).get("prefixes")
            announced_v6 = announced.get("v6", {}).get("prefixes")
    except Exception as exc:
        logger.warning("routing_status_fallback asn=%s err=%s", asn, exc)
        routing_note = f"routing-status unavailable ({type(exc).__name__}); upstream list still returned"

    return {
        "asn": asn,
        "upstream_asns": upstreams,
        "upstream_count": len(upstreams),
        "announced_v4_prefixes": announced_v4,
        "announced_v6_prefixes": announced_v6,
        "routing_status_note": routing_note,
    }


async def tool_get_country_cable_risk(country_iso: str) -> dict[str, Any]:
    code = country_iso.upper()
    if not settings.supabase_url or not settings.supabase_service_role_key:
        return evaluate_cable_risk(code, [])

    from supabase import create_client

    sb = create_client(settings.supabase_url, settings.supabase_service_role_key)
    res = (
        sb.schema("clean")
        .table("dim_landing_points")
        .select("point_id,name,country_iso")
        .eq("country_iso", code)
        .execute()
    )
    rows = res.data or []
    return evaluate_cable_risk(code, rows)


async def tool_check_seismic_hits(
    country_iso: str,
    start_iso: str,
    end_iso: str,
    radius_km: int = 500,
    min_magnitude: float = 4.5,
) -> dict[str, Any]:
    code = country_iso.upper()
    coords = COUNTRY_CENTROIDS.get(code)
    if not coords:
        return {"country_iso": code, "hits": [], "status": "no_centroid_configured"}

    lat, lon = coords
    params = {
        "format": "geojson",
        "starttime": start_iso,
        "endtime": end_iso,
        "latitude": lat,
        "longitude": lon,
        "maxradiuskm": radius_km,
        "minmagnitude": min_magnitude,
        "orderby": "magnitude",
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as http:
            resp = await http.get(USGS_URL, params=params)
            resp.raise_for_status()
            hits = parse_usgs_features(resp.json())
            return {"country_iso": code, "hits": hits[:10], "count": len(hits), "status": "ok"}
    except Exception as exc:
        logger.warning("usgs_check_failed country=%s err=%s", code, exc)
        return {"country_iso": code, "hits": [], "status": f"unavailable ({type(exc).__name__})"}


async def tool_check_cross_border_correlation(
    country_iso: str,
    start_ts: int,
    end_ts: int,
) -> dict[str, Any]:
    code = country_iso.upper()
    neighbors = NEIGHBOR_COUNTRIES.get(code, [])
    if not neighbors:
        return {"country_iso": code, "neighbors_checked": [], "correlated_events": []}

    ioda = IODAClient()
    correlated: list[dict[str, Any]] = []
    for nb in neighbors[:4]:
        try:
            payload = await ioda.fetch_outage_events("country", nb, start_ts, end_ts)
            events = payload.get("data") or []
            if events:
                correlated.append({"country_iso": nb, "event_count": len(events)})
        except Exception as exc:
            logger.warning("neighbor_ioda_failed nb=%s err=%s", nb, exc)
            correlated.append({"country_iso": nb, "event_count": None, "status": "unavailable"})

    return {
        "country_iso": code,
        "neighbors_checked": neighbors[:4],
        "correlated_events": correlated,
    }


async def tool_search_recent_news(query: str, max_records: int = 5) -> dict[str, Any]:
    params = {
        "query": query,
        "mode": "ArtList",
        "maxrecords": max_records,
        "format": "json",
        "sort": "DateDesc",
    }
    try:
        async with httpx.AsyncClient(timeout=8.0) as http:
            resp = await http.get(GDELT_URL, params=params)
            resp.raise_for_status()
            data = resp.json()
            articles = [
                {
                    "title": a.get("title"),
                    "url": a.get("url"),
                    "domain": a.get("domain"),
                    "seendate": a.get("seendate"),
                }
                for a in (data.get("articles") or [])[:max_records]
            ]
            return {
                "query": query,
                "articles": articles,
                "status": "ok",
                "note": "Secondary unverified clue only.",
            }
    except Exception as exc:
        logger.warning("gdelt_failed query=%s err=%s", query, exc)
        return {"query": query, "articles": [], "status": "unavailable"}
