// Holt Stadion-Fakten aus Wikidata (über den deutschen Wikipedia-Artikel des Stadions).
//
//   node scripts/fetch-wikidata.mjs data/bundesliga.json
//
// Ergebnis wird an data/raw/wikidata-venues.json angehängt/aktualisiert.
// Hinweis: Der Wikidata-Query-Service drosselt zeitweise auf 1 Anfrage/Minute – das Skript wartet dann.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, process.argv[2] || "data/bundesliga.json"), "utf8"));
const outFile = path.join(ROOT, "data/raw/wikidata-venues.json");
const existing = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, "utf8")) : [];

const titles = [...new Set([...cfg.clubs.map((c) => c.stadium?.dewiki), ...(cfg.extra_stadiums || []).map((s) => s.dewiki)].filter(Boolean))];
const values = titles.map((t) => `"${t.replace(/"/g, '\\"')}"@de`).join(" ");
const query = `SELECT ?title ?venue ?venueLabel ?cap ?coord ?opened ?architectLabel ?image ?commons ?ownerLabel ?cost ?costUnitLabel ?cityLabel ?address ?website WHERE {
 VALUES ?title { ${values} }
 ?a schema:about ?venue; schema:isPartOf <https://de.wikipedia.org/>; schema:name ?title.
 OPTIONAL{?venue wdt:P1083 ?cap} OPTIONAL{?venue wdt:P625 ?coord} OPTIONAL{?venue wdt:P1619 ?opened}
 OPTIONAL{?venue wdt:P84 ?architect} OPTIONAL{?venue wdt:P18 ?image} OPTIONAL{?venue wdt:P373 ?commons}
 OPTIONAL{?venue wdt:P127 ?owner}
 OPTIONAL{?venue p:P2130 ?cs. ?cs psv:P2130 ?cv. ?cv wikibase:quantityAmount ?cost; wikibase:quantityUnit ?costUnit}
 OPTIONAL{?venue wdt:P131 ?city} OPTIONAL{?venue wdt:P6375 ?address} OPTIONAL{?venue wdt:P856 ?website}
 SERVICE wikibase:label { bd:serviceParam wikibase:language "de,en". } }`;

for (let i = 0; i < 8; i++) {
  const res = await fetch("https://query.wikidata.org/sparql", {
    method: "POST",
    headers: {
      "User-Agent": "StandsApp/0.1 (groundhopping map; build script)",
      Accept: "application/sparql-results+json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ query, format: "json" }),
  });
  if (res.ok) {
    const json = await res.json();
    const rows = json.results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
    const keep = existing.filter((r) => !titles.includes(r.title));
    fs.writeFileSync(outFile, JSON.stringify([...keep, ...rows], null, 1));
    const found = new Set(rows.map((r) => r.title));
    console.log(`${found.size}/${titles.length} Stadien gefunden`);
    const missing = titles.filter((t) => !found.has(t));
    if (missing.length) console.log("Fehlen (in data/stadium-overrides.json ergänzen):", missing.join(", "));
    process.exit(0);
  }
  console.warn(`Wikidata HTTP ${res.status} – warte 70 s …`);
  await new Promise((r) => setTimeout(r, 70000));
}
process.exit(1);
