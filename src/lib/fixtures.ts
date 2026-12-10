// Spielpläne aller Wettbewerbe zusammengeführt – für "Eintragen", "Spiele finden" und die nächsten Spiele im Stadion.
import { currentSeason, matchExtId, seasonMatches, type OLMatch } from "./openligadb";
import { clubNum, stadiumIdFor, strHash, type Catalog } from "./store";
import { supabase } from "./supabase";
import type { Club, Plan, Stadium } from "./types";

/** Wettbewerbe mit Spielplan (OpenLigaDB-Kürzel); level = Liga-Ebene (Pokal: nach den Vereinen) */
export const COMPS = [
  { code: "bl1", label: "Bundesliga", short: "BL", level: 1 },
  { code: "bl2", label: "2. Bundesliga", short: "2. BL", level: 2 },
  { code: "bl3", label: "3. Liga", short: "3. L", level: 3 },
  { code: "rln", label: "Regionalliga Nord", short: "RL Nord", level: 4 },
  { code: "rlno", label: "Regionalliga Nordost", short: "RL NO", level: 4 },
  { code: "rl", label: "Regionalliga West/Südwest/Bayern", short: "RL", level: 4 },
  { code: "ol", label: "Oberliga", short: "OL", level: 5 },
  { code: "dfb", label: "DFB-Pokal", short: "Pokal", level: 0 },
] as const;
export type CompCode = (typeof COMPS)[number]["code"];
/** Wettbewerbe aus der eigenen Datenbank (nächtlicher fussball.de-Abgleich) statt OpenLigaDB */
const DB_COMPS = new Set<string>(["rl", "ol"]);
export type Match = OLMatch & {
  comp: CompCode;
  /** nur Spiele aus der Datenbank: Stadion und Liga-Ebene stehen schon fest */
  stadiumId?: string | null;
  level?: number;
};
export const compOf = (code: string) => COMPS.find((c) => c.code === code);
/** Anzeigename des Wettbewerbs (bei Amateurspielen die echte Liga, z. B. "Oberliga Westfalen") */
export const compLabel = (m: Match) => (DB_COMPS.has(m.comp) ? m.league : (compOf(m.comp)?.label ?? m.league));

/** Einzelne Staffel eines Spiels (für Auswahl und Gruppierung): Ebene, Anzeigename, Reihenfolge Nord → Süd */
export interface LeagueGroup {
  key: string;
  label: string;
  /** kurzer Name innerhalb der Ebene ("West", "Westfalen") */
  short: string;
  level: number;
  order: number;
}
const NS_ORDER = [
  "Nord", "Nordost", "West", "Südwest", "Bayern",
  "Schleswig-Holstein", "Hamburg", "Bremen", "Niedersachsen", "NOFV-Oberliga Nord", "NOFV-Oberliga Süd", "Westfalen", "Niederrhein",
  "Mittelrheinliga", "Hessenliga", "Rheinland-Pfalz/Saar", "Baden-Württemberg", "Bayernliga Nord", "Bayernliga Süd",
];
export const LEVEL_NAMES: Record<number, string> = { 1: "Bundesliga", 2: "2. Bundesliga", 3: "3. Liga", 4: "Regionalliga", 5: "Oberliga" };
export function leagueGroup(m: Match): LeagueGroup {
  if (!DB_COMPS.has(m.comp)) {
    const c = compOf(m.comp)!;
    return { key: c.code, label: c.label, short: c.label.replace(/^Regionalliga /, ""), level: c.level, order: NS_ORDER.indexOf(c.label.replace(/^Regionalliga /, "")) };
  }
  const level = m.level ?? 5;
  const short = m.league.replace(/^(Regionalliga|Oberliga) /, "").replace(/-Liga$/, "");
  const idx = NS_ORDER.findIndex((n) => n === short || n === m.league);
  return { key: m.league, label: m.league, short: m.league.startsWith("NOFV") ? m.league.replace("NOFV-Oberliga ", "NOFV ") : short, level, order: idx < 0 ? 99 : idx };
}
export const compShort = (m: Match) => (DB_COMPS.has(m.comp) ? ((m.level ?? 5) <= 4 ? "RL" : "OL") : (compOf(m.comp)?.short ?? m.league));

// ---------- Spiele aus der Datenbank (Tabelle fixtures) ----------
interface FixtureRow {
  id: string;
  league_id: string;
  season: number;
  match_date: string;
  kickoff: string | null;
  round: string | null;
  home_club_id: string | null;
  away_club_id: string | null;
  home_name: string;
  away_name: string;
  home_goals: number | null;
  away_goals: number | null;
  stadium_id: string | null;
  status: string | null;
  leagues?: { name: string; level: number } | null;
}
const FIX_COLS = "id,league_id,season,match_date,kickoff,round,home_club_id,away_club_id,home_name,away_name,home_goals,away_goals,stadium_id,status,leagues(name,level)";
const berlin = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

function fromRow(r: FixtureRow, catalog: Catalog | null): Match {
  const team = (clubId: string | null, name: string) => {
    const c = clubId ? catalog?.clubById.get(clubId) : undefined;
    return { id: c ? clubNum(c) : -strHash(`n:${name}`), name, short: c?.short_name || name, icon: c?.logo_url ?? null };
  };
  const level = r.leagues?.level ?? 5;
  return {
    id: strHash(r.id),
    ext: r.id,
    date: r.kickoff ? `${berlin.format(new Date(r.kickoff)).replace(" ", "T")}:00` : `${r.match_date}T00:00:00`,
    utc: r.kickoff,
    round: r.status ? `${r.round ?? ""} (${r.status})`.trim() : (r.round ?? ""),
    league: r.leagues?.name ?? "Amateurliga",
    season: r.season,
    home: team(r.home_club_id, r.home_name),
    away: team(r.away_club_id, r.away_name),
    homeGoals: r.home_goals,
    awayGoals: r.away_goals,
    finished: r.home_goals != null,
    comp: level <= 4 ? "rl" : "ol",
    stadiumId: r.stadium_id,
    level,
  };
}

async function selectFixtures(build: (q: any) => any): Promise<FixtureRow[]> {
  const out: FixtureRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(supabase.from("fixtures").select(FIX_COLS)).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as FixtureRow[]));
    if (data.length < 1000) return out;
  }
}
const dbMem = new Map<string, Promise<FixtureRow[]>>();
const cached = (key: string, load: () => Promise<FixtureRow[]>) => {
  if (!dbMem.has(key)) dbMem.set(key, load().catch((e) => (dbMem.delete(key), Promise.reject(e))));
  return dbMem.get(key)!;
};

/** Amateurspiele einer Saison */
export async function dbSeason(season: number, catalog: Catalog | null): Promise<Match[]> {
  const rows = await cached(`s:${season}`, () => selectFixtures((q) => q.eq("season", season)));
  return rows.map((r) => fromRow(r, catalog));
}
/** Amateurspiele zwischen zwei Tagen (YYYY-MM-DD) */
async function dbBetween(from: string, to: string, catalog: Catalog | null): Promise<Match[]> {
  const rows = await cached(`b:${from}:${to}`, () => selectFixtures((q) => q.gte("match_date", from).lte("match_date", to)));
  return rows.map((r) => fromRow(r, catalog));
}

/** Alle Wettbewerbe einer Saison laden; fehlende (z. B. 3. Liga vor 2008) einfach auslassen */
export async function loadSeason(season: number, catalog: Catalog | null = null): Promise<Match[]> {
  const res = await Promise.allSettled([
    ...COMPS.filter((c) => !DB_COMPS.has(c.code)).map((c) => seasonMatches(c.code, season).then((ms) => ms.map((m) => ({ ...m, comp: c.code }) as Match))),
    dbSeason(season, catalog),
  ]);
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
  const sid = m.stadiumId ?? stadiumIdFor(homeClub, m.date);
  const clubLevel = (c?: Club) => (c?.league_id ? (catalog.leagueLevel.get(c.league_id) ?? 5) : 5);
  const lv = m.level ?? (compOf(m.comp)?.level || Math.min(clubLevel(homeClub), clubLevel(awayClub)));
  return { ...m, homeClub, awayClub, stadium: sid ? catalog.stadiumById.get(sid) : undefined, level: lv, time: matchTime(m) };
}

/** Spiele zwischen zwei Zeitpunkten (alle Wettbewerbe, ggf. über den Saisonwechsel) */
export async function fixturesBetween(from: Date, to: Date, catalog: Catalog): Promise<Fixture[]> {
  const seasons = [...new Set([currentSeason(from), currentSeason(to)])];
  const day = (d: Date) => berlin.format(d).slice(0, 10);
  const all = (
    await Promise.all([
      ...seasons.flatMap((s) =>
        COMPS.filter((c) => !DB_COMPS.has(c.code)).map((c) =>
          seasonMatches(c.code, s)
            .then((ms) => ms.map((m) => ({ ...m, comp: c.code }) as Match))
            .catch(() => [] as Match[]),
        ),
      ),
      dbBetween(day(from), day(to), catalog).catch(() => [] as Match[]),
    ])
  ).flat();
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
    competition: compLabel(f),
    season: f.season,
    round: f.round,
    note: note?.trim() || null,
  };
}

/** Ergebnis eines geplanten Spiels nachschlagen (für "Ich war da") */
export async function resultFor(p: Plan): Promise<{ home: number | null; away: number | null }> {
  if (p.external_id.startsWith("fd:")) {
    const { data } = await supabase.from("fixtures").select("home_goals,away_goals").eq("id", p.external_id).maybeSingle();
    return { home: data?.home_goals ?? null, away: data?.away_goals ?? null };
  }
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
