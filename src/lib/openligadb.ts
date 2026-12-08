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
}

/** Saison, die gerade läuft (Start im Juli) */
export function currentSeason(d = new Date()) {
  return d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1;
}
export const FIRST_SEASON = 2002; // ab hier hat OpenLigaDB vollständige Bundesliga-Daten

export function seasonLabel(s: number) {
  return `${s}/${String((s + 1) % 100).padStart(2, "0")}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

const team = (t: Raw): OLTeam => ({ id: t.teamId, name: t.teamName, short: t.shortName || t.teamName, icon: t.teamIconUrl || null });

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
