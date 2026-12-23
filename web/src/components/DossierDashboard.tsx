"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  FileSearch,
  Globe2,
  Info,
  Layers,
  Scale,
  Search,
  ShieldAlert,
} from "lucide-react";
import { BlackwireMap } from "./BlackwireMap";
import {
  getSupabaseBrowserClient,
  type CaseFileRow,
  type IncidentRow,
  type ScorecardRow,
} from "@/lib/supabase";

const VERDICT_META: Record<
  string,
  { label: string; badge: string; bar: string }
> = {
  SUBSEA_CABLE_FAULT: {
    label: "Subsea Cable Fault",
    badge: "bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]",
    bar: "bg-[#0284C7]",
  },
  UPSTREAM_TRANSIT_OUTAGE: {
    label: "Upstream Transit",
    badge: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
    bar: "bg-[#D97706]",
  },
  LOCAL_ISP_OR_POWER: {
    label: "Local ISP / Power",
    badge: "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]",
    bar: "bg-[#059669]",
  },
  SUSPECTED_SHUTDOWN: {
    label: "Suspected Shutdown",
    badge: "bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]",
    bar: "bg-[#E11D48]",
  },
  BGP_ROUTE_LEAK_OR_HIJACK: {
    label: "Route Leak / Hijack",
    badge: "bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]",
    bar: "bg-[#7C3AED]",
  },
  INCONCLUSIVE: {
    label: "Inconclusive",
    badge: "bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]",
    bar: "bg-[#64748B]",
  },
};

type TabKey = "overview" | "hypotheses" | "trace";
type FilterKey = "all" | "open" | "resolved" | "graded";

export function DossierDashboard() {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [cases, setCases] = useState<Record<string, CaseFileRow>>({});
  const [scores, setScores] = useState<Record<string, ScorecardRow>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [statusFilter, setStatusFilter] = useState<FilterKey>("all");
  const [searchQuery, setSearchQuery] = useState("");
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
          sb.schema("gold").from("incidents").select("*").order("start_ts", { ascending: false }).limit(50),
          sb.schema("gold").from("case_files").select("*"),
          sb.schema("gold").from("scorecard").select("*"),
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

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (statusFilter !== "all" && inc.status !== statusFilter) return false;
      if (!q) return true;
      const cf = cases[inc.incident_id];
      return (
        inc.title.toLowerCase().includes(q) ||
        (inc.country_iso || "").toLowerCase().includes(q) ||
        inc.entity_id.toLowerCase().includes(q) ||
        (cf?.primary_verdict || "").toLowerCase().includes(q)
      );
    });
  }, [incidents, cases, statusFilter, searchQuery]);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.incident_id === selectedId) || null,
    [incidents, selectedId]
  );
  const selectedCase = selectedIncident ? cases[selectedIncident.incident_id] : null;
  const selectedScore = selectedIncident ? scores[selectedIncident.incident_id] : null;
  const verdictMeta = selectedCase
    ? VERDICT_META[selectedCase.primary_verdict] || VERDICT_META.INCONCLUSIVE
    : VERDICT_META.INCONCLUSIVE;

  const lastUpdated = incidents[0]?.updated_at
    ? new Date(incidents[0].updated_at).toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "UTC",
      }) + " UTC"
    : "No sync yet";

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F8FA] text-[#0F172A]">
      {/* Refined Top Navigation Header */}
      <header className="sticky top-0 z-20 bg-white border-b border-[#E2E6EC] px-5 lg:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 bg-[#0F172A] text-white flex items-center justify-center shrink-0">
            <Globe2 className="w-4 h-4" />
          </div>
          <div className="flex items-baseline gap-2.5 truncate">
            <h1 className="text-[15px] font-bold tracking-[0.14em] uppercase text-[#0F172A]">
              Blackwire
            </h1>
            <span className="text-xs text-[#64748B] hidden sm:inline truncate">
              Internet Outage Forensics
            </span>
          </div>
        </div>

        <div className="flex items-center gap-5 text-xs">
          <div className="flex items-center gap-1.5 tabular-nums">
            <Activity className="w-3.5 h-3.5 text-[#E11D48]" />
            <span className="text-[#64748B] hidden md:inline">Incidents</span>
            <span className="font-semibold font-mono text-[#0F172A]">
              {incidents.length}
            </span>
          </div>
          <div className="flex items-center gap-1.5 tabular-nums">
            <FileSearch className="w-3.5 h-3.5 text-[#0284C7]" />
            <span className="text-[#64748B] hidden md:inline">Case Files</span>
            <span className="font-semibold font-mono text-[#0F172A]">
              {Object.keys(cases).length}
            </span>
          </div>
          <div className="flex items-center gap-1.5 tabular-nums">
            <Scale className="w-3.5 h-3.5 text-[#059669]" />
            <span className="text-[#64748B] hidden md:inline">Graded</span>
            <span className="font-semibold font-mono text-[#0F172A]">
              {Object.keys(scores).length}
            </span>
          </div>
          <div className="hidden lg:flex items-center gap-1.5 text-[#64748B] font-mono text-[11px] border-l border-[#E2E6EC] pl-4">
            <Clock className="w-3.5 h-3.5" />
            <span>{lastUpdated}</span>
          </div>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Left: Light Cartography Canvas */}
        <section className="lg:col-span-7 xl:col-span-8 relative border-b lg:border-b-0 lg:border-r border-[#E2E6EC] min-h-[440px]">
          <BlackwireMap
            incidents={incidents}
            selectedId={selectedId}
            onSelect={(id) => {
              setSelectedId(id);
              setActiveTab("overview");
            }}
          />
        </section>

        {/* Right: Structured Forensic Dossier Sidebar */}
        <aside className="lg:col-span-5 xl:col-span-4 bg-white flex flex-col lg:max-h-[calc(100vh-56px)] overflow-y-auto bw-scroll">
          {/* Search & Filter Toolbar */}
          <div className="p-4 border-b border-[#E2E6EC] space-y-3 bg-[#FCFDFE]">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-mono font-semibold tracking-[0.12em] uppercase text-[#64748B]">
                Incident Queue
              </h2>
              <span className="text-[11px] font-mono text-[#94A3B8]">
                {filteredIncidents.length} shown
              </span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by country, title, or verdict..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-[#E2E6EC] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#0284C7] transition"
              />
            </div>

            <div className="flex items-center gap-1.5">
              {(["all", "open", "resolved", "graded"] as FilterKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`px-2.5 py-1 text-[11px] font-medium capitalize border transition ${
                    statusFilter === key
                      ? "bg-[#0F172A] text-white border-[#0F172A]"
                      : "bg-white text-[#475569] border-[#E2E6EC] hover:border-[#94A3B8]"
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>

            {loading && (
              <p className="text-xs text-[#64748B] py-2">Loading live Supabase records...</p>
            )}
            {error && (
              <div className="flex items-start gap-2 border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs text-[#BE123C]">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="font-mono">{error}</span>
              </div>
            )}
            {!loading && !error && filteredIncidents.length === 0 && (
              <p className="text-xs text-[#64748B] py-2">
                No matching incidents found.
              </p>
            )}

            <div className="space-y-2 max-h-56 overflow-y-auto bw-scroll pr-0.5">
              {filteredIncidents.map((inc) => {
                const cf = cases[inc.incident_id];
                const meta = cf
                  ? VERDICT_META[cf.primary_verdict] || VERDICT_META.INCONCLUSIVE
                  : null;
                const active = inc.incident_id === selectedId;
                return (
                  <button
                    key={inc.incident_id}
                    type="button"
                    onClick={() => {
                      setSelectedId(inc.incident_id);
                      setActiveTab("overview");
                    }}
                    className={`w-full text-left p-3 border transition flex items-start justify-between gap-3 ${
                      active
                        ? "border-[#0284C7] bg-[#F0F9FF]/60 shadow-[inset_3px_0_0_#0284C7]"
                        : "border-[#E2E6EC] bg-white hover:border-[#94A3B8]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono font-semibold px-1.5 py-0.5 bg-[#F1F5F9] text-[#334155] border border-[#E2E6EC]">
                          {inc.country_iso || inc.entity_id}
                        </span>
                        <span className="font-semibold text-[13px] text-[#0F172A] truncate">
                          {inc.title}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-mono text-[#64748B] tabular-nums">
                          SEV {Math.round(inc.severity_score)}
                        </span>
                        <span className="text-[#CBD5E1]">•</span>
                        <span className="font-mono uppercase text-[#64748B]">
                          {inc.status}
                        </span>
                        {meta && (
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 border ${meta.badge}`}
                          >
                            {meta.label}
                          </span>
                        )}
                      </div>
                    </div>
                    <ChevronRight
                      className={`w-4 h-4 shrink-0 mt-1 transition ${
                        active ? "text-[#0284C7]" : "text-[#CBD5E1]"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Case Dossier Panel */}
          {selectedIncident && (
            <div className="p-5 space-y-4 flex-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#64748B]">
                    Case Dossier
                  </p>
                  <h3 className="text-base font-semibold text-[#0F172A] mt-0.5 leading-snug">
                    {selectedIncident.title}
                  </h3>
                  <p className="text-[11px] font-mono text-[#64748B] mt-1">
                    {selectedIncident.entity_type.toUpperCase()} /{" "}
                    {selectedIncident.entity_id} •{" "}
                    {new Date(selectedIncident.start_ts).toLocaleString("en-GB", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: "UTC",
                    })}{" "}
                    UTC
                  </p>
                </div>
                {selectedCase && (
                  <span
                    className={`shrink-0 text-[11px] font-medium px-2.5 py-1 border ${verdictMeta.badge}`}
                  >
                    {verdictMeta.label}
                  </span>
                )}
              </div>

              {selectedCase ? (
                <>
                  {/* Confidence Meter */}
                  <div className="p-3 bg-[#F8FAFC] border border-[#E2E6EC]">
                    <div className="flex justify-between text-[11px] font-mono mb-1.5">
                      <span className="text-[#475569] font-medium">
                        VERDICT CONFIDENCE
                      </span>
                      <span className="text-[#0F172A] font-semibold tabular-nums">
                        {Math.round(selectedCase.confidence * 100)}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#E2E6EC] overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${verdictMeta.bar}`}
                        style={{
                          width: `${Math.round(selectedCase.confidence * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Segmented Dossier Tabs */}
                  <div className="grid grid-cols-3 border border-[#E2E6EC] bg-[#F8FAFC] p-0.5">
                    {(
                      [
                        { id: "overview", label: "Overview", icon: Info },
                        { id: "hypotheses", label: "Hypotheses", icon: Layers },
                        { id: "trace", label: "Tool Trace", icon: Cpu },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setActiveTab(id)}
                        className={`flex items-center justify-center gap-1.5 py-1.5 text-[11px] font-medium transition ${
                          activeTab === id
                            ? "bg-white text-[#0F172A] shadow-sm border border-[#E2E6EC]"
                            : "text-[#64748B] hover:text-[#0F172A]"
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>

                  {activeTab === "overview" && (
                    <div className="space-y-4">
                      <p className="text-[13px] text-[#334155] leading-relaxed">
                        {selectedCase.summary}
                      </p>

                      <div className="border border-[#A7F3D0] bg-[#ECFDF5]/60 p-3.5">
                        <h4 className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#047857] mb-2">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Supporting Evidence
                        </h4>
                        <ul className="space-y-1.5 text-xs text-[#064E3B] leading-relaxed">
                          {(selectedCase.supporting_evidence || []).length > 0 ? (
                            selectedCase.supporting_evidence.map((item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="text-[#059669] mt-0.5">•</span>
                                <span>{item}</span>
                              </li>
                            ))
                          ) : (
                            <li>No supporting clues recorded.</li>
                          )}
                        </ul>
                      </div>

                      <div className="border border-[#FDE68A] bg-[#FFFBEB]/70 p-3.5">
                        <h4 className="flex items-center gap-1.5 text-[11px] font-mono font-semibold uppercase tracking-wider text-[#B45309] mb-2">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Contradicting / Missing Evidence
                        </h4>
                        <ul className="space-y-1.5 text-xs text-[#78350F] leading-relaxed">
                          {(selectedCase.contradicting_evidence || []).length > 0 ? (
                            selectedCase.contradicting_evidence.map((item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="text-[#D97706] mt-0.5">•</span>
                                <span>{item}</span>
                              </li>
                            ))
                          ) : (
                            <li>None logged.</li>
                          )}
                        </ul>
                      </div>
                    </div>
                  )}

                  {activeTab === "hypotheses" && (
                    <div className="space-y-2.5">
                      {(selectedCase.alternative_hypotheses || []).length > 0 ? (
                        selectedCase.alternative_hypotheses.map((alt, idx) => {
                          const am =
                            VERDICT_META[alt.verdict] || VERDICT_META.INCONCLUSIVE;
                          return (
                            <div
                              key={idx}
                              className="p-3 border border-[#E2E6EC] bg-[#F8FAFC] space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span
                                  className={`text-[10px] font-medium px-1.5 py-0.5 border ${am.badge}`}
                                >
                                  {am.label}
                                </span>
                                <span className="text-xs font-mono font-semibold text-[#0F172A] tabular-nums">
                                  {Math.round((alt.likelihood || 0) * 100)}%
                                </span>
                              </div>
                              <p className="text-xs text-[#475569] leading-relaxed">
                                {alt.reason}
                              </p>
                            </div>
                          );
                        })
                      ) : (
                        <p className="text-xs text-[#64748B]">
                          No alternative hypotheses recorded.
                        </p>
                      )}
                    </div>
                  )}

                  {activeTab === "trace" && (
                    <div className="space-y-2">
                      {(selectedCase.trace_json || []).length > 0 ? (
                        selectedCase.trace_json.map((step, idx) => (
                          <div
                            key={idx}
                            className="border border-[#E2E6EC] bg-[#F8FAFC]"
                          >
                            <div className="px-3 py-1.5 border-b border-[#E2E6EC] flex items-center justify-between bg-white">
                              <span className="text-[11px] font-mono font-semibold text-[#0F172A]">
                                {idx + 1}. {step.tool}
                              </span>
                            </div>
                            <pre className="p-2.5 text-[10px] font-mono text-[#334155] overflow-x-auto max-h-36">
                              {JSON.stringify(step.result, null, 2)}
                            </pre>
                          </div>
                        ))
                      ) : (
                        <p className="text-xs text-[#64748B]">
                          No tool trace saved.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Footer Metadata */}
                  <div className="border-t border-[#E2E6EC] pt-3 flex items-center justify-between text-[11px] font-mono text-[#64748B]">
                    <span>TOOLS CALLED: {selectedCase.tool_calls_used}</span>
                    <span
                      className={
                        selectedScore
                          ? "text-[#047857] font-semibold"
                          : "text-[#64748B]"
                      }
                    >
                      GRADE:{" "}
                      {selectedScore
                        ? selectedScore.cause_match.toUpperCase()
                        : "PENDING 48H"}
                    </span>
                  </div>
                </>
              ) : (
                <div className="border border-[#E2E6EC] bg-[#F8FAFC] p-4 text-xs text-[#64748B]">
                  No case file generated yet for this incident. Run{" "}
                  <code className="font-mono text-[#0F172A]">
                    POST /agent/investigate
                  </code>{" "}
                  from your local worker to populate it.
                </div>
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
