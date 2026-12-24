"""Import TeleGeography Submarine Cable Map GeoJSON into Supabase PostGIS.

Usage:
    uv run python scripts/import_cables.py
    uv run python scripts/import_cables.py --dry-run
"""

from __future__ import annotations

import argparse
import os
from typing import Any

import httpx
import pycountry
from dotenv import load_dotenv

CABLE_GEO_URL = "https://www.submarinecablemap.com/api/v3/cable/cable-geo.json"
LANDING_POINT_GEO_URL = "https://www.submarinecablemap.com/api/v3/landing-point/landing-point-geo.json"


def fetch_geojson(url: str) -> dict[str, Any]:
    with httpx.Client(timeout=45.0, follow_redirects=True) as client:
        resp = client.get(url)
        resp.raise_for_status()
        return resp.json()


def _to_multilinestring_coords(geom: dict[str, Any]) -> list[Any]:
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    if gtype == "LineString":
        return [coords]
    if gtype == "MultiLineString":
        return list(coords)
    return []


def parse_cable_rows(geojson: dict[str, Any]) -> list[dict[str, Any]]:
    by_id: dict[str, dict[str, Any]] = {}
    for feat in geojson.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry")
        cable_id = props.get("id") or props.get("name")
        if not cable_id or not geom:
            continue
        key = str(cable_id)
        segs = _to_multilinestring_coords(geom)
        if not segs:
            continue
        if key in by_id:
            by_id[key]["geom"]["coordinates"].extend(segs)
        else:
            by_id[key] = {
                "cable_id": key,
                "name": str(props.get("name") or key),
                "geom": {"type": "MultiLineString", "coordinates": segs},
            }
    return list(by_id.values())


ALIASES = {"Ivory Coast": "CI", "Turkey": "TR", "Russia": "RU", "Congo, Dem. Rep.": "CD", "Congo, Rep.": "CG"}


def country_iso_from_name(name: str) -> str | None:
    for alias, iso in ALIASES.items():
        if name.endswith(alias):
            return iso
    try:
        return pycountry.countries.lookup(name.rsplit(",", 1)[-1].strip()).alpha_2
    except LookupError:
        return None


def parse_landing_point_rows(geojson: dict[str, Any]) -> list[dict[str, Any]]:
    by_id: dict[str, dict[str, Any]] = {}
    for feat in geojson.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry")
        point_id = props.get("id") or props.get("name")
        if not point_id or not geom:
            continue
        key = str(point_id)
        if key not in by_id:
            by_id[key] = {
                "point_id": key,
                "name": str(props.get("name") or key),
                "geom": geom,
                "country_iso": country_iso_from_name(str(props.get("name") or "")),
            }
    return list(by_id.values())


def batched(items: list[dict[str, Any]], size: int = 100) -> list[list[dict[str, Any]]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def main() -> None:
    parser = argparse.ArgumentParser(description="Import TeleGeography subsea cable GeoJSON")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and validate counts without writing to Supabase")
    args = parser.parse_args()

    load_dotenv()
    print("Fetching TeleGeography cable routes...")
    cables_geo = fetch_geojson(CABLE_GEO_URL)
    cables = parse_cable_rows(cables_geo)

    print("Fetching TeleGeography landing points...")
    points_geo = fetch_geojson(LANDING_POINT_GEO_URL)
    points = parse_landing_point_rows(points_geo)

    print(f"Parsed {len(cables)} unique submarine cables and {len(points)} unique landing points.")
    if args.dry_run:
        return

    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supabase_url or not service_key:
        raise SystemExit("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env (or run with --dry-run).")

    from supabase import create_client

    client = create_client(supabase_url, service_key)

    print(f"Upserting {len(cables)} cables in batches...")
    for chunk in batched(cables, 100):
        client.schema("clean").table("dim_cables").upsert(chunk).execute()

    print(f"Upserting {len(points)} landing points in batches...")
    for chunk in batched(points, 100):
        client.schema("clean").table("dim_landing_points").upsert(chunk).execute()

    print("Import complete.")


if __name__ == "__main__":
    main()
