// Spielpläne aller Wettbewerbe zusammengeführt – für "Eintragen", "Spiele finden" und die nächsten Spiele im Stadion.
import { currentSeason, matchExtId, seasonMatches, type OLMatch } from "./openligadb";
import { stadiumIdFor, type Catalog } from "./store";
import type { Club, Plan, Stadium } from "./types";

/** Wettbewerbe mit Spielplan (OpenLigaDB-Kürzel); level = Liga-Ebene (Pokal: nach den Vereinen) */
export const COMPS = [
  { code: "bl1", label: "Bundesliga", short: "BL", level: 1 },
  { code: "bl2", label: "2. Bundesliga", short: "2. BL", level: 2 },
  { code: "bl3", label: "3. Liga", short: "3. L", level: 3 },
  { code: "rln", label: "Regionalliga Nord", short: "RL Nord", level: 4 },
  { code: "rlno", label: "Regionalliga Nordost", short: "RL NO", level: 4 },
  { code: "dfb", label: "DFB-Pokal", short: "Pokal", level: 0 },
] as const;
export type CompCode = (typeof COMPS)[number]["code"];
export type Match = OLMatch & { comp: CompCode };
export const compOf = (code: string) => COMPS.find((c) => c.code === code);

/** Alle Wettbewerbe einer Saison laden; fehlende (z. B. 3. Liga vor 2008) einfach auslassen */
export async function loadSeason(season: number): Promise<Match[]> {
  const res = await Promise.allSettled(COMPS.map((c) => seasonMatches(c.code, season).then((ms) => ms.map((m) => ({ ...m, comp: c.code })))));
  const ok = res.filter((r): r is PromiseFulfilledResult<Match[]> => r.status === "fulfilled");
  if (!ok.length) throw new Error((res[0] as PromiseRejectedResult).reason?.message || "keine Daten");
  return ok.flatMap((r) => r.value);
}

export interface Fixture extends Match {
  homeClub?: Club;
  awayClub?: Club;
  stadium?: Stadium;
  /** Wichtigkeit: 1 = Bundesliga … 5 = unbekannt (Pokal: bester beteiligter Verein) */
  level: number;
  time: number;
}

export const matchTime = (m: OLMatch) => new Date(m.utc || m.date).getTime();

export function enrich(m: Match, catalog: Catalog): Fixture {
  const homeClub = catalog.clubByOld.get(m.home.id);
  const awayClub = catalog.clubByOld.get(m.away.id);
  const sid = stadiumIdFor(homeClub, m.date);
  const clubLevel = (c?: Club) => (c?.league_id ? (catalog.leagueLevel.get(c.league_id) ?? 5) : 5);
  const lv = compOf(m.comp)?.level || Math.min(clubLevel(homeClub), clubLevel(awayClub));
  return { ...m, homeClub, awayClub, stadium: sid ? catalog.stadiumById.get(sid) : undefined, level: lv, time: matchTime(m) };
}

/** Spiele zwischen zwei Zeitpunkten (alle Wettbewerbe, ggf. über den Saisonwechsel) */
export async function fixturesBetween(from: Date, to: Date, catalog: Catalog): Promise<Fixture[]> {
  const seasons = [...new Set([currentSeason(from), currentSeason(to)])];
  const all = (await Promise.all(seasons.map((s) => loadSeason(s).catch(() => [] as Match[])))).flat();
  const a = from.getTime();
  const b = to.getTime();
  return all
    .map((m) => enrich(m, catalog))
    .filter((f) => f.time >= a && f.time <= b)
    .sort((x, y) => x.time - y.time);
}

/** Datensatz für die Tabelle plans */
export function planRow(f: Fixture, note?: string) {
  return {
    external_id: matchExtId(f),
    league: f.comp,
    stadium_id: f.stadium?.id ?? null,
    match_date: f.date.slice(0, 10),
    kickoff: f.utc || null,
    home_name: f.home.name,
    away_name: f.away.name,
    home_club_id: f.homeClub?.id ?? null,
    away_club_id: f.awayClub?.id ?? null,
    competition: compOf(f.comp)?.label ?? f.league,
    season: f.season,
    round: f.round,
    note: note?.trim() || null,
  };
}

/** Ergebnis eines geplanten Spiels nachschlagen (für "Ich war da") */
export async function resultFor(p: Plan): Promise<{ home: number | null; away: number | null }> {
  if (!p.league || p.season == null) return { home: null, away: null };
  try {
    const ms = await seasonMatches(p.league, p.season);
    const m = ms.find((x) => matchExtId(x) === p.external_id);
    return { home: m?.homeGoals ?? null, away: m?.awayGoals ?? null };
  } catch {
    return { home: null, away: null };
  }
}

/** Luftlinie in km */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
