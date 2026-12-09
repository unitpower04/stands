// Spielt Ligen, Stadien (inkl. 3D-Modell) und Vereine nach Supabase ein.
//
//   npm run data:import -- data/bundesliga.json         (braucht IMPORT_SECRET in .env.local)
//   npm run data:import -- data/bundesliga.json --sql   (gibt stattdessen SQL für den SQL-Editor aus)
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const args = process.argv.slice(2);
const cfgFile = args.find((a) => !a.startsWith("--")) || "data/bundesliga.json";
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, cfgFile), "utf8"));
const L = cfg.league;
const stadiums = JSON.parse(fs.readFileSync(path.join(ROOT, "data/stadiums", `${L.id}.json`), "utf8"));
const teamsFile = path.join(ROOT, `data/raw/openligadb-teams-${L.openligadb}-${L.season}.json`);
const teams = fs.existsSync(teamsFile) ? JSON.parse(fs.readFileSync(teamsFile, "utf8")) : [];

const payload = {
  leagues: [{ id: L.id, name: L.name, country: L.country, level: L.level, openligadb: L.openligadb, sort: L.level, active: true }],
  stadiums,
  clubs: cfg.clubs.map((c) => ({
    id: c.id,
    name: c.name,
    short_name: c.short,
    city: c.city,
    country: L.country,
    league_id: L.id,
    stadium_id: c.stadium && stadiums.some((s) => s.id === c.stadium.id) ? c.stadium.id : null,
    color_primary: c.colors[0],
    color_secondary: c.colors[1],
    logo_url: c.logo || teams.find((t) => t.teamId === c.openligadb_id)?.teamIconUrl || null,
    openligadb_id: c.openligadb_id,
    wikidata: c.wikidata || null,
    stadium_history: c.stadium_history || [],
    active: true,
  })),
};

const secret = process.env.IMPORT_SECRET;
if (args.includes("--sql")) {
  const lit = (s) => `'${s.replace(/'/g, "''")}'`;
  process.stdout.write(`select public.import_catalog(${lit(secret || "<IMPORT_SECRET>")}, ${lit(JSON.stringify(payload))}::jsonb);\n`);
  process.exit(0);
}
if (!secret) {
  console.error("IMPORT_SECRET fehlt (.env.local)");
  process.exit(1);
}
const url = process.env.VITE_SUPABASE_URL || "https://iwjyrsidqyjvxppxznet.supabase.co";
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_chwLtMPL-L1iC-PWXEP1Jw_2KdmPlQe";
const res = await fetch(`${url}/rest/v1/rpc/import_catalog`, {
  method: "POST",
  headers: { apikey: key, "Content-Type": "application/json" },
  body: JSON.stringify({ secret, payload }),
});
console.log(res.status, await res.text());
process.exit(res.ok ? 0 : 1);
