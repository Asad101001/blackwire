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
  Globe2,
  Info,
  Layers,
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
    badge: "bg-sky-50 text-sky-800 border-sky-200",
    bar: "bg-sky-600",
    surface: "bg-sky-50/70 border-sky-200/80",
    ink: "text-sky-900",
  },
  UPSTREAM_TRANSIT_OUTAGE: {
    label: "Major Provider Issue",
    plain: "A shared wholesale provider carrying traffic for several networks failed.",
    badge: "bg-amber-50 text-amber-800 border-amber-200",
    bar: "bg-amber-500",
    surface: "bg-amber-50/70 border-amber-200/80",
    ink: "text-amber-900",
  },
  LOCAL_ISP_OR_POWER: {
    label: "Local ISP / Power",
    plain: "An isolated local carrier or power outage; neighboring countries stayed clear.",
    badge: "bg-emerald-50 text-emerald-800 border-emerald-200",
    bar: "bg-emerald-600",
    surface: "bg-emerald-50/70 border-emerald-200/80",
    ink: "text-emerald-900",
  },
  SUSPECTED_SHUTDOWN: {
    label: "Suspected Shutdown",
    plain: "Multiple independent carriers dropped together without a natural disaster.",
    badge: "bg-rose-50 text-rose-800 border-rose-200",
    bar: "bg-rose-600",
    surface: "bg-rose-50/70 border-rose-200/80",
    ink: "text-rose-900",
  },
  BGP_ROUTE_LEAK_OR_HIJACK: {
    label: "Routing Misconfiguration",
    plain: "Internet traffic paths shifted abruptly instead of simply dropping off.",
    badge: "bg-violet-50 text-violet-800 border-violet-200",
    bar: "bg-violet-600",
    surface: "bg-violet-50/70 border-violet-200/80",
    ink: "text-violet-900",
  },
  INCONCLUSIVE: {
    label: "Not Enough Proof",
    plain: "Signals were mixed or incomplete, so Blackwire refused to guess.",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    bar: "bg-slate-500",
    surface: "bg-slate-50 border-slate-200",
    ink: "text-slate-900",
  },
};

function severityMeta(score: number): { text: string; cls: string; dot: string } {
  if (score >= 80) {
    return {
      text: "Critical",
      cls: "text-rose-700 bg-rose-50 border-rose-200",
      dot: "bg-rose-500",
    };
  }
  if (score >= 60) {
    return {
      text: "Major",
      cls: "text-amber-700 bg-amber-50 border-amber-200",
      dot: "bg-amber-500",
    };
  }
  return {
    text: "Moderate",
    cls: "text-slate-600 bg-slate-50 border-slate-200",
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

export function DossierDashboard() {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [cases, setCases] = useState<Record<string, CaseFileRow>>({});
  const [scores, setScores] = useState<Record<string, ScorecardRow>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [statusFilter, setStatusFilter] = useState<FilterKey>("all");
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

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-slate-900">
      {/* Modern Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200/90 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-sm">
            <Globe2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold tracking-[0.14em] uppercase text-slate-900">
                Blackwire
              </h1>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live Telemetry
              </span>
            </div>
            <p className="text-[11px] text-slate-500 hidden sm:block truncate">
              Evidence-backed internet outage forensics
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 text-xs">
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 tabular-nums">
            <Activity className="w-3.5 h-3.5 text-rose-500" />
            <span className="text-slate-500">Outages</span>
            <span className="font-semibold font-mono text-slate-900">{realIncidents.length}</span>
          </div>
          <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 tabular-nums">
            <FileSearch className="w-3.5 h-3.5 text-sky-600" />
            <span className="text-slate-500">Investigated</span>
            <span className="font-semibold font-mono text-slate-900">
              {realIncidents.filter((i) => cases[i.incident_id]).length}
            </span>
          </div>
          <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 tabular-nums">
            <Scale className="w-3.5 h-3.5 text-emerald-600" />
            <span className="text-slate-500">Verified</span>
            <span className="font-semibold font-mono text-slate-900">
              {gradedCount > 0 ? `${verifiedMatches}/${gradedCount}` : "—"}
            </span>
          </div>
          <div className="hidden xl:flex items-center gap-1.5 text-slate-500 font-mono text-[11px] pl-1">
            <Clock className="w-3.5 h-3.5" />
            <span>{lastUpdated}</span>
          </div>
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            title="Refresh live data"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300 transition text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </header>

      {/* Plain-English Watchlist Status Strip */}
      <div className="bg-white border-b border-slate-200/80 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div role="status" className="flex items-center gap-2 text-xs">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              openNow.length > 0 ? "bg-rose-500 animate-pulse" : "bg-emerald-500"
            }`}
          />
          <span className="font-medium text-slate-800">
            {loading
              ? "Checking live network status..."
              : error
              ? "Unable to reach Supabase live view"
              : openNow.length > 0
              ? `${openNow.length} active disruption${openNow.length > 1 ? "s" : ""} detected across watched countries.`
              : "All 8 watched countries currently normal — zero live disruptions open."}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {WATCHLIST_COUNTRIES.map((code) => {
            const disrupted = openRealCountries.has(code);
            return (
              <button
                key={code}
                type="button"
                onClick={() => setSearchQuery(searchQuery === code ? "" : code)}
                title={`${COUNTRY_NAMES[code] || code}: ${disrupted ? "Disrupted" : "Normal"}`}
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-mono border transition ${
                  searchQuery.toUpperCase() === code
                    ? "bg-slate-900 text-white border-slate-900"
                    : disrupted
                    ? "bg-rose-50 text-rose-700 border-rose-200 font-semibold"
                    : "bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300"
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

      {/* Main Split Workspace */}
      <main className="flex-1 max-w-[1680px] w-full mx-auto p-3 sm:p-4 lg:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-0">
        {/* Map Column */}
        <section className="lg:col-span-7 xl:col-span-7 bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden relative min-h-[420px] lg:min-h-[calc(100vh-148px)]">
          <BlackwireMap
            incidents={filteredIncidents}
            selectedId={selectedId}
            onSelect={(id) => {
              setSelectedId(id);
              setActiveTab("overview");
            }}
          />
          <div className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-full bg-white/90 backdrop-blur border border-slate-200 shadow-sm text-[11px] font-medium text-slate-700">
            Showing {filteredIncidents.length} marker{filteredIncidents.length === 1 ? "" : "s"}
          </div>
        </section>

        {/* Right Workspace Column: Queue + Case Dossier */}
        <aside className="lg:col-span-5 xl:col-span-5 flex flex-col gap-4 lg:max-h-[calc(100vh-148px)] lg:overflow-y-auto bw-scroll pr-0.5">
          {/* Incident Queue Card */}
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Disruption Feed</h2>
                <p className="text-[11px] text-slate-500">
                  Select an event to inspect evidence and hypotheses
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSimulated((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                  showSimulated
                    ? "bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100"
                    : "bg-slate-900 text-white border-slate-900"
                }`}
              >
                {showSimulated ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                <span>{showSimulated ? "Demo shown" : "Real only"}</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search country, code, or cause..."
                  className="w-full pl-8 pr-3 py-2 text-xs rounded-lg bg-slate-50 border border-slate-200 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20 focus:border-sky-500 transition"
                />
              </div>
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg shrink-0">
                {(["all", "open", "resolved", "graded"] as FilterKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium capitalize transition ${
                      statusFilter === key
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {key === "graded" ? "Verified" : key}
                  </button>
                ))}
              </div>
            </div>

            {loading && (
              <div className="space-y-2 py-2">
                {[1, 2].map((k) => (
                  <div key={k} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
                ))}
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 space-y-2">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadData()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 font-medium hover:bg-rose-100 transition"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </button>
              </div>
            )}

            {!loading && !error && filteredIncidents.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 flex items-center justify-between text-xs text-slate-600">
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
                  Reset filters
                </button>
              </div>
            )}

            {!loading && !error && filteredIncidents.length > 0 && (
              <div className="space-y-2 max-h-56 overflow-y-auto bw-scroll pr-1">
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
                      onClick={() => {
                        setSelectedId(inc.incident_id);
                        setActiveTab("overview");
                      }}
                      className={`w-full text-left p-3 rounded-xl border transition flex items-start justify-between gap-3 ${
                        active
                          ? "border-sky-400 bg-sky-50/60 ring-1 ring-sky-200"
                          : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`w-1.5 h-1.5 rounded-full ${sev.dot}`} />
                          <span className="font-semibold text-[13px] text-slate-900">
                            {country}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md border ${sev.cls}`}
                          >
                            {sev.text}
                          </span>
                          {inc.status === "open" && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-rose-600 text-white">
                              Live
                            </span>
                          )}
                          {inc.is_backtest && (
                            <span className="text-[10px] font-medium text-slate-500 border border-slate-200 px-1.5 py-0.5 rounded-md bg-slate-50">
                              Simulated
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 truncate">{inc.title}</p>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {meta && (
                            <span
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md border ${meta.badge}`}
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

          {/* Elevated Case Dossier Card */}
          {selectedIncident && (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-bold text-sky-700 uppercase tracking-wider">
                      {selectedCountry}
                    </span>
                    <span className="text-[10px] font-medium uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                      {selectedIncident.status}
                    </span>
                    {selectedIncident.is_backtest && (
                      <span className="text-[10px] font-medium text-amber-700 border border-amber-200 px-2 py-0.5 rounded-full bg-amber-50">
                        Simulated Demo Data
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
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition text-[11px] font-medium shrink-0"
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

              {/* Compact Metadata Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                  <span className="text-[10px] text-slate-500 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Detected
                  </span>
                  <span className="text-[11px] font-semibold text-slate-900 font-mono block mt-0.5">
                    {formatShortUtc(selectedIncident.start_ts)}
                  </span>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
                  <span className="text-[10px] text-slate-500 flex items-center gap-1">
                    <Timer className="w-3 h-3" /> Duration
                  </span>
                  <span className="text-[11px] font-semibold text-slate-900 font-mono block mt-0.5">
                    {formatDuration(selectedIncident.start_ts, selectedIncident.end_ts)}
                  </span>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200/70 px-3 py-2">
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
                  {/* Verdict Summary Card */}
                  <div className={`p-4 rounded-xl border ${verdictMeta.surface}`}>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className={`text-xs font-bold uppercase tracking-wide ${verdictMeta.ink}`}>
                        {verdictMeta.label}
                      </span>
                      <span className={`text-xs font-mono font-bold tabular-nums ${verdictMeta.ink}`}>
                        {Math.round(selectedCase.confidence * 100)}% confidence
                      </span>
                    </div>
                    <p className={`text-xs leading-relaxed mb-3 opacity-85 ${verdictMeta.ink}`}>
                      {verdictMeta.plain}
                    </p>
                    <div className="w-full h-2 rounded-full bg-white/80 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${verdictMeta.bar}`}
                        style={{ width: `${Math.round(selectedCase.confidence * 100)}%` }}
                      />
                    </div>
                  </div>

                  {/* Clean Segmented Tabs */}
                  <div className="grid grid-cols-3 rounded-xl bg-slate-100 p-1 gap-1">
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
                        className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition ${
                          activeTab === id
                            ? "bg-white text-slate-900 shadow-sm"
                            : "text-slate-600 hover:text-slate-900"
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{label}</span>
                      </button>
                    ))}
                  </div>

                  {activeTab === "overview" && (
                    <div className="space-y-3.5">
                      <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                          Forensic Summary
                        </h4>
                        <p className="text-[13px] text-slate-700 leading-relaxed">
                          {selectedCase.summary}
                        </p>
                      </div>

                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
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

                      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                        <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-800 mb-2">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Missing or Conflicting Evidence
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
                    <div className="space-y-2.5">
                      {(selectedCase.alternative_hypotheses || []).map((alt, idx) => {
                        const am = VERDICT_META[alt.verdict] || VERDICT_META.INCONCLUSIVE;
                        const pct = Math.round((alt.likelihood || 0) * 100);
                        return (
                          <div
                            key={idx}
                            className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border ${am.badge}`}
                              >
                                {am.label}
                              </span>
                              <span className="text-xs font-mono font-bold text-slate-900 tabular-nums">
                                {pct}%
                              </span>
                            </div>
                            <div className="w-full h-1.5 rounded-full bg-slate-200/80 overflow-hidden">
                              <div className={`h-full rounded-full ${am.bar}`} style={{ width: `${pct}%` }} />
                            </div>
                            <p className="text-xs text-slate-600 leading-relaxed">{alt.reason}</p>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {activeTab === "trace" && (
                    <div className="space-y-2">
                      {(selectedCase.trace_json || []).map((step, idx) => {
                        const open = Boolean(expandedTraces[idx]);
                        return (
                          <div
                            key={idx}
                            className="rounded-xl border border-slate-200 bg-slate-50/60 overflow-hidden"
                          >
                            <button
                              type="button"
                              onClick={() => toggleTrace(idx)}
                              className="w-full px-3.5 py-2.5 bg-white flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition"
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
                              <pre className="p-3 border-t border-slate-200 text-[10px] font-mono text-slate-700 overflow-x-auto max-h-44 bg-slate-50">
                                {JSON.stringify(step.result, null, 2)}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="border-t border-slate-100 pt-3 flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {selectedCase.tool_calls_used} automated check{selectedCase.tool_calls_used === 1 ? "" : "s"} •{" "}
                      {formatUtc(selectedIncident.start_ts)}
                    </span>
                    <span
                      className={`font-semibold px-2 py-0.5 rounded-full border ${
                        selectedScore?.cause_match === "match"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : selectedScore?.cause_match === "mismatch"
                          ? "bg-rose-50 text-rose-700 border-rose-200"
                          : "bg-slate-50 text-slate-600 border-slate-200"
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
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
                  Automated investigation is pending for this event.
                </div>
              )}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
