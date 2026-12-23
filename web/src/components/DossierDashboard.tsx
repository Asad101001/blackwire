"use client";

import { useEffect, useMemo, useState } from "react";
import { BlackwireMap } from "./BlackwireMap";
import {
  getSupabaseBrowserClient,
  type CaseFileRow,
  type IncidentRow,
  type ScorecardRow,
} from "@/lib/supabase";

const VERDICT_STYLE: Record<string, string> = {
  SUBSEA_CABLE_FAULT: "bg-sky-500/20 text-sky-300 border-sky-400/50",
  UPSTREAM_TRANSIT_OUTAGE: "bg-amber-500/20 text-amber-300 border-amber-400/50",
  LOCAL_ISP_OR_POWER: "bg-lime-500/20 text-lime-300 border-lime-400/50",
  SUSPECTED_SHUTDOWN: "bg-rose-500/20 text-rose-300 border-rose-400/50",
  BGP_ROUTE_LEAK_OR_HIJACK: "bg-purple-500/20 text-purple-300 border-purple-400/50",
  INCONCLUSIVE: "bg-slate-600/30 text-slate-200 border-slate-400/40",
};

export function DossierDashboard() {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [cases, setCases] = useState<Record<string, CaseFileRow>>({});
  const [scores, setScores] = useState<Record<string, ScorecardRow>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const sb = getSupabaseBrowserClient();
      if (!sb) {
        setError("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY.");
        setLoading(false);
        return;
      }

      try {
        const [incRes, caseRes, scoreRes] = await Promise.all([
          sb.schema("gold").table("incidents").select("*").order("start_ts", { ascending: false }).limit(50),
          sb.schema("gold").table("case_files").select("*"),
          sb.schema("gold").table("scorecard").select("*"),
        ]);

        if (incRes.error) throw incRes.error;
        const incList = (incRes.data || []) as IncidentRow[];
        setIncidents(incList);
        if (incList.length > 0) setSelectedId(incList[0].incident_id);

        const caseMap: Record<string, CaseFileRow> = {};
        for (const c of (caseRes.data || []) as CaseFileRow[]) {
          caseMap[c.incident_id] = c;
        }
        setCases(caseMap);

        const scoreMap: Record<string, ScorecardRow> = {};
        for (const s of (scoreRes.data || []) as ScorecardRow[]) {
          scoreMap[s.incident_id] = s;
        }
        setScores(scoreMap);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load Supabase gold views.");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.incident_id === selectedId) || null,
    [incidents, selectedId]
  );
  const selectedCase = selectedIncident ? cases[selectedIncident.incident_id] : null;
  const selectedScore = selectedIncident ? scores[selectedIncident.incident_id] : null;

  const lastUpdated = incidents[0]?.updated_at
    ? new Date(incidents[0].updated_at).toUTCString()
    : "No sync yet";

  return (
    <div className="min-h-screen flex flex-col bg-[#070b14] text-slate-100">
      <header className="border-b border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-4 bg-[#0a101d]">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 bg-sky-400" />
          <h1 className="text-lg font-bold tracking-[0.18em] uppercase">Blackwire</h1>
          <span className="text-xs font-mono text-slate-400 hidden sm:inline">
            Internet Outage Forensics
          </span>
        </div>

        <div className="flex items-center gap-6 text-xs font-mono">
          <div>
            <span className="text-slate-500 mr-1.5">INCIDENTS</span>
            <span className="text-slate-100 font-semibold">{incidents.length}</span>
          </div>
          <div>
            <span className="text-slate-500 mr-1.5">CASE FILES</span>
            <span className="text-sky-300 font-semibold">{Object.keys(cases).length}</span>
          </div>
          <div>
            <span className="text-slate-500 mr-1.5">GRADED</span>
            <span className="text-emerald-300 font-semibold">{Object.keys(scores).length}</span>
          </div>
          <div className="hidden md:block text-slate-400 border-l border-slate-800 pl-4">
            {lastUpdated}
          </div>
        </div>
      </header>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        <section className="lg:col-span-8 relative border-b lg:border-b-0 lg:border-r border-slate-800 min-h-[420px]">
          <BlackwireMap
            incidents={incidents}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
          <div className="absolute top-3 left-3 bg-[#0a101d]/90 border border-slate-700 px-3 py-1.5 text-[11px] font-mono text-slate-300">
            Subsea cables: TeleGeography live overlay • Incidents: Supabase gold.*
          </div>
        </section>

        <aside className="lg:col-span-4 bg-[#0d1424] flex flex-col max-h-[calc(100vh-57px)] overflow-y-auto">
          <div className="p-4 border-b border-slate-800">
            <h2 className="text-xs font-mono tracking-widest uppercase text-slate-400 mb-3">
              Incident Queue
            </h2>
            {loading && <p className="text-sm text-slate-400">Loading live gold tables...</p>}
            {error && (
              <div className="border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 font-mono">
                {error}
              </div>
            )}
            {!loading && !error && incidents.length === 0 && (
              <p className="text-sm text-slate-400">No incidents recorded yet.</p>
            )}
            <div className="space-y-2">
              {incidents.map((inc) => {
                const cf = cases[inc.incident_id];
                const active = inc.incident_id === selectedId;
                return (
                  <button
                    key={inc.incident_id}
                    onClick={() => setSelectedId(inc.incident_id)}
                    className={`w-full text-left p-3 border transition ${
                      active
                        ? "border-sky-400 bg-sky-500/10"
                        : "border-slate-800 bg-[#0a101d] hover:border-slate-600"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm truncate">{inc.title}</span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {inc.country_iso || inc.entity_id}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono">
                      <span className="text-slate-400">
                        SEV {Math.round(inc.severity_score)} • {inc.status.toUpperCase()}
                      </span>
                      {cf && (
                        <span className="text-sky-300">{cf.primary_verdict}</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {selectedIncident && (
            <div className="p-4 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-mono text-slate-400 uppercase tracking-wider">
                    Case Dossier
                  </p>
                  <h3 className="text-base font-bold mt-0.5">{selectedIncident.title}</h3>
                </div>
                {selectedCase && (
                  <span
                    className={`text-[10px] font-mono px-2 py-1 border ${
                      VERDICT_STYLE[selectedCase.primary_verdict] ||
                      VERDICT_STYLE.INCONCLUSIVE
                    }`}
                  >
                    {selectedCase.primary_verdict}
                  </span>
                )}
              </div>

              {selectedCase ? (
                <>
                  <div>
                    <div className="flex justify-between text-xs font-mono text-slate-400 mb-1">
                      <span>CONFIDENCE</span>
                      <span>{Math.round(selectedCase.confidence * 100)}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800">
                      <div
                        className="h-full bg-sky-400"
                        style={{ width: `${Math.round(selectedCase.confidence * 100)}%` }}
                      />
                    </div>
                  </div>

                  <p className="text-sm text-slate-200 leading-relaxed">
                    {selectedCase.summary}
                  </p>

                  <div>
                    <h4 className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 mb-1.5">
                      Supporting Evidence
                    </h4>
                    <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                      {(selectedCase.supporting_evidence || []).map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>

                  <div>
                    <h4 className="text-[11px] font-mono uppercase tracking-wider text-rose-400 mb-1.5">
                      Contradicting / Missing Evidence
                    </h4>
                    <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                      {(selectedCase.contradicting_evidence || []).length > 0 ? (
                        selectedCase.contradicting_evidence.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))
                      ) : (
                        <li>None logged.</li>
                      )}
                    </ul>
                  </div>

                  <div className="border-t border-slate-800 pt-3 flex items-center justify-between text-[11px] font-mono text-slate-400">
                    <span>TOOL CALLS: {selectedCase.tool_calls_used}</span>
                    <span>
                      GRADE: {selectedScore ? selectedScore.cause_match.toUpperCase() : "PENDING 48H"}
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-xs font-mono text-slate-400">
                  No case file generated yet. Call POST /agent/investigate on this incident ID.
                </p>
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
