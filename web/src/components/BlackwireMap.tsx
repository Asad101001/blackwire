"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { AlertCircle, Cable, LocateFixed } from "lucide-react";
import type { IncidentRow } from "@/lib/supabase";

const COUNTRY_COORDS: Record<string, [number, number]> = {
  PK: [67.0, 24.86],
  IN: [72.87, 19.07],
  EG: [29.92, 31.2],
  SD: [37.22, 19.61],
  IR: [56.27, 27.18],
  NG: [3.39, 6.45],
  GH: [-0.19, 5.56],
  ZA: [18.42, -33.92],
  KE: [39.67, -4.04],
  TO: [-175.2, -21.14],
  VN: [106.63, 10.82],
  ID: [106.85, -6.2],
  BD: [91.78, 22.35],
  LB: [35.5, 33.89],
  YE: [45.03, 12.78],
};

const CABLE_GEO_URL = "/api/cables";
const DEFAULT_CENTER: [number, number] = [48, 20];
const DEFAULT_ZOOM = 2.15;

interface Props {
  incidents: IncidentRow[];
  selectedId: string | null;
  onSelect: (incidentId: string) => void;
}

export function BlackwireMap({ incidents, selectedId, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const [showCables, setShowCables] = useState(true);
  const [cableCount, setCableCount] = useState<number | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        attributionControl: { compact: true },
      });
    } catch (err) {
      setMapError(
        err instanceof Error
          ? `Interactive map unavailable in this browser (${err.message}).`
          : "Interactive map unavailable in this browser (WebGL disabled)."
      );
      return;
    }

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "bottom-left"
    );

    map.on("error", () => {
      // Keep UI responsive on individual tile or overlay errors
    });

    map.on("load", async () => {
      try {
        const res = await fetch(CABLE_GEO_URL);
        if (!res.ok) return;
        const geojson = await res.json();
        const count = Array.isArray(geojson?.features) ? geojson.features.length : 0;
        setCableCount(count);
        map.addSource("subsea-cables", { type: "geojson", data: geojson });
        map.addLayer({
          id: "subsea-cables-line",
          type: "line",
          source: "subsea-cables",
          paint: {
            "line-color": "#0284C7",
            "line-width": 1.35,
            "line-opacity": 0.42,
          },
        });
      } catch {
        // Keep basemap functional if cable feed is temporarily unreachable
      }
    });

    mapRef.current = map;
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      try {
        map.remove();
      } catch {
        // Ignore teardown errors
      }
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("subsea-cables-line")) return;
    map.setLayoutProperty(
      "subsea-cables-line",
      "visibility",
      showCables ? "visible" : "none"
    );
  }, [showCables]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    for (const inc of incidents) {
      const iso = (inc.country_iso || inc.entity_id || "").toUpperCase();
      const coords = COUNTRY_COORDS[iso];
      if (!coords) continue;

      const isSelected = inc.incident_id === selectedId;
      const isActive = inc.status === "open" || inc.status === "investigating";
      const color = isSelected ? "#0284C7" : isActive ? "#E11D48" : "#0F172A";

      const el = document.createElement("div");
      el.className = "bw-pin";
      el.style.backgroundColor = color;
      el.style.color = color;
      el.title = `${inc.title} (${iso})`;
      el.addEventListener("click", () => {
        onSelect(inc.incident_id);
        map.flyTo({ center: coords, zoom: 4.5, duration: 900, essential: true });
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat(coords)
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [incidents, selectedId, onSelect]);

  const handleResetView = () => {
    mapRef.current?.flyTo({
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      duration: 800,
      essential: true,
    });
  };

  if (mapError) {
    return (
      <div className="w-full h-full min-h-[440px] bg-[#F1F5F9] flex items-center justify-center p-6">
        <div className="max-w-md bg-white border border-[#E2E6EC] p-5 shadow-sm space-y-2 text-center">
          <AlertCircle className="w-6 h-6 text-[#64748B] mx-auto" />
          <h3 className="text-sm font-semibold text-[#0F172A]">
            Map preview unavailable
          </h3>
          <p className="text-xs text-[#64748B] leading-relaxed">{mapError}</p>
          <p className="text-xs text-[#475569]">
            All outage reports, filters, and case dossiers in the right panel remain fully interactive.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full min-h-[440px] bg-[#E8EEF3]">
      <div ref={containerRef} className="w-full h-full min-h-[440px]" />

      {/* Top-left floating map controls */}
      <div className="absolute top-4 left-4 flex items-center gap-2 z-10">
        <button
          type="button"
          onClick={() => setShowCables((v) => !v)}
          className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium border bg-white/95 backdrop-blur transition shadow-sm ${
            showCables
              ? "border-[#0284C7] text-[#0369A1]"
              : "border-[#CBD5E1] text-[#475569] hover:text-[#0F172A]"
          }`}
        >
          <Cable className="w-3.5 h-3.5" />
          <span>Subsea Cables{cableCount ? ` (${cableCount})` : ""}</span>
        </button>

        <button
          type="button"
          onClick={handleResetView}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#CBD5E1] bg-white/95 backdrop-blur text-[#334155] hover:text-[#0F172A] hover:border-[#94A3B8] transition shadow-sm"
          title="Reset global view"
        >
          <LocateFixed className="w-3.5 h-3.5" />
          <span>Global</span>
        </button>
      </div>

      {/* Plain-English map helper */}
      <div className="hidden md:block absolute top-4 right-4 z-10 max-w-xs bg-white/95 backdrop-blur border border-[#E2E6EC] px-3.5 py-2.5 shadow-sm text-[11px] text-[#475569] leading-relaxed">
        <span className="font-semibold text-[#0F172A]">How to read this map:</span>{" "}
        Blue lines are real undersea fiber cables carrying global internet traffic. Click any dot to see what went down and the most likely reason.
      </div>

      {/* Bottom-right crisp legend */}
      <div className="absolute bottom-4 right-4 z-10 bg-white/95 backdrop-blur border border-[#E2E6EC] px-3 py-2 shadow-sm flex items-center gap-4 text-[11px] text-[#475569]">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7] inline-block" />
          Selected
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#E11D48] inline-block" />
          Active
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#0F172A] inline-block" />
          Resolved
        </span>
        <span className="hidden sm:flex items-center gap-1.5 border-l border-[#E2E6EC] pl-3">
          <span className="w-4 h-0.5 bg-[#0284C7]/60 inline-block" />
          Fiber routes
        </span>
      </div>
    </div>
  );
}
