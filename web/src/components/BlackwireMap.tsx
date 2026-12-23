"use client";

import { useEffect, useRef } from "react";
import maplibregl from "maplibre-gl";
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

const CABLE_GEO_URL =
  "https://www.submarinecablemap.com/api/v3/cable/cable-geo.json";

interface Props {
  incidents: IncidentRow[];
  selectedId: string | null;
  onSelect: (incidentId: string) => void;
}

export function BlackwireMap({ incidents, selectedId, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json",
      center: [52, 22],
      zoom: 2.3,
      attributionControl: true,
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-left");

    map.on("load", async () => {
      try {
        const res = await fetch(CABLE_GEO_URL);
        if (!res.ok) return;
        const geojson = await res.json();
        map.addSource("subsea-cables", { type: "geojson", data: geojson });
        map.addLayer({
          id: "subsea-cables-glow",
          type: "line",
          source: "subsea-cables",
          paint: {
            "line-color": "#0ea5e9",
            "line-width": 1.6,
            "line-opacity": 0.45,
          },
        });
      } catch {
        // Ignore cable overlay error so base map remains usable
      }
    });

    mapRef.current = map;
    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    for (const inc of incidents) {
      const iso = (inc.country_iso || inc.entity_id || "").toUpperCase();
      const coords = COUNTRY_COORDS[iso];
      if (!coords) continue;

      const el = document.createElement("div");
      el.className = "blackwire-pin";
      if (inc.incident_id === selectedId) {
        el.style.background = "#38bdf8";
      }
      el.title = `${inc.title} (${iso})`;
      el.addEventListener("click", () => {
        onSelect(inc.incident_id);
        map.flyTo({ center: coords, zoom: 4.5, essential: true });
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat(coords)
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [incidents, selectedId, onSelect]);

  return <div ref={containerRef} className="w-full h-full min-h-[420px]" />;
}
