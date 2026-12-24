"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { AlertCircle } from "lucide-react";
import type { IncidentRow } from "@/lib/supabase";

export const COUNTRY_COORDS: Record<string, [number, number]> = {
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
const DEFAULT_CENTER: [number, number] = [44, 18];
const DEFAULT_ZOOM = 2.05;
const BASEMAP_STYLE =
  "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";

interface Props {
  incidents: IncidentRow[];
  selectedId: string | null;
  onSelect: (incidentId: string) => void;
  showCables: boolean;
  resetSignal: number;
  onCableCount?: (count: number) => void;
}

export function BlackwireMap({
  incidents,
  selectedId,
  onSelect,
  showCables,
  resetSignal,
  onCableCount,
}: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const onCableCountRef = useRef(onCableCount);
  const [mapError, setMapError] = useState<string | null>(null);

  onCableCountRef.current = onCableCount;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: el,
        style: BASEMAP_STYLE,
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        minZoom: 1.1,
        maxZoom: 8,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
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
        const count = Array.isArray(geojson?.features)
          ? geojson.features.length
          : 0;
        onCableCountRef.current?.(count);

        map.addSource("subsea-cables", { type: "geojson", data: geojson });

        // Soft outer glow halo for depth and legibility over ocean tiles
        map.addLayer({
          id: "subsea-cables-glow",
          type: "line",
          source: "subsea-cables",
          layout: {
            "line-cap": "round",
            "line-join": "round",
            visibility: "visible",
          },
          paint: {
            "line-color": "#38BDF8",
            "line-width": ["interpolate", ["linear"], ["zoom"], 1, 2.2, 5, 4.2],
            "line-opacity": 0.24,
          },
        });

        // Crisp core fiber route line
        map.addLayer({
          id: "subsea-cables-line",
          type: "line",
          source: "subsea-cables",
          layout: {
            "line-cap": "round",
            "line-join": "round",
            visibility: "visible",
          },
          paint: {
            "line-color": "#0369A1",
            "line-width": ["interpolate", ["linear"], ["zoom"], 1, 0.9, 5, 2.0],
            "line-opacity": 0.72,
          },
        });
      } catch {
        // Keep basemap functional if cable feed is temporarily unreachable
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(el);

    mapRef.current = map;
    return () => {
      resizeObserver.disconnect();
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

  // Toggle both glow and core cable layers cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const visibility = showCables ? "visible" : "none";
    for (const layerId of ["subsea-cables-glow", "subsea-cables-line"]) {
      if (map.getLayer(layerId)) {
        map.setLayoutProperty(layerId, "visibility", visibility);
      }
    }
  }, [showCables]);

  // Reset camera when header button increments resetSignal
  useEffect(() => {
    if (resetSignal === 0) return;
    mapRef.current?.flyTo({
      center: DEFAULT_CENTER,
      zoom: DEFAULT_ZOOM,
      duration: 650,
      essential: true,
    });
  }, [resetSignal]);

  // Smoothly focus selected incident when chosen from list or URL hash
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedId) return;
    const target = incidents.find((i) => i.incident_id === selectedId);
    if (!target) return;
    const iso = (target.country_iso || target.entity_id || "").toUpperCase();
    const coords = COUNTRY_COORDS[iso];
    if (!coords) return;
    map.flyTo({
      center: coords,
      zoom: Math.max(map.getZoom(), 3.6),
      duration: 700,
      essential: true,
    });
  }, [selectedId, incidents]);

  // Render crisp, non-overlapping incident pins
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

      const el = document.createElement("button");
      el.type = "button";
      el.className = [
        "bw-pin",
        isSelected ? "bw-pin-selected" : "",
        !isSelected && isActive ? "bw-pin-active" : "",
      ]
        .filter(Boolean)
        .join(" ");
      el.style.backgroundColor = color;
      el.setAttribute("aria-label", `${inc.title} (${iso})`);
      el.title = `${inc.title} (${iso})`;
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelect(inc.incident_id);
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat(coords)
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [incidents, selectedId, onSelect]);

  if (mapError) {
    return (
      <div className="w-full h-full bg-slate-100 flex items-center justify-center p-6">
        <div className="max-w-sm bg-white border border-slate-200 rounded-xl p-5 shadow-sm space-y-2 text-center">
          <AlertCircle className="w-6 h-6 text-slate-500 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-900">
            Map preview unavailable
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">{mapError}</p>
          <p className="text-xs text-slate-500">
            Outage reports and automated checks in the side panel remain fully interactive.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full bg-[#DCEBF5]">
      <div ref={containerRef} className="w-full h-full" />

      {/* Unobtrusive bottom-right legend only — zero top-edge collisions */}
      <div className="pointer-events-none absolute bottom-3 right-3 z-10 bg-white/90 border border-white/95 rounded-xl px-3 py-1.5 shadow-md ring-1 ring-slate-900/5 flex items-center gap-3 text-[11px] font-medium text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-600 inline-block" />
          Selected
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" />
          Active
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-slate-900 inline-block" />
          Resolved
        </span>
        <span className="hidden sm:flex items-center gap-1.5 border-l border-slate-200 pl-2.5">
          <span className="w-3.5 h-0.5 rounded-full bg-sky-700 inline-block" />
          Fiber cables
        </span>
      </div>
    </div>
  );
}
