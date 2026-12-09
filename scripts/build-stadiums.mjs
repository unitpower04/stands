// Baut Stadion-Datensätze inkl. 3D-Modell (GeoJSON) für eine Liga.
//
//   node scripts/build-stadiums.mjs data/bundesliga.json
//
// Quellen:
//  - data/raw/wikidata-venues.json  (Fakten aus Wikidata, siehe scripts/fetch-wikidata.mjs)
//  - OpenStreetMap über Overpass (Cache in data/raw/osm/<id>.json)
// Ergebnis: data/stadiums/<liga>.json
//
// Modell-Logik ("Lego-Prinzip"):
//  1. Hauptspielfeld (leisure=pitch) im Stadion finden → Mitte + Ausrichtung
//  2. Stadion-Hülle (leisure=stadium / building=stadium) → Außenform als Superellipse, Höhe aus OSM-Tags
//  3. Modell aus wenigen Bausteinen bauen (scripts/lib/designer.mjs): Rasen, Ränge, Fassadenband, Dach
//  4. Markante Merkmale je Stadion aus data/stadium-designs.json (Kuppeldach, Pylonen, Ecktürme, Videowürfel …)
import fs from "node:fs";
import path from "node:path";
import * as turf from "@turf/turf";
import { designStadium, fitOutline, makeFrame } from "./lib/designer.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OVERPASS = process.env.OVERPASS_URL || "https://maps.mail.ru/osm/tools/overpass/api/interpreter";
const UA = "StandsApp/0.1 (groundhopping map; build script)";

const cfgFile = process.argv[2] || "data/bundesliga.json";
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, cfgFile), "utf8"));
const wdRows = JSON.parse(fs.readFileSync(path.join(ROOT, "data/raw/wikidata-venues.json"), "utf8"));
const overrides = fs.existsSync(path.join(ROOT, "data/stadium-overrides.json"))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, "data/stadium-overrides.json"), "utf8"))
  : {};

const designs = JSON.parse(fs.readFileSync(path.join(ROOT, "data/stadium-designs.json"), "utf8"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Wikidata-Zeilen zusammenfassen ----------
function wikidataFor(title) {
  const rows = wdRows.filter((r) => r.title === title);
  if (!rows.length) return null;
  const first = (k) => rows.map((r) => r[k]).find((v) => v != null && v !== "");
  const all = (k) => [...new Set(rows.map((r) => r[k]).filter(Boolean))];
  const coord = first("coord")?.match(/Point\(([-\d.]+) ([-\d.]+)\)/);
  const caps = all("cap").map(Number).filter(Boolean);
  const image = first("image");
  return {
    wikidata: first("venue")?.split("/").pop(),
    label: first("venueLabel"),
    lng: coord ? Number(coord[1]) : null,
    lat: coord ? Number(coord[2]) : null,
    capacity: caps.length ? Math.max(...caps) : null,
    opened: first("opened") ? Number(first("opened").slice(0, 4)) : null,
    architect: all("architectLabel").filter((a) => !/^Q\d+$/.test(a)).join(", ") || null,
    owner: all("ownerLabel").filter((a) => !/^Q\d+$/.test(a)).join(", ") || null,
    cost_eur: first("costUnitLabel") === "Euro" && first("cost") ? Number(first("cost")) : null,
    address: first("address")?.replace(/<br\s*\/?>/g, ", ") || null,
    website: (all("website").find((w) => !/\/(ar|cn|en)\/?$/.test(w)) || first("website")) ?? null,
    image: image ? decodeURIComponent(image.split("Special:FilePath/").pop()) : null,
    commons: first("commons") || null,
    district: first("cityLabel") || null,
  };
}

// ---------- Overpass ----------
async function fetchOsm(id, lat, lng) {
  const file = path.join(ROOT, "data/raw/osm", `${id}.json`);
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const dLat = 0.0045;
  const dLng = 0.0045 / Math.cos((lat * Math.PI) / 180);
  const bbox = [lat - dLat, lng - dLng, lat + dLat, lng + dLng].map((v) => v.toFixed(5)).join(",");
  const q = `[out:json][timeout:60][bbox:${bbox}];(nwr[leisure~"^(stadium|pitch|sports_centre)$"];way[building];way["building:part"];relation[building];relation["building:part"];);out body geom;`;
  for (let i = 0; i < 5; i++) {
    try {
      const res = await fetch(`${OVERPASS}?data=${encodeURIComponent(q)}`, { headers: { "User-Agent": UA } });
      const txt = await res.text();
      if (!res.ok || !txt.startsWith("{")) throw new Error(`HTTP ${res.status}`);
      const json = JSON.parse(txt);
      fs.writeFileSync(file, JSON.stringify(json));
      await sleep(1500); // Overpass schonen
      return json;
    } catch (e) {
      console.warn(`  Overpass ${id} Versuch ${i + 1}: ${e.message}`);
      await sleep(8000 * (i + 1));
    }
  }
  console.warn(`  Overpass ${id} nicht erreichbar – Modell ohne OSM-Ausrichtung`);
  return { elements: [] };
}

// ---------- Geometrie ----------
const key = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
const toLL = (g) => g.map((p) => [p.lon, p.lat]);

function joinRings(segments) {
  const segs = segments.map((s) => s.slice());
  const rings = [];
  while (segs.length) {
    let ring = segs.shift();
    let guard = 0;
    while (key(ring[0]) !== key(ring[ring.length - 1]) && guard++ < 500) {
      const end = key(ring[ring.length - 1]);
      const idx = segs.findIndex((s) => key(s[0]) === end || key(s[s.length - 1]) === end);
      if (idx < 0) break;
      let s = segs.splice(idx, 1)[0];
      if (key(s[0]) !== end) s = s.reverse();
      ring = ring.concat(s.slice(1));
    }
    if (ring.length >= 4 && key(ring[0]) === key(ring[ring.length - 1])) rings.push(ring);
  }
  return rings;
}

function elementToFeature(el) {
  try {
    if (el.type === "way" && el.geometry?.length >= 4) {
      const ring = toLL(el.geometry);
      if (key(ring[0]) !== key(ring[ring.length - 1])) return null;
      return turf.polygon([ring], { ...el.tags, _id: `w${el.id}` });
    }
    if (el.type === "relation" && el.members) {
      const outer = joinRings(el.members.filter((m) => m.type === "way" && m.geometry && m.role !== "inner").map((m) => toLL(m.geometry)));
      const inner = joinRings(el.members.filter((m) => m.type === "way" && m.geometry && m.role === "inner").map((m) => toLL(m.geometry)));
      if (!outer.length) return null;
      const polys = outer.map((o) => {
        const op = turf.polygon([o]);
        return [o, ...inner.filter((r) => turf.booleanPointInPolygon(turf.point(r[0]), op))];
      });
      return polys.length === 1
        ? turf.polygon(polys[0], { ...el.tags, _id: `r${el.id}` })
        : turf.multiPolygon(polys, { ...el.tags, _id: `r${el.id}` });
    }
  } catch {
    /* kaputte Geometrie ignorieren */
  }
  return null;
}

const num = (v) => {
  if (v == null) return null;
  const n = parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

function minRotatedRect(feature) {
  // kleinstes gedrehtes Rechteck um die konvexe Hülle -> Ausrichtung des Spielfelds
  const hull = turf.convex(feature) || feature;
  const c = turf.centroid(feature).geometry.coordinates;
  const ring = hull.geometry.coordinates[0];
  let best = null;
  for (let i = 0; i < ring.length - 1; i++) {
    const bearing = turf.bearing(ring[i], ring[i + 1]);
    const rot = turf.transformRotate(hull, -bearing, { pivot: c });
    const [minX, minY, maxX, maxY] = turf.bbox(rot);
    const w = turf.distance([minX, minY], [maxX, minY], { units: "meters" });
    const h = turf.distance([minX, minY], [minX, maxY], { units: "meters" });
    if (!best || w * h < best.area) best = { area: w * h, bearing, w, h };
  }
  if (!best) return { bearing: 0, length: 105, width: 68, center: c };
  // Längsachse bestimmen
  const along = best.h > best.w ? best.bearing : best.bearing + 90;
  return { bearing: ((along % 180) + 180) % 180, length: Math.max(best.w, best.h), width: Math.min(best.w, best.h), center: c };
}

function rectAround(center, bearing, length, width) {
  // Rechteck: Länge entlang 'bearing'
  const hl = length / 2;
  const hw = width / 2;
  const p = (a, b) => {
    const m = turf.destination(center, a, bearing, { units: "meters" });
    return turf.destination(m, b, bearing + 90, { units: "meters" }).geometry.coordinates;
  };
  const ring = [p(hl, hw), p(hl, -hw), p(-hl, -hw), p(-hl, hw)];
  ring.push(ring[0]);
  return turf.polygon([ring]);
}

function round(geom) {
  const r = (c) => (typeof c[0] === "number" ? [Math.round(c[0] * 1e6) / 1e6, Math.round(c[1] * 1e6) / 1e6] : c.map(r));
  return { ...geom, coordinates: r(geom.coordinates) };
}


// Größte Tribünentiefe je Spielfeldseite laut OSM (nur längere Gebäude)
function sideDepths(feats, frame) {
  const L = 52.5;
  const W = 34;
  const out = { main: 0, opp: 0, endA: 0, endB: 0 };
  for (const f of feats) {
    const t = f.properties;
    if (!(t.building || t["building:part"]) || f.geometry.type !== "Polygon") continue;
    const pts = f.geometry.coordinates[0].map(frame.toLocal);
    const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    if (Math.abs(cx) > L + 70 || Math.abs(cy) > W + 70 || (Math.abs(cx) < L && Math.abs(cy) < W)) continue;
    const dx = Math.abs(cx) - L;
    const dy = Math.abs(cy) - W;
    if (dx > 8 && dy > 8) continue;
    const end = dx > dy;
    const span = end ? Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])) : Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
    if (span < 30) continue;
    const depth = end ? Math.max(...pts.map((p) => Math.abs(p[0]))) - L : Math.max(...pts.map((p) => Math.abs(p[1]))) - W;
    if (depth > 70) continue;
    const k = end ? (cx > 0 ? "endA" : "endB") : cy > 0 ? "main" : "opp";
    out[k] = Math.max(out[k], depth);
  }
  return out;
}

// Größere Tribüne laut Design auf die Seite legen, auf der OSM die tiefere Tribüne zeigt
function orientStands(design, osm) {
  const st = { ...design.stands };
  const size = (v) => (v ? v[0] * v[1] : 0);
  const swap = (a, b) => {
    if (Math.abs(osm[a] - osm[b]) < 3 || size(st[a]) === size(st[b])) return;
    if (size(st[a]) > size(st[b]) !== osm[a] > osm[b]) [st[a], st[b]] = [st[b], st[a]];
  };
  swap("main", "opp");
  swap("endA", "endB");
  if (process.env.DEBUG) console.log("  osm-Tiefen", osm);
  return { ...design, stands: st };
}

function buildModel(osm, center, capacity, design = {}) {
  const feats = osm.elements.map(elementToFeature).filter(Boolean);
  const centerPt = turf.point(center);
  const area = (f) => turf.area(f);

  // Hüllen ohne Löcher (Ring-Stadien haben das Spielfeld im "Loch")
  const filled = (f) =>
    f.geometry.type === "Polygon"
      ? turf.polygon([f.geometry.coordinates[0]], f.properties)
      : turf.multiPolygon(f.geometry.coordinates.map((p) => [p[0]]), f.properties);
  const stadiumPolys = feats
    .filter((f) => f.properties.leisure === "stadium" || f.properties.building === "stadium")
    .map(filled)
    .filter((f) => area(f) > 8000);
  const pitches = feats.filter((f) => {
    const t = f.properties;
    if (t.leisure !== "pitch") return false;
    if (t.sport && !/soccer|football/.test(t.sport)) return false;
    const a = area(f);
    return a > 4500 && a < 14000;
  });

  const dist = (f) => turf.distance(centerPt, turf.centroid(f), { units: "meters" });
  // 1. Stadion-Hülle: enthält den Wikidata-Punkt, sonst die nächste (max. 200 m)
  const containing = stadiumPolys.filter((s) => turf.booleanPointInPolygon(centerPt, s));
  const mainStadium =
    containing.sort((a, b) => area(a) - area(b))[0] ||
    stadiumPolys.filter((s) => dist(s) < 200).sort((a, b) => dist(a) - dist(b))[0] ||
    null;
  // 2. Spielfeld in dieser Hülle
  const inMain = (f) => mainStadium && turf.booleanPointInPolygon(turf.centroid(f), mainStadium);
  let pitch = mainStadium
    ? pitches.filter(inMain).sort((a, b) => dist(a) - dist(b))[0] || null
    : pitches.filter((p) => dist(p) < 150).sort((a, b) => dist(a) - dist(b))[0] || null;
  let rect;
  if (pitch) rect = minRotatedRect(pitch);
  else if (mainStadium) {
    // kein Spielfeld eingetragen (z. B. herausfahrbarer Rasen): Ausrichtung aus der Hülle
    const r = minRotatedRect(mainStadium);
    rect = { ...r, length: 105, width: 68 };
    pitch = rectAround(r.center, r.bearing, 105, 68);
  } else rect = { bearing: 0, length: 105, width: 68, center };
  const inStadium = inMain;

  const pitchCenter = turf.centroid(pitch || turf.point(center)).geometry.coordinates;
  const pitchPt = turf.point(pitchCenter);

  const envelopes = stadiumPolys
    .filter((s) => turf.booleanPointInPolygon(pitchPt, s))
    .sort((a, b) => area(a) - area(b));
  const envelope = mainStadium && turf.booleanPointInPolygon(pitchPt, mainStadium) ? mainStadium : envelopes[0] || null;

  if (process.env.DEBUG) {
    console.log("\n  stadiumPolys:", stadiumPolys.map((f) => `${f.properties._id}:${Math.round(area(f))}`).join(" "));
    console.log("  pitches:", pitches.map((f) => `${f.properties._id}:${Math.round(area(f))}:${Math.round(dist(f))}m:${inStadium(f)}`).join(" "));
    console.log("  allSoccerPitches:", feats.filter((f) => f.properties.leisure === "pitch").map((f) => `${f.properties._id}:${Math.round(area(f))}:${Math.round(dist(f))}m`).join(" "));
    console.log("  pitch:", pitch?.properties._id, "envelope:", envelope?.properties._id);
  }

  // Stilisiertes Modell ("Lego-Prinzip"): OSM liefert nur Lage, Ausrichtung, Umriss und Höhe,
  // die Form selbst kommt aus wenigen Bausteinen (scripts/lib/designer.mjs) + Design je Stadion.
  const frame = makeFrame(pitchCenter, rect.bearing);
  let outline = null;
  let osmHeight = null;
  if (envelope) {
    const ring = (envelope.geometry.type === "Polygon" ? envelope.geometry.coordinates : envelope.geometry.coordinates.sort((x, y) => y[0].length - x[0].length)[0])[0];
    outline = fitOutline(ring.map(frame.toLocal));
    const env = turf.buffer(envelope, 5, { units: "meters" });
    const hs = feats
      .filter((f) => (f.properties.building || f.properties["building:part"]) && turf.booleanPointInPolygon(turf.centroid(f), env))
      .map((f) => num(f.properties.height) ?? (num(f.properties["building:levels"]) != null ? num(f.properties["building:levels"]) * 3.2 : null))
      .filter((h) => h != null && h < 80);
    if (hs.length) osmHeight = Math.max(...hs);
  }
  const source = envelope ? "osm" : "generated";
  if (design.shape === "box" && design.stands) design = orientStands(design, sideDepths(feats, frame));
  const out = designStadium({ center: pitchCenter, bearing: rect.bearing, capacity, outline, osmHeight, pitchSize: [rect.length, rect.width] }, design);
  if (process.env.DEBUG) console.log("  outline", outline, "osmHeight", osmHeight);

  return {
    source,
    center: pitchCenter.map((v) => Math.round(v * 1e6) / 1e6),
    bearing: Math.round(rect.bearing),
    model: turf.featureCollection(out),
  };
}

// Grundstruktur ohne eigenes Design: nach Kapazität (große Stadien geschlossen, kleine mit Haupttribüne + Stehrängen + Flutlicht)
function autoDesign(cap) {
  const c = cap || 5000;
  if (c >= 25000) return { shape: "box", corners: "closed", stands: { main: [28, 26], opp: [26, 24], endA: [24, 22], endB: [24, 22] } };
  if (c >= 12000) return { shape: "box", corners: "open", stands: { main: [22, 20], opp: [18, 16], endA: [16, 12], endB: [16, 12] }, lights: { h: 40 } };
  if (c >= 5000) return { shape: "box", corners: "open", stands: { main: [16, 13], opp: [12, 8], endA: [10, 6, 0], endB: [10, 6, 0] }, lights: { h: 32 } };
  return { shape: "box", corners: "open", gap: [8, 6], stands: { main: [12, 9], opp: [7, 4, 0], endA: [6, 3, 0], endB: [0, 0] }, lights: { h: 26 } };
}

// ---------- Hauptprogramm ----------
const result = [];
// Vereinsstadien + Zusatzstadien (z. B. frühere Heimstätten wie das Olympiastadion München)
const entries = [...cfg.clubs.map((club) => ({ club, st: club.stadium })), ...(cfg.extra_stadiums || []).map((st) => ({ club: { city: st.city }, st }))];
for (const { club, st } of entries) {
  if (!st || result.some((r) => r.id === st.id)) continue;
  const wd = wikidataFor(st.dewiki) || {};
  const ov = overrides[st.id] || {};
  const info = { ...wd, ...ov };
  if (st.capacity) info.capacity = st.capacity; // aktuelle Kapazität aus der Liga-Datei (Wikipedia-Saisonartikel)
  if (info.lat == null) {
    console.warn(`! ${st.id}: keine Koordinaten – übersprungen`);
    continue;
  }
  process.stdout.write(`${st.id} … `);
  const osm = await fetchOsm(st.id, info.lat, info.lng);
  const m = buildModel(osm, [info.lng, info.lat], info.capacity, designs[st.id] || autoDesign(info.capacity));
  console.log(`${m.source}, ${m.model.features.length} Bauteile`);
  result.push({
    id: st.id,
    name: ov.name || st.name || st.dewiki.replace(/\s*\(.*\)$/, ""),
    city: club.city,
    country: cfg.league.country,
    lat: m.center[1],
    lng: m.center[0],
    bearing: m.bearing,
    capacity: info.capacity ?? null,
    opened: info.opened ?? null,
    architect: info.architect ?? null,
    owner: info.owner ?? null,
    cost_eur: info.cost_eur ?? null,
    address: info.address ?? null,
    website: info.website ?? null,
    wikidata: info.wikidata ?? null,
    wikipedia_de: st.dewiki,
    commons_category: info.commons ?? null,
    image: info.image ?? null,
    model_source: m.source,
    historic: !!st.historic,
    model: m.model,
  });
}

const outFile = path.join(ROOT, "data/stadiums", `${cfg.league.id}.json`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(result));
console.log(`→ ${path.relative(ROOT, outFile)} (${result.length} Stadien, ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB)`);
