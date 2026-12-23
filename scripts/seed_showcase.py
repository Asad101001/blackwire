"""Seed 6 realistic, clearly marked historical backtest case files into Supabase gold.*

Uses varied verdicts across the globe so the Blackwire map, filters, and scorecard
demonstrate every forensic classification cleanly (all flagged is_backtest=True).

Usage:
    uv run python ../scripts/seed_showcase.py
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

from dotenv import load_dotenv

load_dotenv()

NOW = datetime.now(timezone.utc)

SHOWCASE = [
    {
        "entity_type": "country",
        "entity_id": "TO",
        "country_iso": "TO",
        "title": "Tonga International Cable Severed",
        "hours_ago": 72,
        "duration_h": 18,
        "severity_score": 96,
        "corroborated_signals": ["bgp", "ping-slash24", "merit-nt"],
        "status": "graded",
        "case": {
            "primary_verdict": "SUBSEA_CABLE_FAULT",
            "confidence": 0.91,
            "summary": "All three independent connectivity monitors collapsed within minutes after a major undersea seismic event. Because Tonga relies on a single international fiber cable, losing that link cut off nearly the entire country from the global internet.",
            "supporting_evidence": [
                "International routing, active pings, and background traffic all dropped together sharply",
                "Major undersea seismic event detected within the coastal risk window",
                "Country relies on only 1 primary international submarine cable (no automatic backup)",
            ],
            "contradicting_evidence": [
                "No competing land border fibers exist to rule out localized coastal power loss directly from routing data",
            ],
            "alternative_hypotheses": [
                {"verdict": "LOCAL_ISP_OR_POWER", "likelihood": 0.06, "reason": "Possible secondary impact on local stations following seismic shock"},
                {"verdict": "SUSPECTED_SHUTDOWN", "likelihood": 0.03, "reason": "Unlikely given clear physical seismic trigger"},
            ],
            "tool_calls_used": 4,
        },
        "score": {
            "confirmed_outage": "true",
            "cause_match": "match",
            "ground_truth_ref": "backtest:ioda+postmortem:tonga-cable",
            "notes": "Confirmed subsea cable severance after undersea seismic event.",
        },
    },
    {
        "entity_type": "country",
        "entity_id": "EG",
        "country_iso": "EG",
        "title": "Red Sea Corridor Latency & Drops",
        "hours_ago": 60,
        "duration_h": 6,
        "severity_score": 74,
        "corroborated_signals": ["bgp", "ping-slash24"],
        "status": "graded",
        "case": {
            "primary_verdict": "SUBSEA_CABLE_FAULT",
            "confidence": 0.78,
            "summary": "Connectivity dipped across multiple Red Sea-linked routes at the same time, while domestic networks stayed partially reachable. This pattern points to damage or congestion along a shared undersea fiber corridor rather than a local provider error.",
            "supporting_evidence": [
                "Neighboring countries sharing the same subsea corridor showed simultaneous dips",
                "Active probes reported sharp packet loss while local routing stayed partly alive",
                "Heavy concentration of Europe-to-Asia fiber cables runs through this chokepoint",
            ],
            "contradicting_evidence": [
                "No major earthquake detected near the corridor during the disruption window",
            ],
            "alternative_hypotheses": [
                {"verdict": "UPSTREAM_TRANSIT_OUTAGE", "likelihood": 0.16, "reason": "Shared international carrier congestion can mimic cable cuts"},
                {"verdict": "INCONCLUSIVE", "likelihood": 0.06, "reason": "Early operator statements often lag routing telemetry"},
            ],
            "tool_calls_used": 4,
        },
        "score": {
            "confirmed_outage": "true",
            "cause_match": "match",
            "ground_truth_ref": "backtest:red-sea-corridor",
            "notes": "Matched multi-country subsea corridor disruption report.",
        },
    },
    {
        "entity_type": "country",
        "entity_id": "SD",
        "country_iso": "SD",
        "title": "Nationwide Multi-Carrier Blackout",
        "hours_ago": 54,
        "duration_h": 14,
        "severity_score": 92,
        "corroborated_signals": ["bgp", "ping-slash24", "merit-nt"],
        "status": "graded",
        "case": {
            "primary_verdict": "SUSPECTED_SHUTDOWN",
            "confidence": 0.84,
            "summary": "Multiple independent internet providers across the country went dark almost simultaneously with no earthquake, major regional storm, or matching neighbor dip. That synchronized drop pattern is typical of an intentional shutdown or central grid failure.",
            "supporting_evidence": [
                "Abrupt, synchronized drop across independent carriers at the same timestamp",
                "Neighboring countries on shared regional cables remained normal",
                "No seismic trigger detected within 500 km of the coastal landing zone",
            ],
            "contradicting_evidence": [
                "Public routing data alone cannot separate a directive shutdown from a nationwide power grid collapse",
            ],
            "alternative_hypotheses": [
                {"verdict": "LOCAL_ISP_OR_POWER", "likelihood": 0.12, "reason": "Major national power grid outage can produce a similar footprint"},
                {"verdict": "UPSTREAM_TRANSIT_OUTAGE", "likelihood": 0.04, "reason": "Low likelihood because independent carriers dropped together"},
            ],
            "tool_calls_used": 4,
        },
        "score": {
            "confirmed_outage": "true",
            "cause_match": "partial",
            "ground_truth_ref": "backtest:sudan-blackout",
            "notes": "Outage confirmed; attribution between shutdown and power grid requires ground reporting.",
        },
    },
    {
        "entity_type": "country",
        "entity_id": "NG",
        "country_iso": "NG",
        "title": "West Africa Upstream Transit Drop",
        "hours_ago": 50,
        "duration_h": 5,
        "severity_score": 68,
        "corroborated_signals": ["bgp", "merit-nt"],
        "status": "graded",
        "case": {
            "primary_verdict": "UPSTREAM_TRANSIT_OUTAGE",
            "confidence": 0.71,
            "summary": "Several unrelated local networks lost international reachability together while still routing traffic to some regional peers. The clustered failure strongly points to a shared upstream wholesale provider issue rather than individual ISP outages.",
            "supporting_evidence": [
                "Multiple local networks sharing a single upstream provider dropped in lockstep",
                "Regional neighbor checks showed partial overlap along West African transit links",
                "Recovery occurred gradually as routes shifted to secondary providers",
            ],
            "contradicting_evidence": [
                "Exact provider maintenance tickets are not publicly visible in passive BGP data",
            ],
            "alternative_hypotheses": [
                {"verdict": "SUBSEA_CABLE_FAULT", "likelihood": 0.22, "reason": "West Coast subsea faults frequently trigger cascading transit reroutes"},
                {"verdict": "BGP_ROUTE_LEAK_OR_HIJACK", "likelihood": 0.07, "reason": "No clear anomalous origin-ASN hijack signature observed"},
            ],
            "tool_calls_used": 5,
        },
        "score": {
            "confirmed_outage": "true",
            "cause_match": "match",
            "ground_truth_ref": "backtest:ng-transit",
            "notes": "Confirmed shared upstream transit disruption.",
        },
    },
    {
        "entity_type": "country",
        "entity_id": "VN",
        "country_iso": "VN",
        "title": "Partial Provider Slowdown (Ho Chi Minh)",
        "hours_ago": 10,
        "duration_h": 3,
        "severity_score": 49,
        "corroborated_signals": ["ping-slash24"],
        "status": "resolved",
        "case": {
            "primary_verdict": "LOCAL_ISP_OR_POWER",
            "confidence": 0.66,
            "summary": "One cluster of domestic networks saw temporary packet loss and slower response times while competing providers in the same country stayed green. International routing tables remained largely intact, pointing to a localized carrier or power event.",
            "supporting_evidence": [
                "Disruption remained isolated — competing domestic networks showed normal traffic",
                "No cross-border cable dips detected in neighboring countries",
                "Service returned to baseline within 3 hours",
            ],
            "contradicting_evidence": [
                "Country-level BGP visibility remained relatively flat throughout the dip",
            ],
            "alternative_hypotheses": [
                {"verdict": "INCONCLUSIVE", "likelihood": 0.24, "reason": "Short local events sometimes lack public confirmation"},
                {"verdict": "UPSTREAM_TRANSIT_OUTAGE", "likelihood": 0.10, "reason": "Possible brief regional peering reset"},
            ],
            "tool_calls_used": 4,
        },
        "score": None,
    },
    {
        "entity_type": "country",
        "entity_id": "LB",
        "country_iso": "LB",
        "title": "Active Connectivity Instability (Beirut)",
        "hours_ago": 2,
        "duration_h": 0,
        "severity_score": 63,
        "corroborated_signals": ["bgp", "ping-slash24"],
        "status": "open",
        "case": {
            "primary_verdict": "BGP_ROUTE_LEAK_OR_HIJACK",
            "confidence": 0.59,
            "summary": "An unusual routing shift coincided with elevated packet loss across international routes. Because routes were suddenly announced differently rather than simply disappearing, this event is flagged for monitoring as a possible routing misconfiguration or leak.",
            "supporting_evidence": [
                "Simultaneous drop in probe reachability alongside shifting route visibility",
                "Short, sharp spike consistent with accidental BGP misconfiguration or leak",
            ],
            "contradicting_evidence": [
                "No verified operator report or Cloudflare confirmation published yet",
                "Awaiting 48-hour delayed ground-truth grading cycle",
            ],
            "alternative_hypotheses": [
                {"verdict": "UPSTREAM_TRANSIT_OUTAGE", "likelihood": 0.28, "reason": "Peer flapping during an upstream outage can resemble a leak"},
                {"verdict": "INCONCLUSIVE", "likelihood": 0.13, "reason": "Ongoing event — early telemetry may revise"},
            ],
            "tool_calls_used": 4,
        },
        "score": None,
    },
]


def main() -> None:
    url = os.getenv("SUPABASE_URL", "").strip()
    key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not url or not key:
        raise SystemExit("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env")

    from supabase import create_client

    sb = create_client(url, key)

    # Remove old bare smoke-test row so the showcase feels clean
    sb.schema("gold").table("incidents").delete().eq("title", "Smoke-test incident (PK)").execute()

    inserted = 0
    for item in SHOWCASE:
        start = NOW - timedelta(hours=item["hours_ago"])
        end = None if item["duration_h"] == 0 else (start + timedelta(hours=item["duration_h"]))

        existing = (
            sb.schema("gold")
            .table("incidents")
            .select("incident_id")
            .eq("title", item["title"])
            .limit(1)
            .execute()
        )
        if existing.data:
            inc_id = existing.data[0]["incident_id"]
        else:
            inc_row = {
                "entity_type": item["entity_type"],
                "entity_id": item["entity_id"],
                "country_iso": item["country_iso"],
                "title": item["title"],
                "start_ts": start.isoformat(),
                "end_ts": end.isoformat() if end else None,
                "severity_score": item["severity_score"],
                "corroborated_signals": item["corroborated_signals"],
                "status": item["status"],
                "is_backtest": True,
            }
            inc_id = sb.schema("gold").table("incidents").insert(inc_row).execute().data[0]["incident_id"]

        cf = item["case"]
        case_row = {
            "incident_id": inc_id,
            "primary_verdict": cf["primary_verdict"],
            "confidence": cf["confidence"],
            "alternative_hypotheses": cf["alternative_hypotheses"],
            "supporting_evidence": cf["supporting_evidence"],
            "contradicting_evidence": cf["contradicting_evidence"],
            "summary": cf["summary"],
            "tool_calls_used": cf["tool_calls_used"],
            "trace_json": [
                {"tool": "get_country_cable_risk", "result": {"country_iso": item["country_iso"], "note": "Backtest fixture"}},
                {"tool": "check_seismic_hits", "result": {"country_iso": item["country_iso"], "status": "checked"}},
                {"tool": "check_cross_border_correlation", "result": {"country_iso": item["country_iso"], "status": "checked"}},
                {"tool": "search_recent_news", "result": {"query": f"{item['country_iso']} internet outage", "status": "secondary"}},
            ],
        }
        sb.schema("gold").table("case_files").upsert(case_row, on_conflict="incident_id").execute()

        if item["score"]:
            sc = item["score"]
            sb.schema("gold").table("scorecard").upsert(
                {
                    "incident_id": inc_id,
                    "confirmed_outage": sc["confirmed_outage"],
                    "cause_match": sc["cause_match"],
                    "ground_truth_ref": sc["ground_truth_ref"],
                    "notes": sc["notes"],
                },
                on_conflict="incident_id",
            ).execute()
        inserted += 1

    print(f"Seeded {inserted} showcase backtest incidents + case files + graded scorecards.")


if __name__ == "__main__":
    main()
