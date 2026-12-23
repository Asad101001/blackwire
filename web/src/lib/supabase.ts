import { createClient } from "@supabase/supabase-js";

export interface IncidentRow {
  incident_id: string;
  entity_type: string;
  entity_id: string;
  country_iso: string | null;
  title: string;
  start_ts: string;
  end_ts: string | null;
  severity_score: number;
  corroborated_signals: string[];
  status: string;
  is_backtest: boolean;
  updated_at: string;
}

export interface CaseFileRow {
  case_id: string;
  incident_id: string;
  primary_verdict: string;
  confidence: number;
  alternative_hypotheses: Array<{ verdict: string; likelihood: number; reason: string }>;
  supporting_evidence: string[];
  contradicting_evidence: string[];
  summary: string;
  tool_calls_used: number;
  trace_json: Array<{ tool: string; result: unknown }>;
  created_at: string;
}

export interface ScorecardRow {
  incident_id: string;
  confirmed_outage: string;
  cause_match: string;
  notes: string | null;
  graded_at: string;
}

export function getSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!url || !anonKey) {
    return null;
  }
  return createClient(url, anonKey);
}
