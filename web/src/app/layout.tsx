import type { Metadata } from "next";
import "maplibre-gl/dist/maplibre-gl.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Blackwire | Internet Outage Forensics",
  description:
    "Automated internet-outage forensics correlating BGP routing, subsea cables, seismic activity, and bounded agent investigations.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="antialiased bg-[#070b14] text-slate-100">{children}</body>
    </html>
  );
}
