// Stilisierte Stadionmodelle ("Lego-Prinzip") aus wenigen Bausteinen.
//
// Lokales Koordinatensystem in Metern: Ursprung = Spielfeldmitte, x = Längsachse des Spielfelds, y = quer dazu.
// Formen sind Superellipsen |x/a|^n + |y/b|^n = 1  (n=2 Ellipse … n≈10 Rechteck mit runden Ecken).
//
// Feature-Arten (Property k): pitch, pitch2 (Rasenstreifen), stand, roof, facade, tower, pylon, cube, bank
// Jedes Feature hat h (Oberkante) und b (Unterkante) in Metern.

const R_LAT = 110540;
const R_LNG = 111320;

export function makeFrame(center, bearingDeg) {
  const [lng0, lat0] = center;
  const th = (bearingDeg * Math.PI) / 180;
  const s = Math.sin(th);
  const c = Math.cos(th);
  const k = Math.cos((lat0 * Math.PI) / 180) * R_LNG;
  return {
    toLocal([lng, lat]) {
      const dE = (lng - lng0) * k;
      const dN = (lat - lat0) * R_LAT;
      return [dE * s + dN * c, dE * c - dN * s];
    },
    toLngLat([x, y]) {
      const dE = x * s + y * c;
      const dN = x * c - y * s;
      return [Math.round((lng0 + dE / k) * 1e7) / 1e7, Math.round((lat0 + dN / R_LAT) * 1e7) / 1e7];
    },
  };
}

/** Punkte einer Superellipse (geschlossener Ring) */
export function superellipse(a, b, n, cx = 0, cy = 0, steps = 64) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    const ct = Math.cos(t);
    const st = Math.sin(t);
    const x = a * Math.sign(ct) * Math.pow(Math.abs(ct), 2 / n);
    const y = b * Math.sign(st) * Math.pow(Math.abs(st), 2 / n);
    pts.push([cx + x, cy + y]);
  }
  pts.push(pts[0]);
  return pts;
}

const rect = (x0, y0, x1, y1) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
  [x0, y0],
];
const reverse = (ring) => ring.slice().reverse();

// Flächenanteil Superellipse / umschließendes Rechteck → Exponent n
function gamma(z) {
  // Lanczos
  const g = 7;
  const p = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  z -= 1;
  let x = p[0];
  for (let i = 1; i < g + 2; i++) x += p[i] / (z + i);
  const t = z + g + 0.5;
  return Math.sqrt(2 * Math.PI) * Math.pow(t, z + 0.5) * Math.exp(-t) * x;
}
const areaRatio = (n) => Math.pow(gamma(1 + 1 / n), 2) / gamma(1 + 2 / n);
export function exponentForRatio(r) {
  let best = 4;
  let err = Infinity;
  for (let n = 2; n <= 12; n += 0.1) {
    const e = Math.abs(areaRatio(n) - r);
    if (e < err) {
      err = e;
      best = n;
    }
  }
  return Math.round(best * 10) / 10;
}

function polyArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length - 1; i++) a += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  return Math.abs(a / 2);
}

/** Außenform aus einem (lokalen) Umriss schätzen */
export function fitOutline(localRing) {
  const xs = localRing.map((p) => p[0]);
  const ys = localRing.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const A = (x1 - x0) / 2;
  const B = (y1 - y0) / 2;
  const n = exponentForRatio(Math.min(polyArea(localRing) / (4 * A * B), 0.99));
  return { A, B, n, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}

const capScale = (cap) => Math.min(Math.max((cap || 20000) / 80000, 0.12), 1);

/**
 * Erzeugt die Bausteine.
 * @param {object} p  { center:[lng,lat], bearing, capacity, outline?:{A,B,n,cx,cy}, osmHeight? }
 * @param {object} d  Design (siehe data/stadium-designs.json)
 */
export function designStadium(p, d = {}) {
  const frame = makeFrame(p.center, p.bearing);
  const sc = capScale(p.capacity);
  const out = [];
  const add = (k, rings, h, b = 0) =>
    out.push({
      type: "Feature",
      geometry: { type: "Polygon", coordinates: rings.map((r) => r.map(frame.toLngLat)) },
      properties: { k, h: Math.round(h * 10) / 10, b: Math.round(b * 10) / 10 },
    });

  // --- Maße ---
  const L = d.pitch?.[0] ?? 105;
  const W = d.pitch?.[1] ?? 68;
  const inner = d.inner ?? [L / 2 + (d.runoffEnd ?? 9), W / 2 + (d.runoffSide ?? 7)];
  const depthDefault = 16 + 26 * sc;
  let o = p.outline && !d.ignoreOutline ? { ...p.outline } : null;
  if (o && (o.A < inner[0] + 8 || o.B < inner[1] + 8 || o.A > inner[0] + 90 || o.B > inner[1] + 90)) o = null;
  const A = d.A ?? o?.A ?? inner[0] + depthDefault;
  const B = d.B ?? o?.B ?? inner[1] + depthDefault;
  const nOut = d.n ?? o?.n ?? 4;
  const nIn = d.nInner ?? Math.max(Math.min(nOut + 2, 10), 4);
  const cx = d.shift?.[0] ?? (o ? Math.max(Math.min(o.cx, 12), -12) : 0);
  const cy = d.shift?.[1] ?? (o ? Math.max(Math.min(o.cy, 12), -12) : 0);
  const H = d.height ?? (p.osmHeight && p.osmHeight > 8 ? Math.min(p.osmHeight, 60) : 12 + 28 * sc);

  // Form bei Anteil t zwischen innen (0) und außen (1), optional nach außen versetzt (off, Meter)
  const shape = (t, off = 0) =>
    superellipse(inner[0] + (A - inner[0]) * t + off, inner[1] + (B - inner[1]) * t + off, nIn + (nOut - nIn) * t, cx * t, cy * t);

  // --- Rasen mit Streifen ---
  const stripes = d.stripes ?? 12;
  for (let i = 0; i < stripes; i++) {
    const x0 = -L / 2 + (L / stripes) * i;
    add(i % 2 ? "pitch2" : "pitch", [rect(x0, -W / 2, x0 + L / stripes, W / 2)], 0.35);
  }

  // --- Tribünen ---
  const tiers = d.tiers ?? (sc > 0.5 ? 3 : 2);
  const tierH = d.tierHeights ?? (tiers === 3 ? [0.38, 0.68, 1] : [0.5, 1]);
  const standTop = H * (d.standRatio ?? 0.82); // Ränge enden unter dem Dach
  if (d.corners === "open") {
    // vier einzelne Tribünen ohne Ecken
    const sides = d.sides ?? {};
    const dEnd = (A - inner[0]) * (sides.endDepth ?? 0.8);
    const dSide = (B - inner[1]) * (sides.sideDepth ?? 1);
    const blocks = [
      { key: "main", r: (t0, t1) => rect(-inner[0] + 4, inner[1] + dSide * t0, inner[0] - 4, inner[1] + dSide * t1), f: sides.main ?? 1 },
      { key: "opp", r: (t0, t1) => rect(-inner[0] + 4, -inner[1] - dSide * t1, inner[0] - 4, -inner[1] - dSide * t0), f: sides.opp ?? 0.85 },
      { key: "endA", r: (t0, t1) => rect(inner[0] + dEnd * t0, -inner[1] + 3, inner[0] + dEnd * t1, inner[1] - 3), f: sides.endA ?? 0.75 },
      { key: "endB", r: (t0, t1) => rect(-inner[0] - dEnd * t1, -inner[1] + 3, -inner[0] - dEnd * t0, inner[1] - 3), f: sides.endB ?? 0.75 },
    ];
    for (const bl of blocks) {
      if (bl.f <= 0) continue;
      for (let i = 0; i < tiers; i++) add("stand", [bl.r(i / tiers, (i + 1) / tiers)], standTop * bl.f * tierH[i]);
      if (d.roof !== "none") add("roof", [bl.r(0.12, 1.02)], H * bl.f + 2, H * bl.f);
      if (d.facade) add("facade", [bl.r(0.97, 1.02)], H * bl.f * 0.75, H * bl.f * 0.35);
    }
  } else {
    for (let i = 0; i < tiers; i++) {
      const t0 = i / tiers;
      const t1 = (i + 1) / tiers;
      add("stand", [shape(t1), reverse(shape(t0))], standTop * tierH[i]);
    }
  }

  // --- Fassade ---
  if (d.corners !== "open") {
    if (d.facade === "full") {
      add("facade", [shape(1, 0.8), reverse(shape(1))], H * 0.97, 0);
    } else if (d.facade !== "none") {
      const [f0, f1] = d.facadeBand ?? [0.5, 0.72];
      add("facade", [shape(1, 0.7), reverse(shape(1, -0.5))], H * f1, H * f0);
    }
  }

  // --- Dach ---
  if (d.corners !== "open" && d.roof !== "none") {
    const inset = d.roofInset ?? 0.3; // Dach-Innenkante als Anteil zwischen Feldrand (0) und Außenwand (1)
    const out0 = d.roofOut ?? 1.2; // Überstand nach außen (m)
    if (d.roof === "dome") {
      // gewölbtes Dach in Stufen, steigt zur Öffnung hin an (z. B. Veltins-Arena)
      const steps = d.roofSteps ?? 4;
      const rise = d.roofRise ?? 8;
      for (let i = 0; i < steps; i++) {
        const tOut = 1 - ((1 - inset) * i) / steps;
        const tIn = 1 - ((1 - inset) * (i + 1)) / steps;
        const base = H + (rise * i) / steps;
        add("roof", [shape(tOut, i === 0 ? out0 : 0), reverse(shape(tIn))], base + 2.2, base);
      }
    } else {
      add("roof", [shape(1, out0), reverse(shape(inset))], H + 2.4, H);
    }
  }

  // --- Ecktürme (z. B. RheinEnergieStadion) ---
  if (d.towers) {
    const size = d.towers.size ?? 9;
    const th = d.towers.height ?? H + 18;
    const c = Math.pow(2, -1 / nOut);
    for (const [sx, sy] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const x = cx + sx * A * c * (d.towers.pos ?? 1.02);
      const y = cy + sy * B * c * (d.towers.pos ?? 1.02);
      add("tower", [rect(x - size / 2, y - size / 2, x + size / 2, y + size / 2)], th);
    }
  }

  // --- Pylonen (z. B. Signal Iduna Park) ---
  if (d.pylons) {
    const per = d.pylons.perSide ?? 4;
    const ph = d.pylons.height ?? H + 22;
    const dist = d.pylons.dist ?? 7;
    for (const sy of [1, -1]) {
      for (let i = 0; i < per; i++) {
        const x = cx - A * 0.75 + ((A * 1.5) / (per - 1 || 1)) * i;
        const y = cy + sy * (B + dist);
        add("pylon", [rect(x - 1.6, y - 1.6, x + 1.6, y + 1.6)], ph);
      }
    }
  }

  // --- Videowürfel unterm Dach (z. B. Deutsche Bank Park) ---
  if (d.cube) {
    const s = d.cube.size ?? 7;
    const top = H + 1;
    add("cube", [rect(-s, -s, s, s)], top, top - (d.cube.height ?? 10));
  }

  // --- Wall/Erdring (z. B. Red Bull Arena, altes Zentralstadion) ---
  if (d.bank) {
    add("bank", [shape(1, d.bank.width ?? 26), reverse(shape(1, d.bank.gap ?? 4))], d.bank.height ?? 9);
  }

  return out;
}
