import { NextResponse } from "next/server";

const CABLE_GEO_URL =
  "https://www.submarinecablemap.com/api/v3/cable/cable-geo.json";

export async function GET() {
  try {
    const res = await fetch(CABLE_GEO_URL, {
      next: { revalidate: 86400 },
    });
    if (!res.ok) {
      return NextResponse.json({ error: "Upstream cable feed failed" }, { status: 502 });
    }
    const geojson = await res.json();
    return NextResponse.json(geojson);
  } catch {
    return NextResponse.json({ error: "Unable to fetch cable GeoJSON" }, { status: 502 });
  }
}
