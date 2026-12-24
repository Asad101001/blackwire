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
  RefreshCw,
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

const COUNTRY_NAMES: Record<string, string> = {
  PK: "Pakistan",
  IN: "India",
  EG: "Egypt",
  SD: "Sudan",
  IR: "Iran",
  NG: "Nigeria",
  GH: "Ghana",
  ZA: "South Africa",
  KE: "Kenya",
  TO: "Tonga",
  VN: "Vietnam",
  ID: "Indonesia",
  BD: "Bangladesh",
  LB: "Lebanon",
  YE: "Yemen",
};

const VERDICT_META: Record<
  string,
  { label: string; plain: string; badge: string; bar: string }
> = {
  SUBSEA_CABLE_FAULT: {
    label: "Undersea Cable Fault",
    plain: "Likely damage or disruption on an undersea fiber line.",
    badge: "bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]",
    bar: "bg-[#0284C7]",
  },
  UPSTREAM_TRANSIT_OUTAGE: {
    label: "Major Provider Issue",
    plain: "A shared wholesale provider carrying traffic for several networks failed.",
    badge: "bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]",
    bar: "bg-[#D97706]",
  },
  LOCAL_ISP_OR_POWER: {
    label: "Local ISP / Power",
    plain: "An isolated local carrier or power outage; other networks stayed online.",
    badge: "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]",
    bar: "bg-[#059669]",
  },
  SUSPECTED_SHUTDOWN: {
    label: "Suspected Shutdown",
    plain: "Multiple independent carriers dropped together without a natural disaster.",
    badge: "bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]",
    bar: "bg-[#E11D48]",
  },
  BGP_ROUTE_LEAK_OR_HIJACK: {
    label: "Routing Misconfiguration",
    plain: "Internet traffic paths shifted abruptly instead of simply dropping off.",
    badge: "bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]",
    bar: "bg-[#7C3AED]",
  },
  INCONCLUSIVE: {
    label: "Not Enough Proof",
    plain: "Signals were mixed or incomplete, so Blackwire refused to guess.",
    badge: "bg-[#F8FAFC] text-[#475569] border-[#CBD5E1]",
    bar: "bg-[#64748B]",
  },
};

function severityLabel(score: number): { text: string; cls: string } {
  if (score >= 80) return { text: "Critical", cls: "text-[#BE123C] bg-[#FFF1F2] border-[#FECDD3]" };
  if (score >= 60) return { text: "Major", cls: "text-[#B45309] bg-[#FFFBEB] border-[#FDE68A]" };
  return { text: "Moderate", cls: "text-[#475569] bg-[#F8FAFC] border-[#E2E8F0]" };
}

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

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    const sb = getSupabaseBrowserClient();
    if (!sb) {
      setError("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      setLoading(false);
      return;
    }

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Timed out loading live outage data (10s).")), 10000)
    );

    try {
      const [incRes, caseRes, scoreRes] = await Promise.race([
        Promise.all([
          sb.schema("gold").from("incidents").select("*").order("start_ts", { ascending: false }).limit(50),
          sb.schema("gold").from("case_files").select("*"),
          sb.schema("gold").from("scorecard").select("*"),
        ]),
        timeoutPromise,
      ]);

      if (incRes.error) throw incRes.error;
      const incList = (incRes.data || []) as IncidentRow[];
      setIncidents(incList);
      if (incList.length > 0) setSelectedId((prev) => prev || incList[0].incident_id);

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
      setError(err instanceof Error ? err.message : "Failed to load outage records.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const fromLink = window.location.hash.slice(1);
    if (fromLink) setSelectedId(fromLink);
    loadData();
    const timer = setInterval(() => loadData(true), 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedId) window.history.replaceState(null, "", `#${selectedId}`);
  }, [selectedId]);

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (statusFilter !== "all" && inc.status !== statusFilter) return false;
      if (!q) return true;
      const cf = cases[inc.incident_id];
      const countryName = COUNTRY_NAMES[(inc.country_iso || "").toUpperCase()] || "";
      const verdictLabel = cf ? VERDICT_META[cf.primary_verdict]?.label || "" : "";
      return (
        inc.title.toLowerCase().includes(q) ||
        countryName.toLowerCase().includes(q) ||
        (inc.country_iso || "").toLowerCase().includes(q) ||
        verdictLabel.toLowerCase().includes(q)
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

  const selectedCountry = selectedIncident
    ? COUNTRY_NAMES[(selectedIncident.country_iso || selectedIncident.entity_id).toUpperCase()] ||
      selectedIncident.country_iso ||
      selectedIncident.entity_id
    : "";

  const real = incidents.filter((i) => !i.is_backtest);
  const openNow = real.filter((i) => i.status === "open");
  const judged = real
    .map((i) => scores[i.incident_id])
    .filter((s) => s && (s.cause_match === "match" || s.cause_match === "mismatch"));
  const gradedCount = judged.length;
  const verifiedMatches = judged.filter((s) => s.cause_match === "match").length;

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
      {/* Clean Top Bar */}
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
              Explaining why the internet goes down
            </span>
          </div>
        </div>

        <div className="flex items-center gap-5 text-xs">
          <div className="flex items-center gap-1.5 tabular-nums">
            <Activity className="w-3.5 h-3.5 text-[#E11D48]" />
            <span className="text-[#64748B] hidden md:inline">Outages</span>
            <span className="font-semibold font-mono text-[#0F172A]">{real.length}</span>
          </div>
          <div className="flex items-center gap-1.5 tabular-nums">
            <FileSearch className="w-3.5 h-3.5 text-[#0284C7]" />
            <span className="text-[#64748B] hidden md:inline">Investigated</span>
            <span className="font-semibold font-mono text-[#0F172A]">
              {real.filter((i) => cases[i.incident_id]).length}
            </span>
          </div>
          <div className="flex items-center gap-1.5 tabular-nums">
            <Scale className="w-3.5 h-3.5 text-[#059669]" />
            <span className="text-[#64748B] hidden md:inline">Checked</span>
            <span className="font-semibold font-mono text-[#0F172A]">
              {gradedCount > 0 ? `${verifiedMatches}/${gradedCount}` : "0"}
            </span>
          </div>
          <div className="hidden lg:flex items-center gap-1.5 text-[#64748B] font-mono text-[11px] border-l border-[#E2E6EC] pl-4">
            <Clock className="w-3.5 h-3.5" />
            <span>{lastUpdated}</span>
          </div>
        </div>
      </header>

      {!loading && !error && (
        <p role="status" className="px-5 py-2 text-xs border-b border-[#E2E6EC] bg-white">
          {openNow.length
            ? `${openNow.length} live disruption(s) detected.`
            : "No live disruptions recorded."}
          {incidents.length > real.length && " Entries marked Simulated are demo data, not real events."}
        </p>
      )}

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 min-h-0">
        {/* Map Canvas */}
        <section className="lg:col-span-7 xl:col-span-8 relative border-b lg:border-b-0 lg:border-r border-[#E2E6EC] min-h-[440px]">
          <BlackwireMap
            incidents={filteredIncidents}
            selectedId={selectedId}
            onSelect={(id) => {
              setSelectedId(id);
              setActiveTab("overview");
            }}
          />
        </section>

        {/* Human-First Case Sidebar */}
        <aside className="lg:col-span-5 xl:col-span-4 bg-white flex flex-col lg:max-h-[calc(100vh-56px)] overflow-y-auto bw-scroll">
          {/* Incident List */}
          <div className="p-4 border-b border-[#E2E6EC] space-y-3 bg-[#FCFDFE]">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[#0F172A]">
                Recent Disruptions
              </h2>
              <span className="text-[11px] text-[#64748B]">
                {filteredIncidents.length} events
              </span>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search country or cause..."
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
                  {key === "graded" ? "Verified" : key}
                </button>
              ))}
            </div>

            {loading && <p className="text-xs text-[#64748B] py-2">Loading outage reports...</p>}
            {error && (
              <div className="border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs text-[#BE123C] space-y-2">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadData()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-[#FECDD3] text-[#BE123C] font-medium hover:bg-[#FFE4E6] transition"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </button>
              </div>
            )}
            {!loading && !error && filteredIncidents.length === 0 && (
              <div className="flex items-center justify-between text-xs text-[#64748B] py-2">
                <span>No events match that filter.</span>
                {(statusFilter !== "all" || searchQuery.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      setStatusFilter("all");
                      setSearchQuery("");
                    }}
                    className="text-[#0284C7] font-medium hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
            )}

            <div className="space-y-2 max-h-60 overflow-y-auto bw-scroll pr-0.5">
              {filteredIncidents.map((inc) => {
                const cf = cases[inc.incident_id];
                const meta = cf
                  ? VERDICT_META[cf.primary_verdict] || VERDICT_META.INCONCLUSIVE
                  : null;
                const sev = severityLabel(inc.severity_score);
                const country =
                  COUNTRY_NAMES[(inc.country_iso || inc.entity_id).toUpperCase()] ||
                  inc.country_iso ||
                  inc.entity_id;
                const active = inc.incident_id === selectedId;
                return (
                  <button
                    key={inc.incident_id}
                    type="button"
                    onClick={() => {
                      setSelectedId(inc.incident_id);
                      setActiveTab("overview");
                    }}
                    className={`w-full text-left p-3 border transition flex items-start justify-between gap-2 ${
                      active
                        ? "border-[#0284C7] bg-[#F0F9FF]/70 shadow-[inset_3px_0_0_#0284C7]"
                        : "border-[#E2E6EC] bg-white hover:border-[#94A3B8]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[13px] text-[#0F172A] truncate">
                          {country}
                        </span>
                        <span className={`text-[10px] font-medium px-1.5 py-0.5 border ${sev.cls}`}>
                          {sev.text}
                        </span>
                        {inc.is_backtest && (
                          <span className="text-[10px] text-[#64748B] border border-[#E2E6EC] px-1.5 py-0.5 bg-[#F8FAFC]">
                            Simulated
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#475569] mt-0.5 truncate">{inc.title}</p>
                      {meta && (
                        <div className="mt-1.5">
                          <span className={`text-[10px] font-medium px-1.5 py-0.5 border ${meta.badge}`}>
                            {meta.label}
                          </span>
                        </div>
                      )}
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

          {/* Case Story Panel */}
          {selectedIncident && (
            <div className="p-5 space-y-4 flex-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#0284C7] uppercase tracking-wider">
                      {selectedCountry}
                    </span>
                    {selectedIncident.is_backtest && (
                      <span className="text-[10px] text-[#64748B] border border-[#E2E6EC] px-1.5 py-0.5 bg-[#F8FAFC]">
                        Simulated
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-[#0F172A] mt-0.5 leading-snug">
                    {selectedIncident.title}
                  </h3>
                  <p className="text-[11px] text-[#64748B] mt-1">
                    Detected{" "}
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
              </div>

              {selectedCase ? (
                <>
                  {/* Plain-English Verdict Card */}
                  <div className={`p-3.5 border ${verdictMeta.badge}`}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold uppercase tracking-wide">
                        {verdictMeta.label}
                      </span>
                      <span className="text-xs font-mono font-semibold tabular-nums">
                        {Math.round(selectedCase.confidence * 100)}% confident
                      </span>
                    </div>
                    <p className="text-xs opacity-90 leading-relaxed mb-2.5">
                      {verdictMeta.plain}
                    </p>
                    <div className="w-full h-1.5 bg-white/70 overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${verdictMeta.bar}`}
                        style={{ width: `${Math.round(selectedCase.confidence * 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Tabs: Plain-English first, Technical Trace tucked neatly inside */}
                  <div className="grid grid-cols-3 border border-[#E2E6EC] bg-[#F8FAFC] p-0.5">
                    {(
                      [
                        { id: "overview", label: "Summary", icon: Info },
                        { id: "hypotheses", label: "Other Causes", icon: Layers },
                        { id: "trace", label: "Tech Trace", icon: Cpu },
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
                      <div>
                        <h4 className="text-xs font-semibold text-[#0F172A] mb-1">
                          What happened
                        </h4>
                        <p className="text-[13px] text-[#334155] leading-relaxed">
                          {selectedCase.summary}
                        </p>
                      </div>

                      <div className="border border-[#A7F3D0] bg-[#ECFDF5]/60 p-3.5">
                        <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#047857] mb-2">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Why we think so
                        </h4>
                        <ul className="space-y-1.5 text-xs text-[#064E3B] leading-relaxed">
                          {(selectedCase.supporting_evidence || []).map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="text-[#059669] mt-0.5">•</span>
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="border border-[#FDE68A] bg-[#FFFBEB]/70 p-3.5">
                        <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#B45309] mb-2">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          What we aren&apos;t sure about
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
                            <li>No conflicting signals logged yet.</li>
                          )}
                        </ul>
                      </div>
                    </div>
                  )}

                  {activeTab === "hypotheses" && (
                    <div className="space-y-2.5">
                      {(selectedCase.alternative_hypotheses || []).map((alt, idx) => {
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
                      })}
                    </div>
                  )}

                  {activeTab === "trace" && (
                    <div className="space-y-2">
                      {(selectedCase.trace_json || []).map((step, idx) => (
                        <div key={idx} className="border border-[#E2E6EC] bg-[#F8FAFC]">
                          <div className="px-3 py-1.5 border-b border-[#E2E6EC] bg-white">
                            <span className="text-[11px] font-mono font-semibold text-[#0F172A]">
                              {idx + 1}. {step.tool}
                            </span>
                          </div>
                          <pre className="p-2.5 text-[10px] font-mono text-[#334155] overflow-x-auto max-h-36">
                            {JSON.stringify(step.result, null, 2)}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="border-t border-[#E2E6EC] pt-3 flex items-center justify-between text-[11px] text-[#64748B]">
                    <span>Checks run: {selectedCase.tool_calls_used}</span>
                    <span
                      className={
                        selectedScore
                          ? "text-[#047857] font-semibold"
                          : "text-[#64748B]"
                      }
                    >
                      48h Check:{" "}
                      {selectedScore
                        ? selectedScore.cause_match === "match"
                          ? "Confirmed Match"
                          : selectedScore.cause_match === "partial"
                          ? "Partially Confirmed"
                          : "Unverified"
                        : "Pending"}
                    </span>
                  </div>
                </>
              ) : (
                <div className="border border-[#E2E6EC] bg-[#F8FAFC] p-4 text-xs text-[#64748B]">
                  Investigation pending for this event.
                </div>
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
