import { OPENLIGADB } from "../config";

export interface OLTeam {
  id: number;
  name: string;
  short: string;
  icon: string | null;
}
export interface OLMatch {
  id: number;
  date: string; // lokale Zeit (ISO ohne Zone)
  utc: string | null;
  round: string;
  league: string;
  season: number;
  home: OLTeam;
  away: OLTeam;
  homeGoals: number | null;
  awayGoals: number | null;
  finished: boolean;
  /** stabile ID für den Besuch (Standard: openligadb:<id>) */
  ext?: string;
}

/** Saison, die gerade läuft (Start im Juli) */
export function currentSeason(d = new Date()) {
  return d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1;
}
export const FIRST_SEASON = 1990; // ältere Spiele: statische Dateien in public/history (scripts/build-history.mjs)

/** Bis zu welcher Saison die Spiele aus public/history kommen (danach OpenLigaDB) */
const HISTORY_UNTIL: Record<string, number> = { bl1: 2001, bl2: 2005 };

/** Stabile Besuchs-ID eines Spiels */
export const matchExtId = (m: OLMatch) => m.ext ?? `openligadb:${m.id}`;

// Doppelte OpenLigaDB-IDs desselben Vereins auf eine ID zusammenführen (sonst verschwindet ein Verein beim Saisonwechsel)
const ID_ALIAS: Record<number, number> = { 123: 175, 1067: 66, 176: 2111, 1730: 1718, 4437: 398, 1714: 187, 2953: 385 };
const canon = (id: number) => ID_ALIAS[id] ?? id;

export function seasonLabel(s: number) {
  return `${s}/${String((s + 1) % 100).padStart(2, "0")}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

const team = (t: Raw): OLTeam => ({ id: canon(t.teamId), name: t.teamName, short: t.shortName || t.teamName, icon: t.teamIconUrl || null });

function slim(m: Raw): OLMatch {
  const results: Raw[] = m.matchResults || [];
  const final = results.find((r) => r.resultTypeID === 2) || [...results].sort((a, b) => b.resultOrderID - a.resultOrderID)[0];
  return {
    id: m.matchID,
    date: m.matchDateTime,
    utc: m.matchDateTimeUTC || null,
    round: m.group?.groupName || "",
    league: m.leagueName,
    season: m.leagueSeason,
    home: team(m.team1),
    away: team(m.team2),
    homeGoals: final ? final.pointsTeam1 : null,
    awayGoals: final ? final.pointsTeam2 : null,
    finished: !!m.matchIsFinished,
  };
}

const mem = new Map<string, Promise<OLMatch[]>>();

/** Alle Spiele einer Saison (gekürzt, abgeschlossene Saisons im localStorage zwischengespeichert) */
export function seasonMatches(league: string, season: number): Promise<OLMatch[]> {
  const key = `old:${league}:${season}`;
  if (mem.has(key)) return mem.get(key)!;
  const p = (async () => {
    const done = season < currentSeason();
    if (done) {
      try {
        const cached = localStorage.getItem(key);
        if (cached) return JSON.parse(cached) as OLMatch[];
      } catch {
        /* ignorieren */
      }
    }
    if (season <= (HISTORY_UNTIL[league] ?? -1)) return historyMatches(league, season);
    if (season < 2008 && league === "bl3") return [];
    if (season < 2015 && league === "dfb") return [];
    const res = await fetch(`${OPENLIGADB}/getmatchdata/${league}/${season}`);
    if (!res.ok) throw new Error(`OpenLigaDB: HTTP ${res.status}`);
    const data = ((await res.json()) as Raw[]).map(slim);
    if (done && data.length) {
      try {
        localStorage.setItem(key, JSON.stringify(data));
      } catch {
        /* Speicher voll – egal */
      }
    }
    return data;
  })();
  mem.set(key, p);
  p.catch(() => mem.delete(key));
  return p;
}

/** Teams einer Saison, aus den Spielen abgeleitet */
export function teamsOf(matches: OLMatch[]): OLTeam[] {
  const m = new Map<number, OLTeam>();
  for (const x of matches) {
    m.set(x.home.id, x.home);
    m.set(x.away.id, x.away);
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
}

/** Historische Saison aus public/history laden (kompaktes Format, siehe scripts/build-history.mjs) */
async function historyMatches(league: string, season: number): Promise<OLMatch[]> {
  const res = await fetch(`/history/${league}-${season}.json`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Historie: HTTP ${res.status}`);
  const data = (await res.json()) as { teams: Record<string, [string, string, string | null]>; matches: [string, string, number, number, number, number][] };
  const t = (id: number): OLTeam => {
    const [name, short, icon] = data.teams[id];
    return { id, name, short, icon };
  };
  const label = league === "bl1" ? "1. Bundesliga" : league === "bl2" ? "2. Bundesliga" : league;
  return data.matches.map(([date, round, h, a, hg, ag], i) => ({
    id: -(season * 10000 + (league === "bl1" ? 0 : 5000) + i),
    ext: `hist:${league}:${season}:${h}-${a}`,
    date: `${date}T15:30:00`,
    utc: null,
    round,
    league: `${label} ${season}/${String((season + 1) % 100).padStart(2, "0")}`,
    season,
    home: t(h),
    away: t(a),
    homeGoals: hg,
    awayGoals: ag,
    finished: true,
  }));
}
