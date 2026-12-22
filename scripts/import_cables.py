"""Import TeleGeography Submarine Cable Map GeoJSON into Supabase PostGIS.

Usage:
    uv run python scripts/import_cables.py
    uv run python scripts/import_cables.py --dry-run
"""

from __future__ import annotations

import argparse
import json
import os
from typing import Any

import httpx
from dotenv import load_dotenv

CABLE_GEO_URL = "https://www.submarinecablemap.com/api/v3/cable/cable-geo.json"
LANDING_POINT_GEO_URL = "https://www.submarinecablemap.com/api/v3/landing-point/landing-point-geo.json"


def fetch_geojson(url: str) -> dict[str, Any]:
    with httpx.Client(timeout=45.0, follow_redirects=True) as client:
        resp = client.get(url)
        resp.raise_for_status()
        return resp.json()


def parse_cable_rows(geojson: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for feat in geojson.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry")
        cable_id = props.get("id") or props.get("name")
        if not cable_id or not geom:
            continue
        rows.append(
            {
                "cable_id": str(cable_id),
                "name": str(props.get("name") or cable_id),
                "geom": json.dumps(geom),
            }
        )
    return rows


def parse_landing_point_rows(geojson: dict[str, Any]) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    for feat in geojson.get("features", []):
        props = feat.get("properties") or {}
        geom = feat.get("geometry")
        point_id = props.get("id") or props.get("name")
        if not point_id or not geom:
            continue
        rows.append(
            {
                "point_id": str(point_id),
                "name": str(props.get("name") or point_id),
                "geom": json.dumps(geom),
            }
        )
    return rows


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

    print(f"Parsed {len(cables)} submarine cables and {len(points)} landing points.")
    if args.dry_run:
        return

    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supabase_url or not service_key:
        raise SystemExit("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env (or run with --dry-run).")

    from supabase import create_client

    client = create_client(supabase_url, service_key)
    for row in cables:
        client.schema("clean").table("dim_cables").upsert(
            {
                "cable_id": row["cable_id"],
                "name": row["name"],
                "geom": f"SRID=4326;{row['geom']}",
            }
        ).execute()
    for row in points:
        client.schema("clean").table("dim_landing_points").upsert(
            {
                "point_id": row["point_id"],
                "name": row["name"],
                "geom": f"SRID=4326;{row['geom']}",
            }
        ).execute()
    print("Import complete.")


if __name__ == "__main__":
    main()
