import type { Catalog } from "./store";
import type { Club, Stadium, Visit } from "./types";

const DAY = 86400000;
const dayNum = (iso: string) => Math.floor(new Date(iso.slice(0, 10) + "T12:00:00Z").getTime() / DAY);

function haversineKm(a: Stadium, b: Stadium) {
  const R = 6371;
  const toR = (d: number) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat);
  const dLng = toR(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a.lat)) * Math.cos(toR(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export interface Record3 {
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
}

export function computeStats(visits: Visit[], catalog: Catalog, favorites: string[]) {
  const vs = [...visits].sort((a, b) => a.match_date.localeCompare(b.match_date));
  const scored = vs.filter((v) => v.home_goals != null && v.away_goals != null);
  const goals = scored.reduce((s, v) => s + v.home_goals! + v.away_goals!, 0);
  const stadiumIds = new Set(vs.map((v) => v.stadium_id).filter((x): x is string => !!x));
  const stadiums = [...stadiumIds].map((id) => catalog.stadiumById.get(id)).filter((s): s is Stadium => !!s);

  // Vereine (Heim + Gast)
  const clubCount = new Map<string, number>();
  for (const v of vs) for (const n of [v.home_name, v.away_name]) clubCount.set(n, (clubCount.get(n) || 0) + 1);
  const topClubs = [...clubCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10);

  const stadiumCount = new Map<string, number>();
  for (const v of vs) if (v.stadium_id) stadiumCount.set(v.stadium_id, (stadiumCount.get(v.stadium_id) || 0) + 1);
  const topStadiums = [...stadiumCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([id, n]) => [catalog.stadiumById.get(id)?.name || id, n] as [string, number]);

  // Ergebnisse
  const home = scored.filter((v) => v.home_goals! > v.away_goals!).length;
  const draw = scored.filter((v) => v.home_goals === v.away_goals).length;
  const away = scored.length - home - draw;
  const nilNil = scored.filter((v) => v.home_goals === 0 && v.away_goals === 0).length;
  const cleanSheets = scored.filter((v) => v.home_goals === 0 || v.away_goals === 0).length;
  const resultCount = new Map<string, number>();
  for (const v of scored) {
    const k = `${Math.max(v.home_goals!, v.away_goals!)}:${Math.min(v.home_goals!, v.away_goals!)}`;
    resultCount.set(k, (resultCount.get(k) || 0) + 1);
  }
  const commonResult = [...resultCount.entries()].sort((a, b) => b[1] - a[1])[0];
  const mostGoals = [...scored].sort((a, b) => b.home_goals! + b.away_goals! - (a.home_goals! + a.away_goals!))[0];
  const biggestWin = [...scored].sort((a, b) => Math.abs(b.home_goals! - b.away_goals!) - Math.abs(a.home_goals! - a.away_goals!))[0];

  // Zeit
  const years = new Map<number, number>();
  const newGroundsPerYear = new Map<number, number>();
  const seenGrounds = new Set<string>();
  const weekday = Array(7).fill(0) as number[];
  const month = Array(12).fill(0) as number[];
  const perDay = new Map<string, number>();
  const perMonth = new Map<string, number>();
  for (const v of vs) {
    const d = new Date(v.match_date.slice(0, 10) + "T12:00:00");
    const y = d.getFullYear();
    years.set(y, (years.get(y) || 0) + 1);
    weekday[(d.getDay() + 6) % 7]++;
    month[d.getMonth()]++;
    perDay.set(v.match_date.slice(0, 10), (perDay.get(v.match_date.slice(0, 10)) || 0) + 1);
    perMonth.set(v.match_date.slice(0, 7), (perMonth.get(v.match_date.slice(0, 7)) || 0) + 1);
    if (v.stadium_id && !seenGrounds.has(v.stadium_id)) {
      seenGrounds.add(v.stadium_id);
      newGroundsPerYear.set(y, (newGroundsPerYear.get(y) || 0) + 1);
    }
  }
  const yearList = years.size ? Array.from({ length: Math.max(...years.keys()) - Math.min(...years.keys()) + 1 }, (_, i) => Math.min(...years.keys()) + i) : [];
  const gaps = vs.slice(1).map((v, i) => ({ days: dayNum(v.match_date) - dayNum(vs[i].match_date), from: vs[i].match_date, to: v.match_date }));
  const longestGap = gaps.sort((a, b) => b.days - a.days)[0];
  const avgGap = gaps.length ? gaps.reduce((s, g) => s + g.days, 0) / gaps.length : null;
  const maxDay = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0];
  const maxMonth = [...perMonth.entries()].sort((a, b) => b[1] - a[1])[0];
  // längste Serie: Wochen in Folge mit mindestens einem Spiel
  const weeks = [...new Set(vs.map((v) => Math.floor((dayNum(v.match_date) + 3) / 7)))].sort((a, b) => a - b);
  let streak = 0;
  let best = 0;
  for (let i = 0; i < weeks.length; i++) {
    streak = i && weeks[i] === weeks[i - 1] + 1 ? streak + 1 : 1;
    best = Math.max(best, streak);
  }

  // Reisen
  let km = 0;
  let prev: Stadium | undefined;
  for (const v of vs) {
    const s = v.stadium_id ? catalog.stadiumById.get(v.stadium_id) : undefined;
    if (!s) continue;
    if (prev && prev.id !== s.id) km += haversineKm(prev, s);
    prev = s;
  }
  const by = <K extends keyof Stadium>(k: K, dir: 1 | -1) =>
    stadiums.filter((s) => s[k] != null).sort((a, b) => dir * ((a[k] as number) - (b[k] as number)))[0];
  const cities = new Set(stadiums.map((s) => s.city).filter(Boolean));

  // Ligen komplett?
  const leagues = catalog.leagues
    .map((l) => {
      const ids = new Set(catalog.clubs.filter((c) => c.league_id === l.id && c.stadium_id).map((c) => c.stadium_id!));
      const done = [...ids].filter((id) => stadiumIds.has(id)).length;
      return { id: l.id, name: l.name, level: l.level, done, total: ids.size };
    })
    .filter((l) => l.total > 0);

  // Bilanz der Lieblingsvereine
  const record = (club: Club): Record3 => {
    const r = { w: 0, d: 0, l: 0, gf: 0, ga: 0 };
    for (const v of scored) {
      const isHome = v.home_club_id === club.id;
      const isAway = v.away_club_id === club.id;
      if (!isHome && !isAway) continue;
      const gf = isHome ? v.home_goals! : v.away_goals!;
      const ga = isHome ? v.away_goals! : v.home_goals!;
      r.gf += gf;
      r.ga += ga;
      if (gf > ga) r.w++;
      else if (gf === ga) r.d++;
      else r.l++;
    }
    return r;
  };
  const favRecords = favorites
    .map((id) => catalog.clubById.get(id))
    .filter((c): c is Club => !!c)
    .map((c) => ({ club: c, rec: record(c) }))
    .filter((x) => x.rec.w + x.rec.d + x.rec.l > 0);

  const comps = new Map<string, number>();
  for (const v of vs) {
    const k = v.competition?.replace(/\s+\d{4}\/\d{2,4}$/, "") || "Sonstige";
    comps.set(k, (comps.get(k) || 0) + 1);
  }

  return {
    games: vs.length,
    grounds: stadiumIds.size,
    goals,
    avgGoals: scored.length ? goals / scored.length : null,
    clubsSeen: clubCount.size,
    cities: cities.size,
    seasons: new Set(vs.map((v) => v.season).filter((s) => s != null)).size,
    first: vs[0],
    last: vs[vs.length - 1],
    results: { home, draw, away, total: scored.length, nilNil, cleanSheets, commonResult, mostGoals, biggestWin },
    years: yearList.map((y) => ({ label: String(y), value: years.get(y) || 0, extra: newGroundsPerYear.get(y) || 0 })),
    weekday: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((label, i) => ({ label, value: weekday[i] })),
    month: ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"].map((label, i) => ({ label, value: month[i] })),
    longestGap,
    avgGap,
    maxDay,
    maxMonth,
    weekStreak: best,
    km: Math.round(km),
    north: by("lat", -1),
    south: by("lat", 1),
    west: by("lng", 1),
    east: by("lng", -1),
    biggest: by("capacity", -1),
    smallest: by("capacity", 1),
    oldest: by("opened", 1),
    capacitySum: stadiums.reduce((s, x) => s + (x.capacity || 0), 0),
    groundRatio: vs.length ? stadiumIds.size / vs.length : null,
    leagues,
    favRecords,
    topClubs,
    topStadiums,
    comps: [...comps.entries()].sort((a, b) => b[1] - a[1]),
  };
}
