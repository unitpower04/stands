import type { Catalog } from "./store";
import type { Stadium, Visit } from "./types";

/**
 * Erfolge: werden in der App aus den eigenen Besuchen berechnet; freigeschaltete Schlüssel speichert die Tabelle
 * `achievements` (Zeitpunkt, bleiben auch nach dem Löschen von Besuchen erhalten).
 * Schlüssel: `<familie>:<stufe>`, z. B. `besuche:100`, `liga:bl1`.
 */

export type Tier = 0 | 1 | 2 | 3 | 4; // Bronze, Silber, Gold, Platin, Diamant
export const TIER_NAMES = ["Bronze", "Silber", "Gold", "Platin", "Diamant"] as const;

export type BadgeIcon =
  | "ball" | "stadium" | "pin" | "trophy" | "flame" | "crown" | "moon" | "sun" | "snow" | "calendar" | "route" | "flag"
  | "shield" | "target" | "bolt" | "zero" | "heart" | "city" | "layers" | "grass" | "users" | "clock" | "star" | "gift";

export interface Category {
  id: string;
  name: string;
}
export const CATEGORIES: Category[] = [
  { id: "sammeln", name: "Sammler" },
  { id: "ligen", name: "Ligen komplett" },
  { id: "treue", name: "Treue" },
  { id: "ergebnisse", name: "Ergebnisse" },
  { id: "unterwegs", name: "Unterwegs" },
  { id: "kalender", name: "Kalender & Uhrzeit" },
  { id: "besonders", name: "Besondere Spiele" },
  { id: "basis", name: "Basis & Amateure" },
];

export interface Achievement {
  key: string;
  cat: string;
  title: string;
  desc: string;
  icon: BadgeIcon;
  tier: Tier;
  /** Zielwert und aktueller Stand (für Fortschrittsbalken) */
  goal: number;
  value: number;
  unlocked: boolean;
  /** Reihenfolge innerhalb der Kategorie */
  order: number;
}

interface Ctx {
  vs: Visit[];
  scored: Visit[];
  stadiums: Stadium[];
  catalog: Catalog;
}

const hourOf = (v: Visit) => (v.kickoff ? Number(new Intl.DateTimeFormat("de-DE", { hour: "numeric", hour12: false, timeZone: "Europe/Berlin" }).format(new Date(v.kickoff))) : null);
const goalsOf = (v: Visit) => v.home_goals! + v.away_goals!;
const marginOf = (v: Visit) => Math.abs(v.home_goals! - v.away_goals!);
const seasonOf = (d: string) => (Number(d.slice(5, 7)) < 7 ? Number(d.slice(0, 4)) - 1 : Number(d.slice(0, 4)));
const dayNum = (iso: string) => Math.floor(new Date(iso.slice(0, 10) + "T12:00:00Z").getTime() / 864e5);
const max = (m: Map<unknown, number>) => Math.max(0, ...m.values());
function countBy<T>(list: T[], key: (x: T) => string | null | undefined) {
  const m = new Map<string, number>();
  for (const x of list) {
    const k = key(x);
    if (k != null) m.set(k, (m.get(k) || 0) + 1);
  }
  return m;
}
function km(a: Stadium, b: Stadium) {
  const r = (d: number) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** Stufen-Familie: ein Wert, mehrere Schwellen (Bronze → Diamant) */
interface Family {
  id: string;
  cat: string;
  icon: BadgeIcon;
  steps: number[];
  title: (n: number, i: number) => string;
  desc: (n: number) => string;
  value: (c: Ctx) => number;
  /** feste Stufe statt automatischer Verteilung */
  tiers?: Tier[];
}

const FAMILIES: Family[] = [
  // Sammler
  { id: "besuche", cat: "sammeln", icon: "ball", steps: [1, 10, 25, 50, 100, 250, 500, 1000], title: (n) => (n === 1 ? "Anpfiff" : `${n} Spiele`), desc: (n) => (n === 1 ? "Dein erstes Spiel eingetragen." : `${n} Spiele live im Stadion gesehen.`), value: (c) => c.vs.length },
  { id: "stadien", cat: "sammeln", icon: "stadium", steps: [5, 10, 25, 50, 100, 200, 300, 500], title: (n) => `${n} Grounds`, desc: (n) => `${n} verschiedene Stadien und Plätze besucht.`, value: (c) => c.stadiums.length },
  { id: "vereine", cat: "sammeln", icon: "shield", steps: [10, 25, 50, 100, 250], title: (n) => `${n} Vereine`, desc: (n) => `${n} verschiedene Mannschaften spielen gesehen.`, value: (c) => new Set(c.vs.flatMap((v) => [v.home_club_id || v.home_name, v.away_club_id || v.away_name])).size },
  { id: "neu-saison", cat: "sammeln", icon: "star", steps: [10, 25, 50], title: (n) => `Ground-Jäger ${n}`, desc: (n) => `${n} neue Grounds in einer einzigen Spielzeit.`, value: (c) => {
      const seen = new Set<string>();
      const per = new Map<number, number>();
      for (const v of c.vs) if (v.stadium_id && !seen.has(v.stadium_id)) {
        seen.add(v.stadium_id);
        const s = seasonOf(v.match_date);
        per.set(s, (per.get(s) || 0) + 1);
      }
      return max(per);
    } },

  // Treue
  { id: "stammplatz", cat: "treue", icon: "heart", steps: [10, 25, 50, 100, 250], title: (n, i) => ["Stammgast", "Dauerkarte", "Inventar", "Legende", "Ehrenmitglied"][i] ?? `${n}× im selben Stadion`, desc: (n) => `${n} Besuche im selben Stadion.`, value: (c) => max(countBy(c.vs, (v) => v.stadium_id)) },
  { id: "verein", cat: "treue", icon: "crown", steps: [10, 25, 50, 100, 200], title: (n) => `Treuer Fan ${n}`, desc: (n) => `Denselben Verein ${n}× gesehen (Heim oder Auswärts).`, value: (c) => max(countBy(c.vs.flatMap((v) => [v.home_club_id || v.home_name, v.away_club_id || v.away_name]), (x) => x)) },
  { id: "spielzeiten", cat: "treue", icon: "calendar", steps: [3, 5, 10, 20, 30], title: (n) => `${n} Spielzeiten`, desc: (n) => `In ${n} verschiedenen Spielzeiten dabei gewesen.`, value: (c) => new Set(c.vs.map((v) => seasonOf(v.match_date))).size },
  { id: "saison", cat: "treue", icon: "flame", steps: [20, 35, 50, 75, 100], title: (n) => `${n} in einer Saison`, desc: (n) => `${n} Spiele in einer einzigen Spielzeit.`, value: (c) => max(countBy(c.vs, (v) => String(seasonOf(v.match_date)))) },
  { id: "wochen", cat: "treue", icon: "bolt", steps: [4, 8, 15, 30], title: (n) => `${n} Wochen am Stück`, desc: (n) => `${n} Wochen in Folge mindestens ein Spiel.`, value: (c) => {
      const w = [...new Set(c.vs.map((v) => Math.floor((dayNum(v.match_date) + 3) / 7)))].sort((a, b) => a - b);
      let s = 0, best = 0;
      for (let i = 0; i < w.length; i++) best = Math.max(best, (s = i && w[i] === w[i - 1] + 1 ? s + 1 : 1));
      return best;
    } },

  // Ergebnisse
  { id: "torfestival", cat: "ergebnisse", icon: "target", steps: [7, 9, 11], tiers: [1, 2, 4], title: (_n, i) => ["Torfestival", "Torregen", "Schützenfest"][i], desc: (n) => `Ein Spiel mit ${n} oder mehr Toren gesehen.`, value: (c) => Math.max(0, ...c.scored.map(goalsOf)) },
  { id: "kantersieg", cat: "ergebnisse", icon: "bolt", steps: [5, 7, 10], tiers: [1, 2, 4], title: (_n, i) => ["Kantersieg", "Abfuhr", "Zweistellig"][i], desc: (n) => `Ein Spiel mit ${n} oder mehr Toren Unterschied gesehen.`, value: (c) => Math.max(0, ...c.scored.map(marginOf)) },
  { id: "nullnummer", cat: "ergebnisse", icon: "zero", steps: [1, 5, 10], tiers: [0, 1, 2], title: (_n, i) => ["Nullnummer", "Torlos glücklich", "Beton-Fan"][i], desc: (n) => (n === 1 ? "Ein 0:0 überstanden." : `${n}× 0:0 gesehen – und trotzdem wiedergekommen.`), value: (c) => c.scored.filter((v) => goalsOf(v) === 0).length },
  { id: "remis", cat: "ergebnisse", icon: "layers", steps: [3, 4], tiers: [1, 3], title: (_n, i) => ["Spektakel-Remis", "Wahnsinns-Remis"][i], desc: (n) => `Ein Unentschieden mit ${n}:${n} oder höher gesehen.`, value: (c) => Math.max(0, ...c.scored.filter((v) => v.home_goals === v.away_goals).map((v) => v.home_goals!)) },
  { id: "auswaerts", cat: "ergebnisse", icon: "route", steps: [4, 6], tiers: [1, 3], title: (_n, i) => ["Auswärtsgala", "Auswärtsdemütigung"][i], desc: (n) => `Ein Auswärtssieg mit ${n} oder mehr Toren Vorsprung.`, value: (c) => Math.max(0, ...c.scored.map((v) => v.away_goals! - v.home_goals!)) },
  { id: "tore", cat: "ergebnisse", icon: "ball", steps: [100, 250, 500, 1000, 2500], title: (n) => `${n} Tore`, desc: (n) => `Insgesamt ${n} Tore live gesehen.`, value: (c) => c.scored.reduce((s, v) => s + goalsOf(v), 0) },

  // Unterwegs
  { id: "staedte", cat: "unterwegs", icon: "city", steps: [10, 25, 50, 100, 200], title: (n) => `${n} Städte`, desc: (n) => `Fußball in ${n} verschiedenen Orten gesehen.`, value: (c) => new Set(c.stadiums.map((s) => s.city).filter(Boolean)).size },
  { id: "km", cat: "unterwegs", icon: "route", steps: [1000, 5000, 10000, 25000, 50000], title: (n) => `${n.toLocaleString("de-DE")} km`, desc: (n) => `${n.toLocaleString("de-DE")} km Luftlinie zwischen deinen Spielen.`, value: (c) => {
      let sum = 0;
      let prev: Stadium | undefined;
      for (const v of c.vs) {
        const s = v.stadium_id ? c.catalog.stadiumById.get(v.stadium_id) : undefined;
        if (!s) continue;
        if (prev && prev.id !== s.id) sum += km(prev, s);
        prev = s;
      }
      return Math.round(sum);
    } },
  { id: "laender", cat: "unterwegs", icon: "flag", steps: [2, 3, 5], tiers: [1, 2, 3], title: (n) => `Grenzgänger ${n}`, desc: (n) => `Stadien in ${n} Ländern besucht.`, value: (c) => new Set(c.stadiums.map((s) => s.country)).size },
  { id: "doppel", cat: "unterwegs", icon: "clock", steps: [2, 3], tiers: [1, 3], title: (_n, i) => ["Doppelpack", "Dreierpack"][i], desc: (n) => `${n} Spiele an einem Tag.`, value: (c) => max(countBy(c.vs, (v) => v.match_date.slice(0, 10))) },
  { id: "wochenende", cat: "unterwegs", icon: "calendar", steps: [3, 4, 5], tiers: [1, 2, 3], title: (n) => `Hopping-Wochenende ${n}`, desc: (n) => `${n} Spiele an einem Wochenende (Fr–So).`, value: (c) => max(countBy(c.vs.filter((v) => [0, 5, 6].includes(new Date(v.match_date.slice(0, 10) + "T12:00:00Z").getUTCDay())), (v) => String(Math.floor((dayNum(v.match_date) + 4) / 7)))) },

  // Kalender
  { id: "flutlicht", cat: "kalender", icon: "moon", steps: [1, 10, 25, 50], title: (_n, i) => ["Flutlicht", "Nachtschwärmer", "Flutlicht-Fan", "Flutlicht-Legende"][i], desc: (n) => (n === 1 ? "Ein Spiel mit Anstoß ab 19 Uhr." : `${n} Abendspiele mit Anstoß ab 19 Uhr.`), value: (c) => c.vs.filter((v) => (hourOf(v) ?? 0) >= 19).length },
  { id: "frueh", cat: "kalender", icon: "sun", steps: [1, 10], tiers: [0, 2], title: (_n, i) => ["Frühschoppen", "Frühaufsteher"][i], desc: (n) => (n === 1 ? "Ein Spiel mit Anstoß vor 13 Uhr." : `${n} Spiele mit Anstoß vor 13 Uhr.`), value: (c) => c.vs.filter((v) => (hourOf(v) ?? 99) < 13).length },
  { id: "winter", cat: "kalender", icon: "snow", steps: [5, 15, 30], title: (_n, i) => ["Winterhart", "Frostbeule", "Eisheiliger"][i], desc: (n) => `${n} Spiele im Dezember, Januar oder Februar.`, value: (c) => c.vs.filter((v) => [12, 1, 2].includes(Number(v.match_date.slice(5, 7)))).length },
  { id: "monate", cat: "kalender", icon: "calendar", steps: [12], tiers: [3], title: () => "Das ganze Jahr", desc: () => "In jedem der 12 Monate ein Spiel gesehen.", value: (c) => new Set(c.vs.map((v) => v.match_date.slice(5, 7))).size },
  { id: "wochentage", cat: "kalender", icon: "clock", steps: [7], tiers: [2], title: () => "Jeden Tag Fußball", desc: () => "An allen sieben Wochentagen ein Spiel gesehen.", value: (c) => new Set(c.vs.map((v) => new Date(v.match_date.slice(0, 10) + "T12:00:00Z").getUTCDay())).size },
  { id: "feiertag", cat: "kalender", icon: "gift", steps: [1], tiers: [2], title: () => "Zwischen den Jahren", desc: () => "Ein Spiel zwischen dem 24. und 31. Dezember.", value: (c) => c.vs.filter((v) => v.match_date.slice(5, 7) === "12" && Number(v.match_date.slice(8, 10)) >= 24).length },

  // Besondere Spiele
  { id: "pokal", cat: "besonders", icon: "trophy", steps: [1, 10, 25], title: (_n, i) => ["Pokalnacht", "Pokalfighter", "Pokalexperte"][i], desc: (n) => (n === 1 ? "Ein Pokalspiel gesehen." : `${n} Pokalspiele gesehen.`), value: (c) => c.vs.filter((v) => /pokal|cup/i.test(v.competition || "")).length },
  { id: "finale", cat: "besonders", icon: "trophy", steps: [1, 3], tiers: [3, 4], title: (_n, i) => ["Finale!", "Finalist"][i], desc: (n) => (n === 1 ? "Bei einem Pokalfinale dabei gewesen." : `${n} Pokalfinals live gesehen.`), value: (c) => c.vs.filter((v) => /pokal|cup/i.test(v.competition || "") && /finale?\b/i.test(v.round || "")).length },
  { id: "derby", cat: "besonders", icon: "flame", steps: [1, 5, 15], tiers: [1, 2, 3], title: (_n, i) => ["Stadtderby", "Derbykenner", "Derbysüchtig"][i], desc: (n) => (n === 1 ? "Ein Derby zweier Vereine aus derselben Stadt." : `${n} Stadtderbys gesehen.`), value: (c) => c.vs.filter((v) => {
      const h = v.home_club_id ? c.catalog.clubById.get(v.home_club_id) : undefined;
      const a = v.away_club_id ? c.catalog.clubById.get(v.away_club_id) : undefined;
      return !!h?.city && h.city === a?.city;
    }).length },
  { id: "tempel", cat: "besonders", icon: "stadium", steps: [1], tiers: [2], title: () => "Fußballtempel", desc: () => "In einem Stadion mit mindestens 60.000 Plätzen.", value: (c) => c.stadiums.filter((s) => (s.capacity || 0) >= 60000).length },
  { id: "pyramide", cat: "besonders", icon: "layers", steps: [3, 5, 6], tiers: [1, 3, 4], title: (_n, i) => ["Pyramiden-Kletterer", "Pyramide bis Oberliga", "Ganze Pyramide"][i], desc: (n) => (n === 6 ? "Spiele von der Bundesliga bis zu den Amateuren (6 Ebenen) gesehen." : `Heimspiele auf ${n} verschiedenen Liga-Ebenen gesehen.`), value: (c) => new Set(c.vs.map((v) => levelOf(v, c.catalog)).filter((x) => x != null)).size },

  // Basis
  { id: "amateur", cat: "basis", icon: "grass", steps: [1, 10, 25, 50, 100], title: (_n, i) => ["Graswurzel", "Sportplatz-Kenner", "Kreisliga-Held", "Asche-Veteran", "Basis-Legende"][i], desc: (n) => (n === 1 ? "Ein Spiel unterhalb der Oberliga gesehen." : `${n} Spiele unterhalb der Oberliga gesehen.`), value: (c) => c.vs.filter((v) => levelOf(v, c.catalog) === 6).length },
  { id: "plaetze", cat: "basis", icon: "pin", steps: [5, 25, 50, 100], title: (n) => `${n} Sportplätze`, desc: (n) => `${n} verschiedene Amateurplätze besucht.`, value: (c) => c.stadiums.filter((s) => (c.catalog.stadiumTier.get(s.id) ?? 6) >= 6).length },
  { id: "community", cat: "basis", icon: "users", steps: [1, 10, 50], title: (_n, i) => ["Chronist", "Spielberichterstatter", "Archivar"][i], desc: (n) => (n === 1 ? "Ein Spiel für alle eingetragen oder bestätigt." : `${n} Community-Spiele eingetragen oder bestätigt.`), value: (c) => c.vs.filter((v) => v.external_id?.startsWith("um:")).length },
];

/** Liga-Ebene eines Besuchs (1 = Bundesliga … 5 = Oberliga, 6 = darunter) */
function levelOf(v: Visit, catalog: Catalog): number | null {
  const h = v.home_club_id ? catalog.clubById.get(v.home_club_id) : undefined;
  const comp = v.competition || "";
  if (/^bundesliga$/i.test(comp)) return 1;
  if (/^2\. bundesliga/i.test(comp)) return 2;
  if (/^3\. liga/i.test(comp)) return 3;
  if (/^regionalliga/i.test(comp)) return 4;
  if (/^oberliga|^bayernliga|^hessenliga|^bremen-liga|^hamburg-liga|^niedersachsenliga|^westfalenliga|^verbandsliga/i.test(comp) && !/pokal/i.test(comp)) return 5;
  if (h?.league_id) return catalog.leagueLevel.get(h.league_id) ?? null;
  if (v.external_id?.startsWith("um:") || (v.stadium_id && (catalog.stadiumTier.get(v.stadium_id) ?? 6) >= 6)) return 6;
  return null;
}

const LEVEL_TIER: Record<number, Tier> = { 1: 4, 2: 3, 3: 3, 4: 2, 5: 1 };

export function computeAchievements(visits: Visit[], catalog: Catalog, stored: Set<string> = new Set()): Achievement[] {
  const vs = [...visits].sort((a, b) => a.match_date.localeCompare(b.match_date));
  const scored = vs.filter((v) => v.home_goals != null && v.away_goals != null);
  const sids = new Set(vs.map((v) => v.stadium_id).filter((x): x is string => !!x));
  const stadiums = [...sids].map((id) => catalog.stadiumById.get(id)).filter((s): s is Stadium => !!s);
  const ctx: Ctx = { vs, scored, stadiums, catalog };
  const out: Achievement[] = [];
  let order = 0;
  for (const f of FAMILIES) {
    const value = f.value(ctx);
    f.steps.forEach((n, i) => {
      // Stufen gleichmäßig auf Bronze…Diamant verteilen
      const tier = (f.tiers?.[i] ?? Math.min(4, Math.round((i * 4) / Math.max(1, f.steps.length - 1)))) as Tier;
      const key = `${f.id}:${n}`;
      out.push({ key, cat: f.cat, title: f.title(n, i), desc: f.desc(n), icon: f.icon, tier, goal: n, value, unlocked: value >= n || stored.has(key), order: order++ });
    });
  }
  // Ligen komplett: alle aktuellen Heimstadien einer Liga besucht
  const leagues = [...catalog.leagues].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, "de"));
  for (const l of leagues) {
    const ids = new Set(catalog.clubs.filter((c) => c.league_id === l.id && c.stadium_id && c.active !== false).map((c) => c.stadium_id!));
    if (ids.size < 4) continue;
    const done = [...ids].filter((id) => sids.has(id)).length;
    const key = `liga:${l.id}`.slice(0, 60);
    out.push({
      key,
      cat: "ligen",
      title: l.name,
      desc: `Alle ${ids.size} aktuellen Stadien der ${l.name} besucht.`,
      icon: l.level <= 3 ? "trophy" : "stadium",
      tier: LEVEL_TIER[l.level] ?? 1,
      goal: ids.size,
      value: done,
      unlocked: done >= ids.size || stored.has(key),
      order: order++,
    });
  }
  return out;
}
