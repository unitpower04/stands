// Baut Stadion-Datensätze inkl. 3D-Modell (GeoJSON) für eine Liga.
//
//   node scripts/build-stadiums.mjs data/bundesliga.json
//
// Quellen:
//  - data/raw/wikidata-venues.json  (Fakten aus Wikidata, siehe scripts/fetch-wikidata.mjs)
//  - OpenStreetMap über Overpass (Cache in data/raw/osm/<id>.json)
// Ergebnis: data/stadiums/<liga>.json
//
// Modell-Logik:
//  1. Hauptspielfeld (leisure=pitch) im Stadion finden
//  2. Stadion-Hülle (leisure=stadium / building=stadium) um das Spielfeld
//  3. Gebäude + building:part darin übernehmen (Höhe, min_height aus OSM)
//  4. Bauteile, die das Spielfeld überdecken, bekommen ein Loch (Schüssel-Form)
//  5. Ohne brauchbare OSM-Daten: generisches Modell aus 4 Tribünen (Größe nach Kapazität)
import fs from "node:fs";
import path from "node:path";
import * as turf from "@turf/turf";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const OVERPASS = process.env.OVERPASS_URL || "https://maps.mail.ru/osm/tools/overpass/api/interpreter";
const UA = "StandsApp/0.1 (groundhopping map; build script)";

const cfgFile = process.argv[2] || "data/bundesliga.json";
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, cfgFile), "utf8"));
const wdRows = JSON.parse(fs.readFileSync(path.join(ROOT, "data/raw/wikidata-venues.json"), "utf8"));
const overrides = fs.existsSync(path.join(ROOT, "data/stadium-overrides.json"))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, "data/stadium-overrides.json"), "utf8"))
  : {};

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
      return json;
    } catch (e) {
      console.warn(`  Overpass ${id} Versuch ${i + 1}: ${e.message}`);
      await sleep(8000 * (i + 1));
    }
  }
  throw new Error(`Overpass fehlgeschlagen: ${id}`);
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

function capScale(cap) {
  return Math.min(Math.max((cap || 20000) / 80000, 0.15), 1);
}

// Tribüne in Ränge zerlegen: zum Spielfeld hin niedriger, darüber ein schwebendes Dach
function tiered(f, H, pitch, withRoof) {
  const res = [];
  const cache = new Map();
  const B = (d) => {
    if (!cache.has(d)) cache.set(d, turf.buffer(pitch, d, { units: "meters" }));
    return cache.get(d);
  };
  const safe = (fn) => {
    try {
      return fn();
    } catch {
      return null;
    }
  };
  for (const [d0, d1, fac] of [
    [0, 11, 0.32],
    [11, 19, 0.64],
  ]) {
    const band = safe(() => turf.difference(turf.featureCollection([B(d1), B(d0)])));
    const piece = band && safe(() => turf.intersect(turf.featureCollection([f, band])));
    if (piece && turf.area(piece) > 20) res.push({ geom: piece, h: H * fac, b: 0, k: "stand" });
  }
  const outer = safe(() => turf.difference(turf.featureCollection([f, B(19)])));
  if (outer && turf.area(outer) > 20) res.push({ geom: outer, h: H, b: 0, k: "stand" });
  if (!res.length) res.push({ geom: f, h: H, b: 0, k: "stand" });
  if (withRoof && H >= 12) {
    const roof = safe(() => turf.difference(turf.featureCollection([f, B(6)])));
    if (roof && turf.area(roof) > 50) res.push({ geom: roof, h: H + 2.6, b: H + 1, k: "roof" });
  }
  return res;
}

// ---------- Modell ----------
function buildModel(osm, center, capacity) {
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
  const out = [];
  const push = ({ geom, h, b, k }) =>
    out.push(turf.feature(round((geom.geometry || geom)), { k, h: Math.round(h * 10) / 10, b: Math.round(b * 10) / 10 }));
  const pitchShape = pitch || rectAround(center, rect.bearing, 105, 68);
  out.push(turf.feature(round(pitchShape.geometry), { k: "pitch", h: 0.4, b: 0 }));

  let source = "generated";
  if (envelope) {
    const env = turf.buffer(envelope, 12, { units: "meters" });
    const cands = feats.filter((f) => {
      const t = f.properties;
      const isB = t.building || t["building:part"];
      if (!isB || t.leisure === "pitch") return false;
      if (["parking", "house", "residential", "garage", "garages", "industrial", "train_station"].includes(t.building)) return false;
      const c = turf.centroid(f);
      if (!turf.booleanPointInPolygon(c, env)) return false;
      if (turf.distance(c, pitchPt, { units: "meters" }) > 210) return false;
      return area(f) > 40;
    });
    const parts = cands.filter((f) => f.properties["building:part"]);
    let used = cands;
    if (parts.length) {
      used = cands.filter((f) => {
        if (f.properties["building:part"]) return true;
        return !parts.some((p) => turf.booleanPointInPolygon(turf.centroid(p), f));
      });
    }
    // Abdeckung prüfen: genug Tribünenfläche rund ums Feld? Sonst lieber generisches Modell.
    const L0 = rect.length || 105;
    const W0 = rect.width || 68;
    const expected = (L0 + 70) * (W0 + 70) - (L0 + 14) * (W0 + 14);
    const covered = used
      .filter((f) => !(f.properties.building === "roof" || f.properties["building:part"] === "roof"))
      .reduce((sum, f) => sum + (turf.booleanPointInPolygon(pitchPt, f) ? area(f) - area(pitchShape) : area(f)), 0);
    const big = covered > expected * 0.3 ? used : [];
    if (process.env.DEBUG) console.log(`  covered ${Math.round(covered)} / expected ${Math.round(expected)}`);
    if (process.env.DEBUG) console.log("  cands:", cands.map((f) => `${f.properties._id}:${f.properties.building || ""}/${f.properties["building:part"] || ""}:${Math.round(area(f))}`).join(" "), "used:", used.length);
    if (big.length) {
      source = "osm";
      const hole = turf.buffer(pitchShape, 3, { units: "meters" });
      const hasRoof = used.some((f) => f.properties.building === "roof" || f.properties["building:part"] === "roof");
      for (const f of used) {
        const t = f.properties;
        const type = t["building:part"] && t["building:part"] !== "yes" ? t["building:part"] : t.building;
        let h = num(t.height);
        const lv = num(t["building:levels"]);
        let b = num(t.min_height) ?? (num(t["building:min_level"]) != null ? num(t["building:min_level"]) * 3.2 : 0);
        if (h == null) {
          if (lv != null) h = lv * 3.2 + b;
          else if (type === "roof") h = b > 0 ? b + 2 : 20;
          else if (type === "stadium") h = 12 + 26 * capScale(capacity);
          else if (type === "grandstand") h = 8 + 18 * capScale(capacity);
          else h = 9;
        }
        if (type === "roof" && b === 0 && t.min_height == null) b = Math.max(h - 3, 0);
        if (b >= h) b = Math.max(h - 1, 0);
        let geom = f;
        // Bauteile über dem Spielfeld aushöhlen (Schüssel)
        if (turf.booleanPointInPolygon(pitchPt, f)) {
          const d = turf.difference(turf.featureCollection([f, hole]));
          if (!d) continue;
          geom = d;
        }
        const kind = type === "roof" ? "roof" : "stand";
        const simple = turf.simplify(geom, { tolerance: 0.000004, highQuality: false });
        // Nur einfache Umrisse (ohne OSM-3D-Bauteile) bekommen Ränge + Dach
        const near = turf.booleanIntersects(simple, turf.buffer(pitchShape, 25, { units: "meters" }));
        if (kind === "stand" && !parts.length && b === 0 && h >= 8 && near) {
          for (const p of tiered(simple, h, pitchShape, !hasRoof)) push(p);
        } else push({ geom: simple, h, b, k: kind });
      }
    }
  }

  if (source === "generated") {
    // Generisches Modell: Tribünen rund ums Spielfeld (große Stadien geschlossen, kleine ohne Ecken)
    const sc = capScale(capacity);
    const gap = 6;
    const depth = 16 + 24 * sc;
    const h = 9 + 22 * sc;
    const L = rect.length || 105;
    const W = rect.width || 68;
    const inner = rectAround(pitchCenter, rect.bearing, L + gap * 2, W + gap * 2);
    const outer = rectAround(pitchCenter, rect.bearing, L + (gap + depth) * 2, W + (gap + depth) * 2);
    const ring = turf.difference(turf.featureCollection([outer, inner]));
    const field = rectAround(pitchCenter, rect.bearing, L, W);
    if (sc > 0.28) {
      for (const p of tiered(ring, h, field, true)) push(p);
    } else {
      const cut = (a, b2) => turf.intersect(turf.featureCollection([ring, rectAround(pitchCenter, rect.bearing, a, b2)]));
      const sides = [cut(L + gap * 2, W + (gap + depth) * 2 + 2), cut(L + (gap + depth) * 2 + 2, W + gap * 2)].filter(Boolean);
      for (const sd of sides) for (const p of tiered(sd, h, field, true)) push(p);
    }
  }

  return {
    source,
    center: pitchCenter.map((v) => Math.round(v * 1e6) / 1e6),
    bearing: Math.round(rect.bearing),
    model: turf.featureCollection(out),
  };
}

// ---------- Hauptprogramm ----------
const result = [];
for (const club of cfg.clubs) {
  const st = club.stadium;
  if (result.some((r) => r.id === st.id)) continue;
  const wd = wikidataFor(st.dewiki) || {};
  const ov = overrides[st.id] || {};
  const info = { ...wd, ...ov };
  if (info.lat == null) {
    console.warn(`! ${st.id}: keine Koordinaten – übersprungen`);
    continue;
  }
  process.stdout.write(`${st.id} … `);
  const osm = await fetchOsm(st.id, info.lat, info.lng);
  const m = buildModel(osm, [info.lng, info.lat], info.capacity);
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
    model: m.model,
  });
  await sleep(1500);
}

const outFile = path.join(ROOT, "data/stadiums", `${cfg.league.id}.json`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(result));
console.log(`→ ${path.relative(ROOT, outFile)} (${result.length} Stadien, ${(fs.statSync(outFile).size / 1024).toFixed(0)} KB)`);
