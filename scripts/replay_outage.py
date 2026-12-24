"""Run a blind causal replay of a documented historical outage through Blackwire's detector.

Examples (run from worker/):
    uv run python ../scripts/replay_outage.py --list
    uv run python ../scripts/replay_outage.py --case tonga_2022
    uv run python ../scripts/replay_outage.py --case red_sea_2024_eg --tolerance 120
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "worker"))
load_dotenv(REPO_ROOT / ".env")

from app.clients.ioda import IODAClient
from app.clients.radar import CloudflareRadarClient
from app.evaluation import compute_detection_metrics
from app.replay import HISTORICAL_CASES, replay_series


def _unix(iso: str) -> int:
    return int(datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp())


def _extract_series(payload: dict[str, Any]) -> tuple[list[int], list[float | None], int]:
    series = payload.get("data") or []
    while series and isinstance(series[0], list):
        series = series[0]
    if not series:
        return [], [], 300
    item = series[0]
    from_ts = int(item.get("from") or 0)
    step = int(item.get("step") or 300)
    values = [None if v is None else float(v) for v in (item.get("values") or [])]
    timestamps = [from_ts + i * step for i in range(len(values))]
    return timestamps, values, step


async def run_case(case_id: str, tolerance_minutes: float, out_dir: Path) -> None:
    case = HISTORICAL_CASES[case_id]
    print(f"Replaying [{case_id}]: {case['title']} ({case['entity_id']})")
    from_unix = _unix(case["fetch_from"])
    until_unix = _unix(case["fetch_until"])

    ioda = IODAClient()
    by_source: dict[str, list[float | None]] = {}
    timestamps: list[int] = []
    step_sec = 300

    for ds in ("bgp", "ping-slash24", "merit-nt"):
        print(f"  Fetching IODA {case['entity_id']} [{ds}] {case['fetch_from']} -> {case['fetch_until']}...")
        payload = await ioda.fetch_signals_raw(
            case["entity_type"], case["entity_id"], from_unix, until_unix, ds
        )
        ts, vals, step = _extract_series(payload)
        if not vals:
            print(f"  Warning: no points returned for {ds}")
            continue
        if not timestamps:
            timestamps = ts
            step_sec = step
        by_source[ds] = vals

    if not by_source:
        print("No IODA data returned; aborting replay.")
        return

    detected = replay_series(
        entity_type=case["entity_type"],
        entity_id=case["entity_id"],
        by_source=by_source,
        timestamps=timestamps,
        step_seconds=step_sec,
        warmup_points=min(288, max(24, len(timestamps) // 4)),
    )

    # Use Cloudflare Radar annotations if token is configured; otherwise case ground truth.
    ground_truth = case["ground_truth"]
    gt_source = "documented_postmortem"
    radar = CloudflareRadarClient()
    if radar.configured:
        r_res = await radar.fetch_outage_annotations(
            date_start=case["fetch_from"],
            date_end=case["fetch_until"],
            location=case["entity_id"],
        )
        if r_res.get("annotations"):
            ground_truth = r_res["annotations"]
            gt_source = "cloudflare_radar"

    metrics = compute_detection_metrics(
        detected_windows=detected,
        ground_truth_windows=ground_truth,
        tolerance_minutes=tolerance_minutes,
    )

    report = {
        "case": case_id,
        "title": case["title"],
        "entity_id": case["entity_id"],
        "ran_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "ground_truth_source": gt_source,
        "detected_windows": detected,
        "ground_truth_windows": ground_truth,
        "metrics": metrics,
    }

    out_dir.mkdir(parents=True, exist_ok=True)
    out_file = out_dir / f"replay_{case_id}.json"
    out_file.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(f"  Detected windows : {len(detected)}")
    print(f"  Ground truth ({gt_source}): {len(ground_truth)}")
    print(
        f"  Precision={metrics['precision']:.2f}  Recall={metrics['recall']:.2f}  "
        f"F1={metrics['f1']:.2f}  MedianDelay={metrics['median_delay_minutes']} min"
    )
    print(f"  Saved report     : {out_file}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Replay historical outages through Blackwire's detector.")
    parser.add_argument("--list", action="store_true", help="List built-in historical cases")
    parser.add_argument("--case", choices=sorted(HISTORICAL_CASES.keys()), help="Case ID to replay")
    parser.add_argument("--tolerance", type=float, default=60.0, help="Match tolerance in minutes")
    parser.add_argument("--out", default=str(REPO_ROOT / "reports"), help="Output directory for JSON report")
    args = parser.parse_args()

    if args.list or not args.case:
        for cid, c in HISTORICAL_CASES.items():
            print(f"{cid:20s} | {c['entity_id']} | {c['title']}")
        return

    asyncio.run(run_case(args.case, args.tolerance, Path(args.out)))


if __name__ == "__main__":
    main()
