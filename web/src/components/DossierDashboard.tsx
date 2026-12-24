"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Globe2,
  List,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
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
  { label: string; short: string; pill: string; bar: string }
> = {
  SUBSEA_CABLE_FAULT: {
    label: "Undersea cable cut",
    short: "Cable fault",
    pill: "bg-sky-100/90 text-sky-900 border-sky-200",
    bar: "bg-sky-600",
  },
  UPSTREAM_TRANSIT_OUTAGE: {
    label: "Major provider outage",
    short: "Provider issue",
    pill: "bg-amber-100/90 text-amber-900 border-amber-200",
    bar: "bg-amber-500",
  },
  LOCAL_ISP_OR_POWER: {
    label: "Local ISP or power",
    short: "Local issue",
    pill: "bg-emerald-100/90 text-emerald-900 border-emerald-200",
    bar: "bg-emerald-600",
  },
  SUSPECTED_SHUTDOWN: {
    label: "Suspected shutdown",
    short: "Shutdown",
    pill: "bg-rose-100/90 text-rose-900 border-rose-200",
    bar: "bg-rose-600",
  },
  BGP_ROUTE_LEAK_OR_HIJACK: {
    label: "Routing error",
    short: "Routing issue",
    pill: "bg-violet-100/90 text-violet-900 border-violet-200",
    bar: "bg-violet-600",
  },
  INCONCLUSIVE: {
    label: "Not enough proof yet",
    short: "Unclear",
    pill: "bg-slate-200/80 text-slate-800 border-slate-300",
    bar: "bg-slate-500",
  },
};

function formatDateShort(ts: string): string {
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

type DrawerMode = "list" | "detail";

export function DossierDashboard() {
  const [incidents, setIncidents] = useState<IncidentRow[]>([]);
  const [cases, setCases] = useState<Record<string, CaseFileRow>>({});
  const [scores, setScores] = useState<Record<string, ScorecardRow>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [drawerMode, setDrawerMode] = useState<DrawerMode>("list");
  const [showDemo, setShowDemo] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showWhy, setShowWhy] = useState(true);
  const [showTech, setShowTech] = useState(false);

  const loadData = async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);

    const sb = getSupabaseBrowserClient();
    if (!sb) {
      setError("Supabase public keys are missing.");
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
          sb.schema("gold").from("incidents").select("*").order("start_ts", { ascending: false }).limit(50),
          sb.schema("gold").from("case_files").select("*"),
          sb.schema("gold").from("scorecard").select("*"),
        ]),
        timeout,
      ]);
      if (incRes.error) throw incRes.error;
      const list = (incRes.data || []) as IncidentRow[];
      setIncidents(list);

      const caseMap: Record<string, CaseFileRow> = {};
      for (const c of (caseRes.data || []) as CaseFileRow[]) caseMap[c.incident_id] = c;
      setCases(caseMap);

      const scoreMap: Record<string, ScorecardRow> = {};
      for (const s of (scoreRes.data || []) as ScorecardRow[]) scoreMap[s.incident_id] = s;
      setScores(scoreMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load live data.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    const hash = window.location.hash.slice(1);
    if (hash) {
      setSelectedId(hash);
      setDrawerMode("detail");
      setDrawerOpen(true);
    } else if (typeof window !== "undefined" && window.innerWidth < 1024) {
      // On phones, start with the clean full-screen map visible.
      setDrawerOpen(false);
    }
    loadData();
    const timer = setInterval(() => loadData(true), 60000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (selectedId) window.history.replaceState(null, "", `#${selectedId}`);
  }, [selectedId]);

  const realIncidents = useMemo(() => incidents.filter((i) => !i.is_backtest), [incidents]);
  const liveCount = useMemo(
    () => realIncidents.filter((i) => i.status === "open").length,
    [realIncidents]
  );

  const visibleIncidents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return incidents.filter((inc) => {
      if (!showDemo && inc.is_backtest) return false;
      if (!q) return true;
      const country = COUNTRY_NAMES[(inc.country_iso || "").toUpperCase()] || "";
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
  const selectedCase = selectedIncident ? cases[selectedIncident.incident_id] : null;
  const selectedScore = selectedIncident ? scores[selectedIncident.incident_id] : null;
  const vMeta = selectedCase
    ? VERDICT_META[selectedCase.primary_verdict] || VERDICT_META.INCONCLUSIVE
    : VERDICT_META.INCONCLUSIVE;

  const selectedCountry = selectedIncident
    ? COUNTRY_NAMES[(selectedIncident.country_iso || selectedIncident.entity_id).toUpperCase()] ||
      selectedIncident.country_iso ||
      selectedIncident.entity_id
    : "";

  const openCase = (id: string) => {
    setSelectedId(id);
    setDrawerMode("detail");
    setDrawerOpen(true);
    setShowWhy(true);
    setShowTech(false);
  };

  const copyLink = () => {
    if (!selectedId) return;
    navigator.clipboard
      ?.writeText(`${window.location.origin}${window.location.pathname}#${selectedId}`)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1600);
      });
  };

  return (
    <div className="relative h-[100dvh] w-full overflow-hidden">
      {/* FULL-BLEED LIVE MAP BACKGROUND (Glass refracts directly over cables & map) */}
      <div className="fixed inset-0 z-0">
        <BlackwireMap
          incidents={visibleIncidents}
          selectedId={selectedId}
          onSelect={openCase}
        />
      </div>

      {/* FLOATING TOP BAR (Lightweight frosted pills directly over the map) */}
      <header className="fixed top-3 left-3 right-3 z-30 flex items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto bw-glass-pill rounded-full pl-2 pr-4 py-1.5 flex items-center gap-2.5 max-w-[70%]">
          <div className="w-8 h-8 rounded-full bw-btn-dark text-white flex items-center justify-center shrink-0">
            <Globe2 className="w-4 h-4" />
          </div>
          <div className="leading-tight min-w-0">
            <span className="block text-[13px] font-bold tracking-[0.1em] uppercase text-slate-900">
              Blackwire
            </span>
            <span className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 whitespace-nowrap">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  liveCount > 0 ? "bg-rose-500 animate-pulse" : "bg-emerald-500"
                }`}
              />
              {loading
                ? "Checking..."
                : liveCount > 0
                ? `${liveCount} outage live`
                : "All normal"}
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            aria-label="Refresh data"
            className="bw-glass-pill w-10 h-10 rounded-full flex items-center justify-center text-slate-700 hover:bg-white/90 active:scale-95 transition disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className={`h-10 px-4 rounded-full text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 ${
              drawerOpen
                ? "bw-btn-dark text-white"
                : "bw-glass-pill text-slate-900 hover:bg-white/90"
            }`}
          >
            {drawerOpen ? <X className="w-4 h-4" /> : <List className="w-4 h-4" />}
            <span>{drawerOpen ? "Map" : `Cases (${visibleIncidents.length})`}</span>
          </button>
        </div>
      </header>

      {/* FLOATING GLASS DRAWER (Desktop: Right floating card | Mobile: Bottom sheet) */}
      <aside
        aria-label="Outage cases"
        className={`bw-glass bw-sheet-transition fixed z-20 flex flex-col
          left-3 right-3 bottom-3 max-h-[72dvh] rounded-[28px]
          lg:left-auto lg:right-4 lg:top-16 lg:bottom-4 lg:w-[400px] lg:max-h-none lg:rounded-[28px]
          ${
            drawerOpen
              ? "translate-y-0 lg:translate-x-0 opacity-100 pointer-events-auto"
              : "translate-y-[110%] lg:translate-y-0 lg:translate-x-[115%] opacity-0 pointer-events-none"
          }
        `}
      >
        {/* Mobile grab handle */}
        <div className="lg:hidden flex justify-center pt-2.5 pb-1 shrink-0">
          <div className="w-10 h-1 rounded-full bg-slate-400/50" />
        </div>

        {/* Drawer Header */}
        <div className="px-5 pt-3 lg:pt-5 pb-3 shrink-0 flex items-center justify-between gap-2 border-b border-slate-900/5">
          {drawerMode === "detail" && selectedIncident ? (
            <button
              type="button"
              onClick={() => setDrawerMode("list")}
              className="bw-btn inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold text-slate-800"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All cases
            </button>
          ) : (
            <div className="min-w-0">
              <h2 className="text-[15px] font-bold text-slate-900">Outages</h2>
              <p className="text-[11px] text-slate-600">
                {visibleIncidents.length} shown • tap any pin or card
              </p>
            </div>
          )}

          {drawerMode === "detail" && selectedIncident ? (
            <button
              type="button"
              onClick={copyLink}
              className="bw-btn inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-semibold text-slate-700"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Share
                </>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowDemo((v) => !v)}
              className={`h-8 px-3 rounded-full text-[11px] font-semibold transition ${
                showDemo ? "bw-btn text-slate-700" : "bw-btn-dark text-white"
              }`}
            >
              {showDemo ? "Hide demo" : "Show demo"}
            </button>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto bw-scroll px-5 py-4 space-y-3">
          {drawerMode === "list" && (
            <div key="list" className="bw-rise space-y-3">
              {/* Simple Search */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search country..."
                  className="w-full h-10 pl-10 pr-4 rounded-full text-sm bg-white/75 border border-white/90 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-500/30 transition"
                />
              </div>

              {loading && (
                <div className="space-y-2.5 pt-1">
                  {[1, 2, 3].map((k) => (
                    <div key={k} className="h-20 rounded-2xl bg-white/50 animate-pulse" />
                  ))}
                </div>
              )}

              {error && (
                <div className="rounded-2xl bg-rose-50/90 border border-rose-200 p-4 text-xs text-rose-800 space-y-2">
                  <div className="flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadData()}
                    className="bw-btn px-3 py-1.5 rounded-full font-semibold text-rose-700"
                  >
                    Try again
                  </button>
                </div>
              )}

              {!loading && !error && visibleIncidents.length === 0 && (
                <div className="bw-subcard rounded-2xl p-5 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-800">No outages to show</p>
                  <p className="text-xs text-slate-600">
                    {showDemo
                      ? "Try clearing your search."
                      : "Everything monitored is currently online."}
                  </p>
                  {(searchQuery || !showDemo) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery("");
                        setShowDemo(true);
                      }}
                      className="text-xs font-semibold text-sky-700 hover:underline"
                    >
                      Reset view
                    </button>
                  )}
                </div>
              )}

              {!loading &&
                !error &&
                visibleIncidents.map((inc) => {
                  const cf = cases[inc.incident_id];
                  const meta = cf
                    ? VERDICT_META[cf.primary_verdict] || VERDICT_META.INCONCLUSIVE
                    : null;
                  const country =
                    COUNTRY_NAMES[(inc.country_iso || inc.entity_id).toUpperCase()] ||
                    inc.country_iso ||
                    inc.entity_id;
                  const isLive = inc.status === "open" && !inc.is_backtest;

                  return (
                    <button
                      key={inc.incident_id}
                      type="button"
                      onClick={() => openCase(inc.incident_id)}
                      className="bw-subcard w-full text-left rounded-2xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{country}</span>
                          {isLive && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white">
                              LIVE
                            </span>
                          )}
                          {inc.is_backtest && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-700">
                              Demo
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 leading-snug">{inc.title}</p>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {meta && (
                            <span
                              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${meta.pill}`}
                            >
                              {meta.short}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-500">
                            {formatDateShort(inc.start_ts)} UTC
                          </span>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
            </div>
          )}

          {drawerMode === "detail" && selectedIncident && (
            <div key={selectedIncident.incident_id} className="bw-rise space-y-3.5">
              {/* Header */}
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-sky-700">
                    {selectedCountry}
                  </span>
                  {selectedIncident.is_backtest && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-100/90 text-amber-800 border border-amber-200">
                      Simulated demo
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-bold text-slate-900 leading-snug">
                  {selectedIncident.title}
                </h3>
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {formatDateShort(selectedIncident.start_ts)} UTC
                  </span>
                  <span>Duration: {formatDuration(selectedIncident.start_ts, selectedIncident.end_ts)}</span>
                </p>
              </div>

              {selectedCase ? (
                <>
                  {/* Main Verdict Card (3-second takeaway) */}
                  <div className={`rounded-2xl border p-4 space-y-2.5 ${vMeta.pill}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-base font-bold">{vMeta.label}</span>
                      <span className="text-xs font-mono font-bold">
                        {Math.round(selectedCase.confidence * 100)}% sure
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-white/70 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${vMeta.bar}`}
                        style={{ width: `${Math.round(selectedCase.confidence * 100)}%` }}
                      />
                    </div>
                    <p className="text-xs leading-relaxed opacity-95">
                      {selectedCase.summary}
                    </p>
                  </div>

                  {/* Collapsible Evidence ("Why?") */}
                  <div className="bw-subcard rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowWhy((v) => !v)}
                      className="w-full px-4 py-3 flex items-center justify-between text-left"
                    >
                      <span className="text-xs font-bold text-slate-900">Why we think this</span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${
                          showWhy ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {showWhy && (
                      <div className="px-4 pb-3.5 space-y-2 border-t border-slate-900/5 pt-2.5">
                        {(selectedCase.supporting_evidence || []).map((item, idx) => (
                          <p key={idx} className="flex items-start gap-2 text-xs text-slate-800 leading-relaxed">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </p>
                        ))}
                        {(selectedCase.contradicting_evidence || []).map((item, idx) => (
                          <p key={`c-${idx}`} className="flex items-start gap-2 text-xs text-amber-900 leading-relaxed">
                            <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                            <span>{item}</span>
                          </p>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Collapsible Technical Details (for engineers) */}
                  <div className="bw-subcard rounded-2xl overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowTech((v) => !v)}
                      className="w-full px-4 py-3 flex items-center justify-between text-left"
                    >
                      <span className="text-xs font-semibold text-slate-700">
                        Technical details ({selectedCase.tool_calls_used} checks)
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${
                          showTech ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {showTech && (
                      <div className="px-4 pb-4 pt-2 border-t border-slate-900/5 space-y-2.5">
                        {(selectedCase.alternative_hypotheses || []).map((alt, idx) => (
                          <div key={idx} className="text-xs text-slate-700 flex justify-between gap-2">
                            <span>{VERDICT_META[alt.verdict]?.short || alt.verdict}</span>
                            <span className="font-mono font-semibold">
                              {Math.round((alt.likelihood || 0) * 100)}%
                            </span>
                          </div>
                        ))}
                        <pre className="p-2.5 rounded-xl bg-slate-900/5 text-[10px] font-mono text-slate-700 overflow-x-auto max-h-48">
                          {JSON.stringify(selectedCase.trace_json || [], null, 2)}
                        </pre>
                        {selectedScore && (
                          <p className="text-[11px] text-slate-600">
                            48h check: <strong className="capitalize">{selectedScore.cause_match}</strong>
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="bw-subcard rounded-2xl p-4 text-xs text-slate-600">
                  Still investigating this outage.
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
