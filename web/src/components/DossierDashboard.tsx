"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Globe2,
  RefreshCw,
  Search,
  ShieldCheck,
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

const MONITORED_COUNTRIES = ["PK", "EG", "SD", "NG", "IR", "TO", "VN", "LB"];

const VERDICT_META: Record<
  string,
  { label: string; short: string; pill: string; bar: string }
> = {
  SUBSEA_CABLE_FAULT: {
    label: "Undersea cable cut",
    short: "Cable cut",
    pill: "bg-sky-50/90 text-sky-800 border-sky-200/80",
    bar: "bg-sky-600",
  },
  UPSTREAM_TRANSIT_OUTAGE: {
    label: "Major provider outage",
    short: "Provider outage",
    pill: "bg-amber-50/90 text-amber-800 border-amber-200/80",
    bar: "bg-amber-500",
  },
  LOCAL_ISP_OR_POWER: {
    label: "Local ISP or power issue",
    short: "Local / power",
    pill: "bg-emerald-50/90 text-emerald-800 border-emerald-200/80",
    bar: "bg-emerald-600",
  },
  SUSPECTED_SHUTDOWN: {
    label: "Suspected shutdown",
    short: "Shutdown",
    pill: "bg-rose-50/90 text-rose-800 border-rose-200/80",
    bar: "bg-rose-600",
  },
  BGP_ROUTE_LEAK_OR_HIJACK: {
    label: "Internet routing error",
    short: "Routing error",
    pill: "bg-violet-50/90 text-violet-800 border-violet-200/80",
    bar: "bg-violet-600",
  },
  INCONCLUSIVE: {
    label: "Cause still unclear",
    short: "Unclear",
    pill: "bg-slate-100/90 text-slate-700 border-slate-200/80",
    bar: "bg-slate-500",
  },
};

const CHECK_LABELS: Record<string, string> = {
  get_country_cable_risk: "Subsea cable check",
  check_seismic_hits: "Earthquake check",
  cross_border_correlation: "Neighboring countries check",
  check_neighbor_countries: "Neighboring countries check",
  check_neighbors: "Neighboring countries check",
  check_ioda_signals: "Internet traffic check",
  get_ioda_signals: "Internet traffic check",
  get_recent_news: "Public news check",
  recent_news: "Public news check",
  check_news: "Public news check",
  search_news: "Public news check",
  check_cloudflare_radar: "Cloudflare Radar check",
  get_radar_annotations: "Cloudflare Radar check",
};

function humanizeToolName(raw: string): string {
  const key = raw.toLowerCase();
  if (CHECK_LABELS[key]) return CHECK_LABELS[key];
  return raw
    .replace(/^(get|check|fetch|search)_/i, "")
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

function summarizeCheckResult(
  toolName: string,
  result: unknown
): {
  status: string;
  detail: string;
} {
  const lowerTool = toolName.toLowerCase();

  if (result == null) {
    return { status: "Checked", detail: "Completed with no extra details." };
  }
  if (typeof result === "string") {
    return { status: "Checked", detail: result };
  }
  if (typeof result !== "object") {
    return { status: "Checked", detail: String(result) };
  }

  const obj = result as Record<string, unknown>;
  const rawStatus =
    typeof obj.status === "string"
      ? obj.status
      : typeof obj.note === "string" && /fixture|backtest/i.test(obj.note)
        ? "Demo data"
        : "Checked";

  const status =
    rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1).toLowerCase();

  if (typeof obj.summary === "string" && obj.summary.trim()) {
    return { status, detail: obj.summary.trim() };
  }
  if (typeof obj.message === "string" && obj.message.trim()) {
    return { status, detail: obj.message.trim() };
  }
  if (typeof obj.note === "string" && obj.note.trim()) {
    const cleanNote = /backtest fixture/i.test(obj.note)
      ? "Simulated check used for historical replay."
      : obj.note.trim();
    return { status, detail: cleanNote };
  }
  if (typeof obj.hits === "number") {
    return {
      status,
      detail:
        obj.hits === 0
          ? "No matching events detected nearby."
          : `${obj.hits} matching event${obj.hits === 1 ? "" : "s"} detected nearby.`,
    };
  }
  if (typeof obj.earthquakes === "number") {
    return {
      status,
      detail:
        obj.earthquakes === 0
          ? "No recent earthquakes near landing points."
          : `${obj.earthquakes} recent earthquake${obj.earthquakes === 1 ? "" : "s"} near landing points.`,
    };
  }
  if (Array.isArray(obj.events)) {
    return {
      status,
      detail:
        obj.events.length === 0
          ? "No matching events recorded in this window."
          : `${obj.events.length} matching event${obj.events.length === 1 ? "" : "s"} recorded.`,
    };
  }
  if (Array.isArray(obj.articles)) {
    return {
      status,
      detail:
        obj.articles.length === 0
          ? "No corroborating news reports published yet."
          : `${obj.articles.length} related news report${obj.articles.length === 1 ? "" : "s"} found.`,
    };
  }
  if (Array.isArray(obj.neighbors)) {
    return {
      status,
      detail:
        obj.neighbors.length === 0
          ? "No neighboring countries showed simultaneous drops."
          : `Checked against ${obj.neighbors.length} neighboring countr${obj.neighbors.length === 1 ? "y" : "ies"}.`,
    };
  }
  if (typeof obj.affected_neighbors === "number") {
    return {
      status,
      detail:
        obj.affected_neighbors === 0
          ? "Neighboring countries remained online."
          : `${obj.affected_neighbors} neighboring countr${obj.affected_neighbors === 1 ? "y" : "ies"} also saw drops.`,
    };
  }
  if (typeof obj.cable_count === "number") {
    return {
      status,
      detail: `${obj.cable_count} undersea cable${obj.cable_count === 1 ? "" : "s"} serving this country.`,
    };
  }
  if (typeof obj.risk_level === "string") {
    return { status, detail: `Cable dependency rated ${obj.risk_level}.` };
  }
  if (typeof obj.count === "number") {
    return {
      status,
      detail: `${obj.count} record${obj.count === 1 ? "" : "s"} reviewed.`,
    };
  }

  // Distinct plain-English fallbacks per check type instead of repeating one line
  if (lowerTool.includes("seismic") || lowerTool.includes("quake")) {
    return { status, detail: "Scanned seismic feeds near coastal landing points." };
  }
  if (lowerTool.includes("cross_border") || lowerTool.includes("neighbor")) {
    return { status, detail: "Compared outage timing against nearby countries." };
  }
  if (lowerTool.includes("news")) {
    return { status, detail: "Checked public reports for operator confirmations." };
  }
  if (lowerTool.includes("cable")) {
    return { status, detail: "Reviewed undersea fiber routes connected to this region." };
  }

  return { status, detail: "Signal check ran for this incident window." };
}

function formatDateShort(ts: string): string {
  return new Date(ts).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

function formatRelativeShort(ts: string): string {
  return new Date(ts).toLocaleString("en-GB", {
    day: "numeric",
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
  if (mins < 60) return `${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ${mins % 60}m`;
  return `${Math.floor(hrs / 24)}d ${hrs % 24}h`;
}

export function DossierDashboard() {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [cases, setCases] = useState<Record<string, CaseFileRow>>({});
  const [scores, setScores] = useState<Record<string, ScorecardRow>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDemo, setShowDemo] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showCables, setShowCables] = useState(true);
  const [cableCount, setCableCount] = useState<number | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const loadData = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);

    const sb = getSupabaseBrowserClient();
    if (!sb) {
      setError("Live database connection is not configured.");
      setLoading(false);
      setRefreshing(false);
      return;
    }

    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Request timed out (10s).")), 10000)
    );

    try {
      const [incRes, caseRes, scoreRes] = await Promise.race([
        Promise.all([
          sb
            .schema("gold")
            .from("incidents")
            .select("*")
            .order("start_ts", { ascending: false })
            .limit(50),
          sb.schema("gold").from("case_files").select("*"),
          sb.schema("gold").from("scorecard").select("*"),
        ]),
        timeout,
      ]);
      if (incRes.error) throw incRes.error;
      const list = (incRes.data || []) as IncidentRow[];
      setIncidents(list);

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
      setError(
        err instanceof Error ? err.message : "Could not load live data."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash) {
      setSelectedId(hash);
    }
    loadData();
    const timer = setInterval(() => loadData(true), 60000);
    return () => clearInterval(timer);
  }, [loadData]);

  useEffect(() => {
    if (selectedId) {
      window.history.replaceState(null, "", `#${selectedId}`);
    } else if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [selectedId]);

  const realIncidents = useMemo(
    () => incidents.filter((i) => !i.is_backtest),
    [incidents]
  );

  const liveCount = useMemo(
    () =>
      realIncidents.filter(
        (i) => i.status === "open" || i.status === "investigating"
      ).length,
    [realIncidents]
  );

  const latestCheckTs = useMemo(() => {
    if (incidents.length === 0) return null;
    const newest = incidents.reduce((acc, cur) =>
      new Date(cur.updated_at).getTime() > new Date(acc.updated_at).getTime()
        ? cur
        : acc
    );
    return newest.updated_at;
  }, [incidents]);

  const visibleIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (!showDemo && inc.is_backtest) return false;
      if (!q) return true;
      const country =
        COUNTRY_NAMES[(inc.country_iso || "").toUpperCase()] || "";
      const verdict = cases[inc.incident_id]?.primary_verdict || "";
      const vLabel = VERDICT_META[verdict]?.label || "";
      return (
        inc.title.toLowerCase().includes(q) ||
        country.toLowerCase().includes(q) ||
        (inc.country_iso || "").toLowerCase().includes(q) ||
        vLabel.toLowerCase().includes(q)
      );
    });
  }, [incidents, cases, showDemo, searchQuery]);

  const selectedIncident = useMemo(
    () => incidents.find((i) => i.incident_id === selectedId) || null,
    [incidents, selectedId]
  );
  const selectedCase = selectedIncident
    ? cases[selectedIncident.incident_id]
    : null;
  const selectedScore = selectedIncident
    ? scores[selectedIncident.incident_id]
    : null;
  const vMeta = selectedCase
    ? VERDICT_META[selectedCase.primary_verdict] || VERDICT_META.INCONCLUSIVE
    : VERDICT_META.INCONCLUSIVE;

  const selectedCountry = selectedIncident
    ? COUNTRY_NAMES[
        (selectedIncident.country_iso || selectedIncident.entity_id).toUpperCase()
      ] ||
      selectedIncident.country_iso ||
      selectedIncident.entity_id
    : "";

  const handleSelectIncident = useCallback((id: string) => {
    setSelectedId(id);
  }, []);

  const copyLink = () => {
    if (!selectedId) return;
    navigator.clipboard
      ?.writeText(
        `${window.location.origin}${window.location.pathname}#${selectedId}`
      )
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      });
  };

  const readableChecks = useMemo(() => {
    if (!selectedCase || !Array.isArray(selectedCase.trace_json)) return [];
    return selectedCase.trace_json.map((entry, idx) => {
      const tool =
        typeof entry?.tool === "string" ? entry.tool : `check_${idx + 1}`;
      const info = summarizeCheckResult(tool, entry?.result);
      return {
        key: `${tool}-${idx}`,
        label: humanizeToolName(tool),
        status: info.status,
        detail: info.detail,
      };
    });
  }, [selectedCase]);

  return (
    <div className="min-h-screen text-slate-900 flex flex-col">
      {/* Apple-style translucent white sticky top navigation bar */}
      <header className="sticky top-0 z-30 bw-nav-glass">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Globe2 className="w-5 h-5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <h1 className="text-[15px] font-bold tracking-tight text-slate-900 leading-none">
                Blackwire
              </h1>
              <p className="text-xs text-slate-500 mt-1 truncate">
                Plain-English internet outage monitor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border shadow-sm ${
                liveCount > 0
                  ? "bg-rose-50/90 text-rose-800 border-rose-200/80"
                  : "bg-emerald-50/90 text-emerald-800 border-emerald-200/80"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  liveCount > 0 ? "bg-rose-500" : "bg-emerald-500"
                }`}
              />
              {liveCount > 0
                ? `${liveCount} live outage${liveCount === 1 ? "" : "s"}`
                : "All normal"}
            </span>

            <button
              type="button"
              onClick={() => loadData(true)}
              disabled={refreshing}
              className="bw-pill-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium text-slate-800 cursor-pointer disabled:opacity-60"
              title="Refresh data"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`}
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Contained Workspace */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
        {error && (
          <div className="bg-rose-50/90 border border-rose-200 text-rose-900 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-sm">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => loadData()}
              className="text-xs font-semibold underline underline-offset-2 shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Compact Status & Overview Row */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div className="bw-shell-card px-4 py-3.5 flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-slate-500">Live Outages</p>
              <p className="text-2xl font-bold text-slate-900 mt-0.5 tabular-nums tracking-tight">
                {loading ? "—" : liveCount}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {liveCount === 0
                  ? "No real outages active right now"
                  : "Currently under investigation"}
              </p>
            </div>
            <div
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                liveCount > 0
                  ? "bg-rose-50 text-rose-600"
                  : "bg-emerald-50 text-emerald-600"
              }`}
            >
              <Activity className="w-4 h-4" />
            </div>
          </div>

          <div className="bw-shell-card px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-500">
                Monitored Countries
              </p>
              <span className="text-xs font-semibold text-slate-900">
                {MONITORED_COUNTRIES.length} active
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2.5">
              {MONITORED_COUNTRIES.map((iso) => (
                <span
                  key={iso}
                  title={COUNTRY_NAMES[iso] || iso}
                  className="px-2.5 py-0.5 rounded-full bg-white/85 border border-slate-900/[0.06] text-[11px] font-semibold text-slate-700 shadow-sm"
                >
                  {iso}
                </span>
              ))}
            </div>
          </div>

          <div className="bw-shell-card px-4 py-3.5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">Latest Check</p>
              <p className="text-sm font-semibold text-slate-900 mt-1.5 truncate">
                {latestCheckTs
                  ? `${formatRelativeShort(latestCheckTs)} UTC`
                  : "Waiting for sync"}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Refreshes automatically every minute
              </p>
            </div>
            <div className="w-9 h-9 rounded-full bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
          </div>
        </section>

        {/* Contained 2-Column Workspace */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: Contained Apple-Maps-Style Card (Frosted pills sit directly over ocean/cables) */}
          <div className="lg:col-span-7 bw-shell-card overflow-hidden p-1.5">
            <div className="h-[380px] sm:h-[460px] lg:h-[632px] w-full rounded-[1.15rem] overflow-hidden">
              <BlackwireMap
                incidents={visibleIncidents}
                selectedId={selectedId}
                onSelect={handleSelectIncident}
                showCables={showCables}
                onToggleCables={() => setShowCables((v) => !v)}
                resetSignal={resetSignal}
                onResetView={() => setResetSignal((n) => n + 1)}
                cableCount={cableCount}
                onCableCount={setCableCount}
              />
            </div>
          </div>

          {/* RIGHT: Contained Apple-Music/Maps Frosted Sheet */}
          <div className="lg:col-span-5 bw-shell-card overflow-hidden flex flex-col lg:h-[644px]">
            {!selectedIncident ? (
              <div className="flex-1 overflow-y-auto bw-scroll relative">
                {/* Sticky translucent frosted list header */}
                <div className="sticky top-0 z-10 px-4 py-3.5 bw-sheet-header space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold text-slate-900 tracking-tight">
                      Outage Reports
                      {!loading && (
                        <span className="ml-1.5 text-xs font-medium text-slate-500">
                          ({visibleIncidents.length})
                        </span>
                      )}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setShowDemo((v) => !v)}
                      className={`bw-pill-btn px-3 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
                        showDemo ? "text-slate-700" : "text-emerald-800"
                      }`}
                    >
                      {showDemo ? "Showing demo cases" : "Real cases only"}
                    </button>
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search country or cause..."
                      className="w-full pl-9 pr-3 py-2 rounded-full border border-slate-900/[0.08] bg-white/80 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-sky-400 shadow-inner transition"
                    />
                  </div>
                </div>

                <div className="p-3">
                  {loading ? (
                    <div className="space-y-2.5 p-1">
                      {[1, 2, 3, 4].map((i) => (
                        <div
                          key={i}
                          className="h-20 rounded-2xl bg-white/60 animate-pulse"
                        />
                      ))}
                    </div>
                  ) : visibleIncidents.length === 0 ? (
                    <div className="p-8 text-center space-y-2">
                      <ShieldCheck className="w-7 h-7 text-emerald-600 mx-auto" />
                      <p className="text-sm font-semibold text-slate-900">
                        {showDemo ? "No matching reports" : "All quiet right now"}
                      </p>
                      <p className="text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
                        {showDemo
                          ? "Try clearing your search filter to view all recorded outages."
                          : "No real outages have been detected yet. Switch on demo cases to explore how reports look."}
                      </p>
                    </div>
                  ) : (
                    <div className="bw-group divide-y divide-slate-900/[0.06] overflow-hidden">
                      {visibleIncidents.map((inc) => {
                        const c = cases[inc.incident_id];
                        const vm = c
                          ? VERDICT_META[c.primary_verdict] ||
                            VERDICT_META.INCONCLUSIVE
                          : VERDICT_META.INCONCLUSIVE;
                        const country =
                          COUNTRY_NAMES[
                            (inc.country_iso || inc.entity_id).toUpperCase()
                          ] ||
                          inc.country_iso ||
                          inc.entity_id;
                        const isActive =
                          inc.status === "open" ||
                          inc.status === "investigating";

                        return (
                          <button
                            key={inc.incident_id}
                            type="button"
                            onClick={() => handleSelectIncident(inc.incident_id)}
                            className="bw-row w-full text-left px-4 py-3.5 flex items-start justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold text-slate-900">
                                  {country}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                    isActive
                                      ? "bg-rose-50 text-rose-700 border-rose-200"
                                      : "bg-slate-100 text-slate-600 border-slate-200"
                                  }`}
                                >
                                  {isActive ? "Active" : "Resolved"}
                                </span>
                                {inc.is_backtest && (
                                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                                    Demo
                                  </span>
                                )}
                              </div>

                              <p className="text-xs text-slate-600 leading-snug line-clamp-2">
                                {inc.title}
                              </p>

                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${vm.pill}`}
                                >
                                  {vm.short}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  {formatRelativeShort(inc.start_ts)} UTC
                                </span>
                              </div>
                            </div>

                            <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* REPORT MODE — content visibly scrolls beneath sticky translucent header */
              <div className="bw-fade-in flex-1 overflow-y-auto bw-scroll relative">
                <div className="sticky top-0 z-10 px-4 py-3 bw-sheet-header flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedId(null)}
                    className="bw-pill-btn inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 px-3 py-1.5 rounded-full cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>All outages</span>
                  </button>

                  <button
                    type="button"
                    onClick={copyLink}
                    className="bw-pill-btn inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 px-3 py-1.5 rounded-full cursor-pointer"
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

                <div className="p-4 space-y-5">
                  {/* Headline */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                        {selectedCountry}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span
                        className={`text-xs font-semibold ${
                          selectedIncident.status === "open" ||
                          selectedIncident.status === "investigating"
                            ? "text-rose-600"
                            : "text-slate-600"
                        }`}
                      >
                        {selectedIncident.status === "open" ||
                        selectedIncident.status === "investigating"
                          ? "Active outage"
                          : "Resolved"}
                      </span>
                      {selectedIncident.is_backtest && (
                        <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                          Demo replay
                        </span>
                      )}
                    </div>

                    <h3 className="text-[17px] font-bold text-slate-900 leading-snug tracking-tight">
                      {selectedIncident.title}
                    </h3>

                    <p className="text-xs text-slate-500">
                      Started {formatDateShort(selectedIncident.start_ts)} UTC ·{" "}
                      Duration{" "}
                      {formatDuration(
                        selectedIncident.start_ts,
                        selectedIncident.end_ts
                      )}
                    </p>
                  </div>

                  {/* Primary Verdict Grouped Card */}
                  <div className="bw-group p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Most likely cause
                      </span>
                      {selectedCase && (
                        <span className="text-xs font-bold text-slate-900 tabular-nums">
                          {Math.round(selectedCase.confidence * 100)}% certainty
                        </span>
                      )}
                    </div>

                    <span
                      className={`inline-flex px-3 py-1 rounded-full text-xs font-semibold border ${vMeta.pill}`}
                    >
                      {vMeta.label}
                    </span>

                    {selectedCase && (
                      <>
                        <div className="h-2 rounded-full bg-slate-200/70 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${vMeta.bar} transition-all duration-300`}
                            style={{
                              width: `${Math.max(
                                8,
                                Math.min(
                                  100,
                                  Math.round(selectedCase.confidence * 100)
                                )
                              )}%`,
                            }}
                          />
                        </div>
                        <p className="text-[13px] text-slate-700 leading-relaxed">
                          {selectedCase.summary}
                        </p>
                      </>
                    )}
                  </div>

                  {/* 48-hour Verification Result */}
                  {selectedScore && (
                    <div className="bw-group p-3.5 flex items-start gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-semibold text-slate-900">
                          48-hour follow-up check
                        </p>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Outage confirmed:{" "}
                          <span className="font-semibold text-slate-900 capitalize">
                            {selectedScore.confirmed_outage}
                          </span>
                          {" · "}Cause match:{" "}
                          <span className="font-semibold text-slate-900 capitalize">
                            {selectedScore.cause_match}
                          </span>
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Supporting & Uncertain grouped cleanly */}
                  {selectedCase &&
                    (selectedCase.supporting_evidence.length > 0 ||
                      selectedCase.contradicting_evidence.length > 0) && (
                      <div className="bw-group divide-y divide-slate-900/[0.06]">
                        {selectedCase.supporting_evidence.length > 0 && (
                          <div className="p-3.5 space-y-2">
                            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              What points to this
                            </h4>
                            <ul className="space-y-1.5">
                              {selectedCase.supporting_evidence.map(
                                (item, idx) => (
                                  <li
                                    key={idx}
                                    className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                    <span>{item}</span>
                                  </li>
                                )
                              )}
                            </ul>
                          </div>
                        )}

                        {selectedCase.contradicting_evidence.length > 0 && (
                          <div className="p-3.5 space-y-2">
                            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                              What is still uncertain
                            </h4>
                            <ul className="space-y-1.5">
                              {selectedCase.contradicting_evidence.map(
                                (item, idx) => (
                                  <li
                                    key={idx}
                                    className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed"
                                  >
                                    <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                                    <span>{item}</span>
                                  </li>
                                )
                              )}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}

                  {/* Other Possibilities */}
                  {selectedCase &&
                    Array.isArray(selectedCase.alternative_hypotheses) &&
                    selectedCase.alternative_hypotheses.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                          Other possibilities
                        </h4>
                        <div className="bw-group divide-y divide-slate-900/[0.06]">
                          {selectedCase.alternative_hypotheses.map(
                            (alt, idx) => {
                              const am =
                                VERDICT_META[alt.verdict] ||
                                VERDICT_META.INCONCLUSIVE;
                              const pct = Math.round(
                                (alt.likelihood || 0) * 100
                              );
                              return (
                                <div key={idx} className="px-3.5 py-3 space-y-1">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-semibold text-slate-900">
                                      {am.label}
                                    </span>
                                    <span className="font-semibold text-slate-600 tabular-nums">
                                      {pct}%
                                    </span>
                                  </div>
                                  {alt.reason && (
                                    <p className="text-xs text-slate-500 leading-snug">
                                      {alt.reason}
                                    </p>
                                  )}
                                </div>
                              );
                            }
                          )}
                        </div>
                      </div>
                    )}

                  {/* Human-Readable Automated Checks */}
                  {readableChecks.length > 0 && (
                    <div className="space-y-2 pb-2">
                      <h4 className="px-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Automated checks ({readableChecks.length})
                      </h4>
                      <div className="bw-group divide-y divide-slate-900/[0.06]">
                        {readableChecks.map((check) => (
                          <div
                            key={check.key}
                            className="px-3.5 py-3 flex items-start justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900">
                                {check.label}
                              </p>
                              <p className="text-xs text-slate-500 leading-snug mt-0.5">
                                {check.detail}
                              </p>
                            </div>
                            <span className="shrink-0 px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-slate-100/90 text-slate-700 border border-slate-900/[0.06]">
                              {check.status}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
