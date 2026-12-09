// Spiele vor OpenLigaDB (Bundesliga bis 2001/02, 2. Bundesliga bis 2005/06) als statische Dateien für die App.
//
//   node scripts/build-history.mjs
//
// Quellen (werden nach data/raw/history/ geladen, nicht eingecheckt):
//  - Bundesliga 1990/91–2001/02: footballcsv/deutschland (CC0), https://github.com/footballcsv/deutschland
//  - 2. Bundesliga 1993/94–2005/06: football-data.co.uk (frei nutzbar, Quelle genannt)
// Ergebnis: public/history/<liga>-<saison>.json  { teams: {id: [name, kurz, icon]}, matches: [[datum, spieltag, heim, gast, toreH, toreG]] }
// Vereins-IDs = OpenLigaDB-IDs (damit Vereinsauswahl und Stadion-Zuordnung über alle Jahre funktionieren),
// Vereine, die es bei OpenLigaDB nicht gibt, bekommen feste IDs ab 900001 (data/history-teams.json).
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const RAW = path.join(ROOT, "data/raw/history");
const OUT = path.join(ROOT, "public/history");
fs.mkdirSync(RAW, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const teamsCfg = JSON.parse(fs.readFileSync(path.join(ROOT, "data/history-teams.json"), "utf8"));

async function load(url, file) {
  const f = path.join(RAW, file);
  if (fs.existsSync(f)) return fs.readFileSync(f, "latin1");
  for (let i = 0; i < 4; i++) {
    const res = await fetch(url, { headers: { "User-Agent": "StandsApp/0.1 (build script)" }, redirect: "follow" });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(f, buf);
      return buf.toString("latin1");
    }
    console.warn(`  ${url}: HTTP ${res.status}, neuer Versuch …`);
    await new Promise((r) => setTimeout(r, 5000 * (i + 1)));
  }
  throw new Error(`Download fehlgeschlagen: ${url}`);
}
const utf8 = (latin) => Buffer.from(latin, "latin1").toString("utf8");

function parseCsv(text) {
  const lines = text.replace(/\r/g, "").split("\n").filter(Boolean);
  const head = lines[0].split(",");
  return lines.slice(1).map((l) => Object.fromEntries(l.split(",").map((v, i) => [head[i], v])));
}

const MONTHS = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };

function resolve(name) {
  const t = teamsCfg.aliases[name];
  if (!t) throw new Error(`Unbekannter Verein: "${name}" – in data/history-teams.json ergänzen`);
  return t;
}

function write(league, season, rows) {
  const teams = {};
  const matches = [];
  for (const r of rows) {
    for (const n of [r.home, r.away]) {
      const t = resolve(n);
      teams[t.id] = [t.name, t.short, t.icon || null];
    }
    matches.push([r.date, r.round, resolve(r.home).id, resolve(r.away).id, r.hg, r.ag]);
  }
  fs.writeFileSync(path.join(OUT, `${league}-${season}.json`), JSON.stringify({ league, season, source: r0(league), teams, matches }));
  return matches.length;
}
const r0 = (league) => (league === "bl1" ? "footballcsv (CC0)" : "football-data.co.uk");

// Bundesliga 1990–2001
for (let s = 1990; s <= 2001; s++) {
  const dir = s < 2000 ? "1990s" : "2000s";
  const tag = `${s}-${String(s + 1).slice(2)}`;
  const csv = utf8(await load(`https://raw.githubusercontent.com/footballcsv/deutschland/master/${dir}/${tag}/de.1.csv`, `bl1-${s}.csv`));
  const rows = parseCsv(csv).map((r) => {
    const [, mon, day, year] = r.Date.split(" ");
    const [hg, ag] = r.FT.split("-").map(Number);
    return { date: `${year}-${MONTHS[mon]}-${day.padStart(2, "0")}`, round: `${r.Matchday}. Spieltag`, home: r["Team 1"], away: r["Team 2"], hg, ag };
  });
  console.log(`bl1 ${s}: ${write("bl1", s, rows)} Spiele`);
}

// 2. Bundesliga 1993–2005
for (let s = 1993; s <= 2005; s++) {
  const tag = `${String(s).slice(2)}${String(s + 1).slice(2)}`;
  const csv = await load(`https://www.football-data.co.uk/mmz4281/${tag}/D2.csv`, `bl2-${s}.csv`);
  const rows = parseCsv(csv)
    .filter((r) => r.HomeTeam && r.FTHG !== "")
    .map((r) => {
      const [d, m, y] = r.Date.split("/");
      const year = y.length === 2 ? (Number(y) > 50 ? `19${y}` : `20${y}`) : y;
      return { date: `${year}-${m}-${d}`, round: "", home: r.HomeTeam, away: r.AwayTeam, hg: Number(r.FTHG), ag: Number(r.FTAG) };
    });
  console.log(`bl2 ${s}: ${write("bl2", s, rows)} Spiele`);
}
