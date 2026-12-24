# Forensic Agent Specification (`v0.4.0`)

## 1. Design Principles

- **Deterministic first:** Detection runs with **0 LLM calls**. Investigation runs only on corroborated incidents.
- **Strictly bounded:** Maximum **5 read-only tool calls** and **1 synthesis pass** per incident (daily cap controlled by `AGENT_DAILY_CAP`, default `10`).
- **Safe fallback:** When `LLM_API_KEY` is blank or the LLM fails, `synthesize_deterministic_verdict` produces a reproducible fault-tree verdict.
- **Honest uncertainty:** `INCONCLUSIVE` is preferred over forced attribution when evidence is weak or feeds are unavailable.

## 2. Read-Only Tool Inventory

Implemented in `worker/app/tools.py` and exposed under `POST /tools/*`:

| Tool | Inputs | Returns |
| :--- | :--- | :--- |
| `get_asn_blast_radius` | `asn`, `start_ts`, `end_ts` | Upstream provider count/info from RIPEstat |
| `get_country_cable_risk` | `country_iso` | Landing-point count & `single_point_of_failure` flag |
| `check_seismic_and_storm_hits` | `country_iso`, `start_ts`, `end_ts` | Nearby M4.5+ USGS quakes and feed `status` |
| `check_cross_border_correlation` | `country_iso`, `start_ts`, `end_ts` | Neighboring countries checked and correlated events |
| `search_recent_news` | `entity_name`, `start_ts`, `end_ts` | Secondary/unverified GDELT headline clues |

## 3. Deterministic Fallback Rules (`v0.4.0`)

| Condition | Verdict | Confidence |
| :--- | :--- | :--- |
| Quake hits > 0 **and** correlated neighbors **and** coastal cable presence | `SUBSEA_CABLE_FAULT` | `0.72` |
| ASN incident with `upstream_count <= 2` | `UPSTREAM_TRANSIT_OUTAGE` | `0.61` |
| `>= 2` correlated neighbors **and** `single_point_of_failure = true` | `SUBSEA_CABLE_FAULT` | `0.64` |
| Seismic feed ok, 0 quakes, neighbors checked & clear | `LOCAL_ISP_OR_POWER` | `0.45` |
| Anything else (including unavailable seismic feed) | `INCONCLUSIVE` | `0.35` |

## 4. Incident Lifecycle

- **`open`** — Newly corroborated outage. Investigating does **not** close the incident.
- **`resolved`** — Marked resolved by `run_poll_cycle` once signals recover across healthy buckets.
- **`graded`** — Marked graded only after `grade_incident` succeeds against a `resolved` incident older than 48 hours. If the external check throws an error, grading is deferred.

## 5. Output Contract (`gold.case_files`)

Stores `primary_verdict`, `confidence` (`0.0–1.0`), `alternative_hypotheses`, `supporting_evidence`, `contradicting_evidence`, `summary`, `tool_calls_used`, and full `trace_json`.
