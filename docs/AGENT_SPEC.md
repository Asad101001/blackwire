# Forensic Agent Specification

## 1. Design Principles

- **Deterministic first:** The agent never runs raw detection. It investigates only corroborated incidents pushed by n8n.
- **Strictly bounded:** Maximum **5 tool calls** and **1 final synthesis pass** per incident.
- **Evidence over eloquence:** Every claim must cite a tool output or numeric reading returned during the session.
- **Honest uncertainty:** Returning `INCONCLUSIVE` is explicitly preferred over guessing when signals conflict.

## 2. Tool Inventory (Read-Only)

All 5 tools are exposed locally by the FastAPI worker (`POST /tools/<name>`):

| Tool | Inputs | Returns |
| :--- | :--- | :--- |
| `get_asn_blast_radius` | `asn`, `start_ts`, `end_ts` | `%` prefixes withdrawn, upstream provider status, sibling ASNs failing |
| `get_country_cable_risk` | `country_iso` | Active cable count, cable names, `single_point_of_failure` boolean |
| `check_seismic_and_storm_hits` | `country_iso`, `start_ts`, `end_ts` | Nearby M4.5+ quakes within 300 km of landing stations (`-6h` to `+1h`) |
| `check_cross_border_correlation` | `country_iso`, `start_ts`, `end_ts` | Neighboring countries sharing a cable that dipped within +/- 15 min |
| `search_recent_news` | `entity_name`, `start_ts`, `end_ts` | Up to 5 GDELT headline snippets (marked secondary/unverified) |

## 3. Verdict Taxonomy

| Verdict | Typical Evidence Signature |
| :--- | :--- |
| `SUBSEA_CABLE_FAULT` | Multi-country or coastal corridor drop, low cable redundancy, optional nearby seismic event, domestic peers intact |
| `UPSTREAM_TRANSIT_OUTAGE` | >= 3 unrelated ASNs drop together while sharing a common upstream provider |
| `LOCAL_ISP_OR_POWER` | Isolated ASN drop; competing ASNs in the same country remain healthy |
| `SUSPECTED_SHUTDOWN` | Abrupt synchronized country-wide drop across independent carriers with zero seismic/cable clues |
| `BGP_ROUTE_LEAK_OR_HIJACK` | Sudden anomalous origin-ASN shift rather than pure route withdrawal |
| `INCONCLUSIVE` | Conflicting, missing, or insufficient corroborating evidence |

## 4. Strict Output JSON Contract

```json
{
  "incident_id": "uuid",
  "primary_verdict": "SUBSEA_CABLE_FAULT",
  "confidence": 0.72,
  "alternative_hypotheses": [
    { "verdict": "UPSTREAM_TRANSIT_OUTAGE", "likelihood": 0.20, "reason": "Partial overlap on transit AS..." }
  ],
  "supporting_evidence": [
    "2 neighboring countries sharing the same subsea corridor dipped within 10 minutes",
    "Country has only 2 active landing cables (single_point_of_failure = true)"
  ],
  "contradicting_evidence": [
    "No M4.5+ seismic activity detected within 300 km during window"
  ],
  "summary": "Short 2-3 sentence plain-English forensic briefing grounded strictly in tool outputs.",
  "tool_calls_used": 4
}
```

## 5. Guardrails & Daily Cap

- Hard cap of **10 agent investigations per UTC day** enforced in n8n / worker config.
- Priority queue orders pending incidents by `severity_score DESC`.
- Reject and fall back to `INCONCLUSIVE` if the model outputs invalid JSON after 1 schema-repair retry.
- Store the complete tool call transcript in `gold.case_files.trace_json` for debugging and auditability.
