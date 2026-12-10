// Ermittelt alle Herren-Staffeln von der Regionalliga bis zur Bezirksliga (ohne Kreisligen) samt Spielklassen-Ebene.
import { wamBase, wamKinds, wamCompetitions } from "./fussballde.mjs";

// Verbände, deren höchste eigene Liga "Verbandsliga" heißt, aber Ebene 5 ist (Bremen-Liga, Oberliga Hamburg, Mittelrheinliga)
const VERBANDSLIGA_IS_5 = new Set(["02", "03", "23"]);
const SKIP = /7er|inklusion|futsal|ü\s?\d\d|alte herren|frauen|junior/i;
const isKreis = (n) => /kreis|reserve|regionalliga|^[a-d][ -]klasse/i.test(n) || (/klasse/i.test(n) && !/landesklasse/i.test(n));

export const slug = (s) =>
  s
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** [{id, name, level, verband, mandant, klasse}] */
export async function discover({ log = console.log, maxLevel = 5 } = {}) {
  const base = await wamBase();
  const season = base.currentSaison;
  const mandanten = Object.entries(base.Mandanten).map(([k, v]) => [k.replace(/^_/, ""), v]);
  const out = new Map();
  const add = (s) => {
    if (!out.has(s.id)) out.set(s.id, s);
  };

  for (const [m, verband] of mandanten) {
    const kinds = await wamKinds(m, season);
    if (!kinds) continue;
    const herren = Object.entries(kinds.Mannschaftsart || {}).find(([, v]) => v === "Herren")?.[0]?.replace(/^_/, "");
    if (!herren) continue;
    const klassen = Object.entries(kinds.Spielklasse?.[herren] || {}).map(([k, v]) => [k.replace(/^_/, ""), v]);
    let picked;
    if (m === "89") {
      picked = klassen.filter(([, n]) => /^(regionalliga|oberliga)$/i.test(n)).map(([k, n]) => [k, n, /regional/i.test(n) ? 4 : 5]);
    } else {
      const own = [];
      for (const [k, n] of klassen) {
        if (/regionalliga/i.test(n)) {
          own.push([k, n, 4]);
          continue;
        }
        if (isKreis(n)) break;
        own.push([k, n]);
      }
      const rest = own.filter((o) => !o[2]);
      const first = rest[0]?.[1] || "";
      const b = /oberliga|hessenliga|bayernliga/i.test(first) || VERBANDSLIGA_IS_5.has(m) ? 5 : 6;
      picked = [...own.filter((o) => o[2]), ...rest.map(([k, n], i) => [k, n, b + i])];
    }
    for (const [k, klasse, level] of picked.filter((p) => p[2] <= maxLevel)) {
      const areas = Object.entries(kinds.Gebiet?.[herren]?.[k] || {}).map(([a, label]) => [a.replace(/^_/, ""), label]);
      for (const [area, areaName] of areas) {
        const comps = await wamCompetitions(m, season, herren, k, area);
        for (const c of comps) {
          if (SKIP.test(c.name)) continue;
          const s = { id: c.id, raw: c.name, url: c.url, level, klasse, verband: m === "89" ? null : verband, mandant: m };
          s.name = leagueName(c.name, klasse, areas.length > 1 ? areaName : null);
          add(s);
        }
      }
    }
    log(`${verband}: ${[...out.values()].filter((s) => s.mandant === m).length} Staffeln`);
  }
  return { season, staffeln: [...out.values()] };
}

const SPONSOR = /^(bfv-|lotto[ -]|iga \d{4} |gamesright |flens-|11teamsports |senioren |herren )/i;
const ABBR = [
  [/\bBZL\b/gi, "Bezirksliga"], [/\bLL\b/g, "Landesliga"], [/\bVL\b/g, "Verbandsliga"], [/\bGL\b/g, "Gruppenliga"],
  [/^LK\s*-\s*/, "Landesklasse "], [/\bNdb\./g, "Niederbayern"], [/\bUfr-/g, "Unterfranken "],
  [/\bGr\.\s*/g, "Gruppe "], [/\bSt\.\s*(\d)/g, "Staffel $1"],
];

/** Lesbarer Liganame ohne Sponsoren/Kürzel: "Bezirksliga Gruppe 1", "Landesliga Niederbayern Ost" */
export function leagueName(raw, klasse, areaName) {
  let n = raw.trim().replace(/^\d{3}\s+/, "");
  for (let i = 0; i < 3; i++) n = n.replace(SPONSOR, "");
  n = n.replace(/\s+(Herren|Senioren)\b/gi, "").replace(/^Schröder-Liga Saar$/i, "Saarlandliga");
  for (const [re, to] of ABBR) n = n.replace(re, to);
  n = n.replace(/,\s*/g, " ").replace(/\s+/g, " ").trim();
  if (!n || n.toLowerCase() === "oberliga") n = /oberliga\s+\S/i.test(klasse) ? klasse : `Oberliga ${areaName || ""}`.trim();
  if (areaName && n.toLowerCase() === klasse.toLowerCase()) n = `${n} ${areaName.replace(/^(Bezirk|Kreis)\s+/i, "")}`;
  return n;
}

