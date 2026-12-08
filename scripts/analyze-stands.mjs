// Analyse: welche Gebäude stehen an welcher Spielfeldseite (Tiefe, Höhe)? Hilfe zum Pflegen von data/stadium-designs.json
//   node scripts/analyze-stands.mjs data/stadiums/de-bl1.json [id]
import fs from "node:fs";
import * as turf from "@turf/turf";
import { makeFrame } from "./lib/designer.mjs";
const [file, only] = process.argv.slice(2);
const st = JSON.parse(fs.readFileSync(file, "utf8"));
const num = (v) => (v == null ? null : Number.isFinite(parseFloat(String(v).replace(",", "."))) ? parseFloat(String(v).replace(",", ".")) : null);
for (const s of st) {
  if (only && s.id !== only) continue;
  const osm = JSON.parse(fs.readFileSync(`data/raw/osm/${s.id}.json`, "utf8"));
  const fr = makeFrame([s.lng, s.lat], s.bearing);
  const L = 52.5, W = 34;
  const sides = { main: [], opp: [], endA: [], endB: [], corner: [] };
  for (const el of osm.elements) {
    const t = el.tags || {};
    if (!(t.building || t["building:part"])) continue;
    if (el.type !== "way" || !el.geometry) continue;
    const pts = el.geometry.map((p) => fr.toLocal([p.lon, p.lat]));
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    if (Math.abs(cx) > L + 75 || Math.abs(cy) > W + 75) continue;
    if (Math.abs(cx) < L && Math.abs(cy) < W) continue; // auf dem Feld (Dach/Hülle)
    const h = num(t.height) ?? (num(t["building:levels"]) != null ? num(t["building:levels"]) * 3.2 : null);
    const dx = Math.abs(cx) - L, dy = Math.abs(cy) - W;
    let side = dx > 8 && dy > 8 ? "corner" : dx > dy ? (cx > 0 ? "endA" : "endB") : cy > 0 ? "main" : "opp";
    const depth = side === "endA" || side === "endB" ? Math.max(...pts.map((p) => Math.abs(p[0]))) - L : Math.max(...pts.map((p) => Math.abs(p[1]))) - W;
    const len = side === "endA" || side === "endB" ? Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])) : Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
    sides[side].push(`${t.building || ""}/${t["building:part"] || ""} d${Math.round(depth)} l${Math.round(len)} h${h ?? "?"}${t.min_height ? " b" + t.min_height : ""}`);
  }
  console.log(`\n== ${s.id} (cap ${s.capacity})`);
  for (const [k, v] of Object.entries(sides)) if (v.length) console.log(`  ${k}: ${v.slice(0, 6).join(" | ")}${v.length > 6 ? ` (+${v.length - 6})` : ""}`);
}
