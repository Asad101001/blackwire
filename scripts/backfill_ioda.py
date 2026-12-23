"""Backfill raw IODA signal series and normalized 5m buckets into Supabase.

Usage:
    uv run python ../scripts/backfill_ioda.py --country PK --days 3 --dry-run
    uv run python ../scripts/backfill_ioda.py --country PK --days 3
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv

WORKER_DIR = Path(__file__).resolve().parent.parent / "worker"
if str(WORKER_DIR) not in sys.path:
    sys.path.insert(0, str(WORKER_DIR))

from app.clients.ioda import IODAClient, chunk_window  # noqa: E402

DEFAULT_SOURCES = ["bgp", "ping-slash24", "merit-nt"]


def extract_signal_rows(
    entity_type: str,
    entity_id: str,
    payload: dict[str, Any],
) -> list[dict[str, Any]]:
    """Flatten IODA /v2/signals/raw response into clean.fct_signals_5m rows (NULL preserved)."""
    rows: list[dict[str, Any]] = []
    outer = payload.get("data") or []
    for series_group in outer:
        series_list = series_group if isinstance(series_group, list) else [series_group]
        for series in series_list:
            if not isinstance(series, dict):
                continue
            source = str(series.get("datasource") or "unknown")
            from_ts = series.get("from")
            step = series.get("step") or 300
            values = series.get("values") or []
            if from_ts is None:
                continue
            for idx, val in enumerate(values):
                bucket_unix = int(from_ts) + idx * int(step)
                bucket_iso = datetime.fromtimestamp(bucket_unix, tz=timezone.utc).isoformat()
                rows.append(
                    {
                        "entity_type": entity_type,
                        "entity_id": entity_id.upper(),
                        "source": source,
                        "bucket_ts": bucket_iso,
                        "metric_value": None if val is None else float(val),
                        "is_missing": val is None,
                    }
                )
    return rows


def batched(items: list[dict[str, Any]], size: int = 200) -> list[list[dict[str, Any]]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


async def run_backfill(country: str, days: int, dry_run: bool) -> None:
    load_dotenv()
    now_ts = int(time.time())
    start_ts = now_ts - (days * 86400)
    chunks = chunk_window(start_ts, now_ts)
    client = IODAClient()

    all_clean_rows: list[dict[str, Any]] = []
    raw_records: list[dict[str, Any]] = []

    for c_start, c_end in chunks:
        for ds in DEFAULT_SOURCES:
            print(f"Fetching IODA {country} [{ds}] {c_start} -> {c_end}...")
            payload = await client.fetch_signals("country", country, c_start, c_end, datasource=ds)
            raw_records.append(
                {
                    "entity_type": "country",
                    "entity_id": country.upper(),
                    "source": ds,
                    "window_from": c_start,
                    "window_until": c_end,
                    "payload": payload,
                }
            )
            all_clean_rows.extend(extract_signal_rows("country", country, payload))

    print(f"Fetched {len(raw_records)} raw payloads -> {len(all_clean_rows)} normalized buckets.")
    if dry_run:
        return

    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    service_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supabase_url or not service_key:
        raise SystemExit("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env (or use --dry-run).")

    from supabase import create_client

    sb = create_client(supabase_url, service_key)

    # Write clean rows first (requires 'clean' exposed in Supabase API)
    deduped = {
        (r["entity_type"], r["entity_id"], r["source"], r["bucket_ts"]): r
        for r in all_clean_rows
    }
    clean_list = list(deduped.values())
    print(f"Upserting {len(clean_list)} unique buckets into clean.fct_signals_5m...")
    for batch in batched(clean_list, 200):
        for attempt in range(1, 5):
            try:
                sb.schema("clean").table("fct_signals_5m").upsert(batch).execute()
                break
            except (httpx.ConnectError, httpx.TimeoutException) as exc:
                if attempt == 4:
                    raise
                print(f"Transient Supabase network error (attempt {attempt}/4): {exc}; retrying...")
                await asyncio.sleep(attempt * 2)

    # Best-effort Bronze write (requires 'raw' exposed in Supabase API)
    try:
        for rec in raw_records:
            sb.schema("raw").table("raw_ioda_events").upsert(
                rec, on_conflict="entity_type,entity_id,source,window_from,window_until"
            ).execute()
        print("Raw payloads archived in raw.raw_ioda_events.")
    except Exception as exc:
        print(f"Skipped raw archive (expose 'raw' schema in Supabase API to enable): {exc}")

    print("Backfill complete.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Backfill IODA signals into Supabase")
    parser.add_argument("--country", default="PK", help="ISO-2 country code (default: PK)")
    parser.add_argument("--days", type=int, default=3, help="Days back from now (default: 3)")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and parse without writing to Supabase")
    args = parser.parse_args()
    asyncio.run(run_backfill(args.country.upper(), args.days, args.dry_run))


if __name__ == "__main__":
    main()
