"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Copy,
  Cpu,
  Eye,
  EyeOff,
  FileSearch,
  FileText,
  Globe2,
  Info,
  Layers,
  List,
  Map as MapIcon,
  RefreshCw,
  Scale,
  Search,
  ShieldAlert,
  Timer,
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

const WATCHLIST_COUNTRIES = ["PK", "EG", "SD", "NG", "IR", "TO", "VN", "LB"];

const VERDICT_META: Record<
  string,
  { label: string; plain: string; badge: string; bar: string; surface: string; ink: string }
> = {
  SUBSEA_CABLE_FAULT: {
    label: "Undersea Cable Fault",
    plain: "Likely damage or disruption on an undersea fiber corridor.",
    badge: "bg-sky-50/85 text-sky-800 border-sky-200/90",
    bar: "bg-sky-600",
    surface: "bg-sky-50/60 border-sky-200/80 backdrop-blur-xl",
    ink: "text-sky-900",
  },
  UPSTREAM_TRANSIT_OUTAGE: {
    label: "Major Provider Issue",
    plain: "A shared wholesale provider carrying traffic for several networks failed.",
    badge: "bg-amber-50/85 text-amber-800 border-amber-200/90",
    bar: "bg-amber-500",
    surface: "bg-amber-50/60 border-amber-200/80 backdrop-blur-xl",
    ink: "text-amber-900",
  },
  LOCAL_ISP_OR_POWER: {
    label: "Local ISP / Power",
    plain: "An isolated local carrier or power outage; neighboring countries stayed clear.",
    badge: "bg-emerald-50/85 text-emerald-800 border-emerald-200/90",
    bar: "bg-emerald-600",
    surface: "bg-emerald-50/60 border-emerald-200/80 backdrop-blur-xl",
    ink: "text-emerald-900",
  },
  SUSPECTED_SHUTDOWN: {
    label: "Suspected Shutdown",
    plain: "Multiple independent carriers dropped together without a natural disaster.",
    badge: "bg-rose-50/85 text-rose-800 border-rose-200/90",
    bar: "bg-rose-600",
    surface: "bg-rose-50/60 border-rose-200/80 backdrop-blur-xl",
    ink: "text-rose-900",
  },
  BGP_ROUTE_LEAK_OR_HIJACK: {
    label: "Routing Misconfiguration",
    plain: "Internet traffic paths shifted abruptly instead of simply dropping off.",
    badge: "bg-violet-50/85 text-violet-800 border-violet-200/90",
    bar: "bg-violet-600",
    surface: "bg-violet-50/60 border-violet-200/80 backdrop-blur-xl",
    ink: "text-violet-900",
  },
  INCONCLUSIVE: {
    label: "Not Enough Proof",
    plain: "Signals were mixed or incomplete, so Blackwire refused to guess.",
    badge: "bg-slate-100/85 text-slate-700 border-slate-200/90",
    bar: "bg-slate-500",
    surface: "bg-slate-50/70 border-slate-200/80 backdrop-blur-xl",
    ink: "text-slate-900",
  },
};

function severityMeta(score: number): { text: string; cls: string; dot: string } {
  if (score >= 80) {
    return {
      text: "Critical",
      cls: "text-rose-700 bg-rose-50/85 border-rose-200/90",
      dot: "bg-rose-500",
    };
  }
  if (score >= 60) {
    return {
      text: "Major",
      cls: "text-amber-700 bg-amber-50/85 border-amber-200/90",
      dot: "bg-amber-500",
    };
  }
  return {
    text: "Moderate",
    cls: "text-slate-600 bg-slate-50/85 border-slate-200/90",
    dot: "bg-slate-400",
  };
}

function formatUtc(ts: string): string {
  return (
    new Date(ts).toLocaleString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "UTC",
    }) + " UTC"
  );
}

function formatShortUtc(ts: string): string {
  return new Date(ts).toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

function formatDuration(startTs: string, endTs: string | null): string {
  const start = new Date(startTs).getTime();
  const end = endTs ? new Date(endTs).getTime() : Date.now();
  const mins = Math.max(1, Math.round((end - start) / 60000));
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hrs < 24) return rem ? `${hrs}h ${rem}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

type TabKey = "overview" | "hypotheses" | "trace";
type FilterKey = "all" | "open" | "resolved" | "graded";
type MobileView = "map" | "feed" | "dossier";

export function DossierDashboard() {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [cases, setCases] = useState<Record<string, CaseFileRow>>({});
  const [scores, setScores] = useState<Record<string, ScorecardRow>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [statusFilter, setStatusFilter] = useState<FilterKey>("all");
  const [mobileView, setMobileView] = useState<MobileView>("map");
  const [showSimulated, setShowSimulated] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<number, boolean>>({});

  const loadData = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);

    const sb = getSupabaseBrowserClient();
    if (!sb) {
      setError("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      setLoading(false);
      setRefreshing(false);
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
      if (incList.length > 0) {
        setSelectedId((prev) =>
          prev && incList.some((i) => i.incident_id === prev) ? prev : incList[0].incident_id
        );
      }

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
      setRefreshing(false);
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
    if (selectedId) {
      window.history.replaceState(null, "", `#${selectedId}`);
      setExpandedTraces({});
    }
  }, [selectedId]);

  const realIncidents = useMemo(
    () => incidents.filter((i) => !i.is_backtest),
    [incidents]
  );

  const openRealCountries = useMemo(() => {
    const set = new Set<string>();
    for (const inc of realIncidents) {
      if (inc.status === "open") {
        set.add((inc.country_iso || inc.entity_id).toUpperCase());
      }
    }
    return set;
  }, [realIncidents]);

  const filteredIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (!showSimulated && inc.is_backtest) return false;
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
  }, [incidents, cases, statusFilter, searchQuery, showSimulated]);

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

  const openNow = realIncidents.filter((i) => i.status === "open");
  const judged = realIncidents
    .map((i) => scores[i.incident_id])
    .filter((s) => s && (s.cause_match === "match" || s.cause_match === "mismatch"));
  const gradedCount = judged.length;
  const verifiedMatches = judged.filter((s) => s.cause_match === "match").length;

  const latestRealTs = realIncidents[0]?.updated_at || null;
  const lastUpdated = latestRealTs ? formatShortUtc(latestRealTs) + " UTC" : "Awaiting live event";

  const copyShareLink = () => {
    if (!selectedId) return;
    const url = `${window.location.origin}${window.location.pathname}#${selectedId}`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const toggleTrace = (idx: number) => {
    setExpandedTraces((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const handleSelectIncident = (id: string) => {
    setSelectedId(id);
    setActiveTab("overview");
    setMobileView("dossier");
  };

  return (
    <div className="min-h-[100dvh] flex flex-col text-slate-900 pb-24 lg:pb-0">
      {/* Liquid Glass Top Navigation */}
      <header className="sticky top-0 z-30 glass-nav px-3.5 sm:px-6 h-15 sm:h-16 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="w-9 h-9 rounded-2xl glass-btn-dark text-white flex items-center justify-center shrink-0">
            <Globe2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-[13px] sm:text-sm font-bold tracking-[0.14em] uppercase text-slate-900">
                Blackwire
              </h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50/80 text-emerald-700 border border-emerald-200/80 backdrop-blur">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live
              </span>
            </div>
            <p className="text-[11px] text-slate-500 hidden sm:block truncate">
              Evidence-backed internet outage forensics
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full glass-pill tabular-nums">
            <Activity className="w-3.5 h-3.5 text-rose-500" />
            <span className="text-slate-500">Outages</span>
            <span className="font-semibold font-mono text-slate-900">{realIncidents.length}</span>
          </div>
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full glass-pill tabular-nums">
            <FileSearch className="w-3.5 h-3.5 text-sky-600" />
            <span className="text-slate-500">Cases</span>
            <span className="font-semibold font-mono text-slate-900">
              {realIncidents.filter((i) => cases[i.incident_id]).length}
            </span>
          </div>
          <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full glass-pill tabular-nums">
            <Scale className="w-3.5 h-3.5 text-emerald-600" />
            <span className="text-slate-500">Verified</span>
            <span className="font-semibold font-mono text-slate-900">
              {gradedCount > 0 ? `${verifiedMatches}/${gradedCount}` : "—"}
            </span>
          </div>
          <div className="hidden xl:flex items-center gap-1.5 text-slate-500 font-mono text-[11px] px-2">
            <Clock className="w-3.5 h-3.5" />
            <span>{lastUpdated}</span>
          </div>
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            title="Refresh live data"
            className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-full glass-btn text-slate-700 text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </header>

      {/* Glass Status & Swipeable Watchlist Strip */}
      <div className="px-3.5 sm:px-6 pt-3 pb-1 max-w-[1680px] w-full mx-auto">
        <div className="glass-pill rounded-2xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div role="status" className="flex items-center gap-2 text-xs min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                openNow.length > 0 ? "bg-rose-500 animate-pulse" : "bg-emerald-500"
              }`}
            />
            <span className="font-medium text-slate-800 truncate">
              {loading
                ? "Checking live network status..."
                : error
                ? "Unable to reach Supabase live view"
                : openNow.length > 0
                ? `${openNow.length} active disruption${openNow.length > 1 ? "s" : ""} detected.`
                : "All 8 watched countries normal — zero live disruptions."}
            </span>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 sm:pb-0">
            {WATCHLIST_COUNTRIES.map((code) => {
              const disrupted = openRealCountries.has(code);
              const selected = searchQuery.toUpperCase() === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => setSearchQuery(selected ? "" : code)}
                  title={`${COUNTRY_NAMES[code] || code}: ${disrupted ? "Disrupted" : "Normal"}`}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono font-medium transition ${
                    selected
                      ? "glass-btn-dark text-white"
                      : disrupted
                      ? "bg-rose-50/90 text-rose-700 border border-rose-200/90 font-semibold shadow-sm"
                      : "glass-btn text-slate-700"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      disrupted ? "bg-rose-500" : "bg-emerald-500"
                    }`}
                  />
                  {code}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Responsive Workspace */}
      <main className="flex-1 max-w-[1680px] w-full mx-auto px-3.5 sm:px-6 py-3 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
        {/* Map Glass Frame */}
        <section
          className={`${
            mobileView === "map" ? "block" : "hidden"
          } lg:block lg:col-span-7 glass-card rounded-3xl overflow-hidden relative h-[64dvh] min-h-[380px] lg:h-[calc(100dvh-158px)]`}
        >
          <BlackwireMap
            incidents={filteredIncidents}
            selectedId={selectedId}
            onSelect={handleSelectIncident}
          />
          <div className="pointer-events-none absolute top-3.5 right-3.5 px-3 py-1.5 rounded-full glass-pill text-[11px] font-semibold text-slate-700">
            {filteredIncidents.length} marker{filteredIncidents.length === 1 ? "" : "s"}
          </div>
        </section>

        {/* Right Glass Column (Queue + Dossier) */}
        <aside
          className={`${
            mobileView === "map" ? "hidden" : "flex"
          } lg:flex lg:col-span-5 flex-col gap-4 lg:max-h-[calc(100dvh-158px)] lg:overflow-y-auto bw-scroll pr-0.5`}
        >
          {/* Incident Feed Card */}
          <div
            className={`${
              mobileView === "feed" ? "block" : "hidden"
            } lg:block glass-card rounded-3xl p-4 space-y-3`}
          >
            <div className="relative z-10 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Disruption Feed</h2>
                <p className="text-[11px] text-slate-500">
                  Tap an event to inspect evidence
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSimulated((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold ${
                  showSimulated ? "glass-btn text-slate-700" : "glass-btn-dark text-white"
                }`}
              >
                {showSimulated ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{showSimulated ? "Demo on" : "Real only"}</span>
              </button>
            </div>

            <div className="relative z-10 flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search country or cause..."
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-full glass-input text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/25 transition"
                />
              </div>
              <div className="flex items-center gap-1 glass-track p-1 rounded-full shrink-0 overflow-x-auto no-scrollbar">
                {(["all", "open", "resolved", "graded"] as FilterKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-3 py-1.5 rounded-full text-[11px] font-semibold capitalize transition whitespace-nowrap ${
                      statusFilter === key
                        ? "glass-btn text-slate-900"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {key === "graded" ? "Verified" : key}
                  </button>
                ))}
              </div>
            </div>

            {loading && (
              <div className="relative z-10 space-y-2 py-2">
                {[1, 2].map((k) => (
                  <div key={k} className="h-16 rounded-2xl bg-white/50 animate-pulse" />
                ))}
              </div>
            )}

            {error && (
              <div className="relative z-10 rounded-2xl border border-rose-200/90 bg-rose-50/75 backdrop-blur p-3.5 text-xs text-rose-800 space-y-2">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadData()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full glass-btn text-rose-700 font-semibold"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </button>
              </div>
            )}

            {!loading && !error && filteredIncidents.length === 0 && (
              <div className="relative z-10 rounded-2xl glass-tile p-4 flex items-center justify-between text-xs text-slate-600">
                <span>No events match the current filter.</span>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setSearchQuery("");
                    setShowSimulated(true);
                  }}
                  className="text-sky-700 font-semibold hover:underline"
                >
                  Reset
                </button>
              </div>
            )}

            {!loading && !error && filteredIncidents.length > 0 && (
              <div className="relative z-10 space-y-2 max-h-[55dvh] lg:max-h-56 overflow-y-auto bw-scroll pr-1">
                {filteredIncidents.map((inc) => {
                  const cf = cases[inc.incident_id];
                  const meta = cf
                    ? VERDICT_META[cf.primary_verdict] || VERDICT_META.INCONCLUSIVE
                    : null;
                  const sev = severityMeta(inc.severity_score);
                  const country =
                    COUNTRY_NAMES[(inc.country_iso || inc.entity_id).toUpperCase()] ||
                    inc.country_iso ||
                    inc.entity_id;
                  const active = inc.incident_id === selectedId;
                  return (
                    <button
                      key={inc.incident_id}
                      type="button"
                      onClick={() => handleSelectIncident(inc.incident_id)}
                      className={`w-full text-left p-3.5 rounded-2xl transition flex items-start justify-between gap-3 ${
                        active
                          ? "bg-sky-50/75 backdrop-blur-xl border border-sky-300/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_8px_20px_-10px_rgba(2,132,199,0.35)]"
                          : "glass-tile hover:bg-white/75"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`w-1.5 h-1.5 rounded-full ${sev.dot}`} />
                          <span className="font-semibold text-[13px] text-slate-900">
                            {country}
                          </span>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${sev.cls}`}
                          >
                            {sev.text}
                          </span>
                          {inc.status === "open" && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-600 text-white shadow-sm">
                              Live
                            </span>
                          )}
                          {inc.is_backtest && (
                            <span className="text-[10px] font-medium text-slate-600 border border-white/80 px-2 py-0.5 rounded-full bg-white/60">
                              Simulated
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 truncate">{inc.title}</p>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {meta && (
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${meta.badge}`}
                            >
                              {meta.label}
                            </span>
                          )}
                          <span className="text-[10px] text-slate-400 font-mono">
                            {formatShortUtc(inc.start_ts)}
                          </span>
                        </div>
                      </div>
                      <ChevronRight
                        className={`w-4 h-4 shrink-0 mt-1 transition ${
                          active ? "text-sky-600 translate-x-0.5" : "text-slate-300"
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Elevated Glass Case Dossier */}
          {selectedIncident && (
            <div
              className={`${
                mobileView === "dossier" ? "block" : "hidden"
              } lg:block glass-card rounded-3xl p-4 sm:p-5 space-y-4`}
            >
              <div className="relative z-10 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-sky-700 uppercase tracking-wider">
                      {selectedCountry}
                    </span>
                    <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full glass-pill text-slate-600">
                      {selectedIncident.status}
                    </span>
                    {selectedIncident.is_backtest && (
                      <span className="text-[10px] font-semibold text-amber-800 border border-amber-200/90 px-2 py-0.5 rounded-full bg-amber-50/80">
                        Simulated
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 mt-1 leading-snug">
                    {selectedIncident.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={copyShareLink}
                  title="Copy direct link to this case"
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full glass-btn text-slate-700 text-[11px] font-semibold shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Share</span>
                    </>
                  )}
                </button>
              </div>

              {/* Glass Metadata Tiles */}
              <div className="relative z-10 grid grid-cols-3 gap-2">
                <div className="rounded-2xl glass-tile px-3 py-2.5">
                  <span className="text-[10px] text-slate-500 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Detected
                  </span>
                  <span className="text-[11px] font-semibold text-slate-900 font-mono block mt-0.5 truncate">
                    {formatShortUtc(selectedIncident.start_ts)}
                  </span>
                </div>
                <div className="rounded-2xl glass-tile px-3 py-2.5">
                  <span className="text-[10px] text-slate-500 flex items-center gap-1">
                    <Timer className="w-3 h-3" /> Duration
                  </span>
                  <span className="text-[11px] font-semibold text-slate-900 font-mono block mt-0.5">
                    {formatDuration(selectedIncident.start_ts, selectedIncident.end_ts)}
                  </span>
                </div>
                <div className="rounded-2xl glass-tile px-3 py-2.5">
                  <span className="text-[10px] text-slate-500 flex items-center gap-1">
                    <Activity className="w-3 h-3" /> Severity
                  </span>
                  <span className="text-[11px] font-semibold text-slate-900 font-mono block mt-0.5">
                    {Math.round(selectedIncident.severity_score)} / 100
                  </span>
                </div>
              </div>

              {selectedCase ? (
                <>
                  {/* Glossy Verdict Card */}
                  <div className={`relative z-10 p-4 rounded-2xl border shadow-sm ${verdictMeta.surface}`}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className={`text-xs font-bold uppercase tracking-wide ${verdictMeta.ink}`}>
                        {verdictMeta.label}
                      </span>
                      <span className={`text-xs font-mono font-bold tabular-nums ${verdictMeta.ink}`}>
                        {Math.round(selectedCase.confidence * 100)}%
                      </span>
                    </div>
                    <p className={`text-xs leading-relaxed mb-3 opacity-85 ${verdictMeta.ink}`}>
                      {verdictMeta.plain}
                    </p>
                    <div className="w-full h-2 rounded-full bg-white/75 overflow-hidden shadow-inner">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${verdictMeta.bar}`}
                        style={{ width: `${Math.round(selectedCase.confidence * 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Liquid Glass Segmented Tabs */}
                  <div className="relative z-10 grid grid-cols-3 rounded-full glass-track p-1 gap-1">
                    {(
                      [
                        { id: "overview", label: "Summary", icon: Info },
                        { id: "hypotheses", label: "Causes", icon: Layers },
                        { id: "trace", label: "Trace", icon: Cpu },
                      ] as const
                    ).map(({ id, label, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setActiveTab(id)}
                        className={`flex items-center justify-center gap-1.5 py-2 rounded-full text-xs font-semibold transition ${
                          activeTab === id
                            ? "glass-btn text-slate-900"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>

                  {activeTab === "overview" && (
                    <div className="relative z-10 space-y-3">
                      <div className="rounded-2xl glass-tile p-3.5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                          Forensic Summary
                        </h4>
                        <p className="text-[13px] text-slate-700 leading-relaxed">
                          {selectedCase.summary}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/55 backdrop-blur-xl p-3.5">
                        <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-800 mb-2">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Supporting Evidence
                        </h4>
                        <ul className="space-y-1.5 text-xs text-emerald-950 leading-relaxed">
                          {(selectedCase.supporting_evidence || []).map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="text-emerald-600 mt-0.5">•</span>
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded-2xl border border-amber-200/80 bg-amber-50/55 backdrop-blur-xl p-3.5">
                        <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800 mb-2">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Missing or Conflicting
                        </h4>
                        <ul className="space-y-1.5 text-xs text-amber-950 leading-relaxed">
                          {(selectedCase.contradicting_evidence || []).length > 0 ? (
                            selectedCase.contradicting_evidence.map((item, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="text-amber-600 mt-0.5">•</span>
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
                    <div className="relative z-10 space-y-2.5">
                      {(selectedCase.alternative_hypotheses || []).map((alt, idx) => {
                        const am = VERDICT_META[alt.verdict] || VERDICT_META.INCONCLUSIVE;
                        const pct = Math.round((alt.likelihood || 0) * 100);
                        return (
                          <div key={idx} className="p-3.5 rounded-2xl glass-tile space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${am.badge}`}
                              >
                                {am.label}
                              </span>
                              <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                                {pct}%
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200/70 overflow-hidden">
                              <div className={`h-full rounded-full ${am.bar}`} style={{ width: `${pct}%` }} />
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">{alt.reason}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {activeTab === "trace" && (
                    <div className="relative z-10 space-y-2">
                      {(selectedCase.trace_json || []).map((step, idx) => {
                        const open = Boolean(expandedTraces[idx]);
                        return (
                          <div key={idx} className="rounded-2xl glass-tile overflow-hidden">
                            <button
                              type="button"
                              onClick={() => toggleTrace(idx)}
                              className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-white/60 transition"
                            >
                              <span className="inline-flex items-center gap-2 text-xs font-mono font-semibold text-slate-800">
                                <Code2 className="w-3.5 h-3.5 text-slate-400" />
                                {idx + 1}. {step.tool}
                              </span>
                              <ChevronDown
                                className={`w-4 h-4 text-slate-400 transition-transform ${
                                  open ? "rotate-180" : ""
                                }`}
                              />
                            </button>
                            {open && (
                              <pre className="p-3 border-t border-white/70 text-[10px] font-mono text-slate-700 overflow-x-auto max-h-44 bg-white/45">
                                {JSON.stringify(step.result, null, 2)}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="relative z-10 border-t border-slate-200/60 pt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {selectedCase.tool_calls_used} check{selectedCase.tool_calls_used === 1 ? "" : "s"} •{" "}
                      {formatUtc(selectedIncident.start_ts)}
                    </span>
                    <span
                      className={`font-semibold px-2.5 py-0.5 rounded-full border ${
                        selectedScore?.cause_match === "match"
                          ? "bg-emerald-50/85 text-emerald-700 border-emerald-200/90"
                          : selectedScore?.cause_match === "mismatch"
                          ? "bg-rose-50/85 text-rose-700 border-rose-200/90"
                          : "glass-pill text-slate-600"
                      }`}
                    >
                      {selectedScore
                        ? selectedScore.cause_match === "match"
                          ? "48h Match"
                          : selectedScore.cause_match === "mismatch"
                          ? "48h Mismatch"
                          : "48h Unverified"
                        : "48h Pending"}
                    </span>
                  </div>
                </>
              ) : (
                <div className="relative z-10 rounded-2xl glass-tile p-4 text-xs text-slate-600">
                  Automated investigation is pending for this event.
                </div>
              )}
            </div>
          )}

          {mobileView === "dossier" && !selectedIncident && (
            <div className="lg:hidden glass-card rounded-3xl p-6 text-center text-xs text-slate-600">
              Select a disruption from the Feed or Map to inspect its case dossier.
            </div>
          )}
        </aside>
      </main>

      {/* Floating iOS Liquid Glass Bottom Dock (Mobile / Tablet Only) */}
      <nav
        aria-label="Mobile view switcher"
        className="lg:hidden fixed bottom-3 left-1/2 -translate-x-1/2 z-40 glass-dock rounded-full p-1.5 flex items-center gap-1 w-[calc(100%-1.5rem)] max-w-sm"
      >
        {(
          [
            { id: "map", label: "Map", icon: MapIcon },
            { id: "feed", label: "Feed", icon: List },
            { id: "dossier", label: "Dossier", icon: FileText },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = mobileView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setMobileView(id)}
              className={`flex-1 flex items-center justify-center gap-1.5 min-h-[42px] rounded-full text-xs font-semibold transition ${
                active ? "glass-btn-dark text-white" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
