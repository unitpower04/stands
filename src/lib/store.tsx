import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { supabase } from "./supabase";
import type { Club, League, Plan, Profile, Stadium, Visit } from "./types";

export interface Catalog {
  stadiums: Stadium[];
  clubs: Club[];
  leagues: League[];
  stadiumById: Map<string, Stadium>;
  clubById: Map<string, Club>;
  clubByOld: Map<number, Club>; // OpenLigaDB-Team-ID -> Verein
  clubsByStadium: Map<string, Club[]>;
  /** Wichtigkeit je Stadion: Liga-Ebene des höchstklassigen aktuellen Vereins (1 = Bundesliga); nur frühere Stadien: 5 */
  stadiumTier: Map<string, number>;
  leagueLevel: Map<string, number>;
  /** Anzahl der Stadien bis Oberliga (ohne Amateur-Katalog) */
  coreStadiums: number;
  /** Amateur-Katalog (alle Vereine/Sportplätze aus OSM/Wikidata/Nutzern) geladen */
  amateur: boolean;
}

interface Store {
  session: Session | null;
  authReady: boolean;
  catalog: Catalog | null;
  catalogError: string | null;
  profile: Profile | null;
  favorites: string[]; // club ids
  visits: Visit[];
  visitsLoaded: boolean;
  refreshVisits: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  toggleFavorite: (clubId: string) => Promise<void>;
  /** eigene geplante Spiele (alle) */
  plans: Plan[];
  /** kommende geplante Spiele von Freunden (mit Namen) */
  friendPlans: Plan[];
  refreshPlans: () => Promise<void>;
  settings: Settings;
  setSettings: (s: Partial<Settings>) => void;
  /** Amateur-Katalog neu laden (nach neu angelegtem Verein/Platz) */
  refreshAmateur: () => Promise<void>;
}

/** Geräte-Einstellungen (localStorage) */
export interface Settings {
  radius: number; // km, Standard für "Spiele finden"
  sort: "liga" | "entfernung" | "datum";
  days: number; // Standard-Zeitraum in Tagen
}
const DEFAULT_SETTINGS: Settings = { radius: 50, sort: "liga", days: 14 };
function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("stands:settings") || "{}") };
  } catch {
    return DEFAULT_SETTINGS;
  }
}


const Ctx = createContext<Store | null>(null);

/**
 * Zahlen-ID eines Vereins für die Spiellisten: OpenLigaDB-Team-ID, sonst eine stabile negative Zahl aus der Vereins-ID
 * (Vereine aus dem fussball.de-Abgleich haben keine OpenLigaDB-ID).
 */
export function clubNum(c: Pick<Club, "id" | "openligadb_id">) {
  return c.openligadb_id ?? -strHash(c.id);
}
export function strHash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return (Math.abs(h) % 2_000_000_000) + 1;
}

/** Alle Zeilen einer Tabelle (PostgREST liefert höchstens 1000 pro Abruf) */
async function selectAll<T>(table: string, cols: string, build?: (q: any) => any): Promise<{ data: T[] | null; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select(cols);
    if (build) q = build(q);
    const { data, error } = await q.range(from, from + 999);
    if (error) return { data: null, error };
    out.push(...(data as T[]));
    if (data.length < 1000) return { data: out, error: null };
  }
}

const STADIUM_COLS =
  "id,name,city,country,lat,lng,bearing,capacity,opened,architect,owner,cost_eur,address,website,wikidata,wikipedia_de,commons_category,image,historic,source,active";
const CLUB_COLS =
  "id,name,short_name,city,country,league_id,stadium_id,color_primary,color_secondary,logo_url,openligadb_id,wikidata,active,stadium_history,fd_team,wikipedia_de,source";

export const isAmateur = (x: { source?: string | null }) => x.source === "osm" || x.source === "wd" || x.source === "user";

/** Amateur-Katalog: kompakte Zeilen aus amateur_catalog() */
interface AmateurRaw {
  stadiums: [string, string, string | null, number, number, boolean, string | null, string | null, number | null, string][];
  clubs: [string, string, string | null, string | null, string | null, string | null, boolean, string][];
}
const AMATEUR_KEY = "stands:amateur:v1";
const AMATEUR_TTL = 12 * 36e5; // 12 h – freigegebene Vorschläge erscheinen bald bei allen

function parseAmateur(raw: AmateurRaw): { stadiums: Stadium[]; clubs: Club[] } {
  const stadiums = raw.stadiums.map(
    ([id, name, city, lat, lng, active, wikipedia_de, image, capacity, source]): Stadium => ({
      id, name, city, lat, lng, active, wikipedia_de, image, capacity, source,
      country: "DE", bearing: 0, opened: null, architect: null, owner: null, cost_eur: null, address: null, website: null, wikidata: null, commons_category: null,
    }),
  );
  const clubs = raw.clubs.map(
    ([id, name, city, stadium_id, logo_url, wikipedia_de, active, source]): Club => ({
      id, name, city, stadium_id, logo_url, wikipedia_de, active, source,
      short_name: null, country: "DE", league_id: null, color_primary: null, color_secondary: null, openligadb_id: null,
    }),
  );
  return { stadiums, clubs };
}

async function loadAmateur(force = false): Promise<{ stadiums: Stadium[]; clubs: Club[] } | null> {
  if (!force) {
    try {
      const c = JSON.parse(localStorage.getItem(AMATEUR_KEY) || "null");
      if (c && Date.now() - c.t < AMATEUR_TTL) return parseAmateur(c.d);
    } catch {
      /* Cache defekt */
    }
  }
  const { data, error } = await supabase.rpc("amateur_catalog");
  if (error || !data) return null;
  try {
    localStorage.setItem(AMATEUR_KEY, JSON.stringify({ t: Date.now(), d: data }));
  } catch {
    /* Speicher voll – dann eben ohne Cache */
  }
  return parseAmateur(data as AmateurRaw);
}

function buildCatalog(stadiums: Stadium[], clubs: Club[], leagues: League[], amateur = false): Catalog {
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "de");
  stadiums.sort(byName);
  clubs.sort(byName);
  const clubsByStadium = new Map<string, Club[]>();
  for (const c of clubs) {
    if (!c.stadium_id || c.active === false) continue;
    clubsByStadium.set(c.stadium_id, [...(clubsByStadium.get(c.stadium_id) || []), c]);
  }
  // frühere Heimvereine hinten anhängen (z. B. Olympiastadion München → Bayern, 1860)
  for (const c of clubs)
    for (const h of c.stadium_history || []) {
      const list = clubsByStadium.get(h.stadium_id) || [];
      if (!list.includes(c)) clubsByStadium.set(h.stadium_id, [...list, c]);
    }
  const leagueLevel = new Map(leagues.map((l) => [l.id, l.level]));
  const stadiumTier = new Map<string, number>();
  // 5: nur frühere Heimstätte, 6: Amateurplatz aus dem Katalog
  for (const st of stadiums) stadiumTier.set(st.id, isAmateur(st) ? 6 : 5);
  for (const c of clubs) {
    if (!c.stadium_id || isAmateur(c) || c.active === false) continue;
    const lv = leagueLevel.get(c.league_id || "") ?? 5;
    stadiumTier.set(c.stadium_id, Math.min(stadiumTier.get(c.stadium_id) ?? 6, lv));
  }
  return {
    stadiums,
    clubs,
    stadiumTier,
    coreStadiums: stadiums.filter((s) => !isAmateur(s)).length,
    amateur,
    leagueLevel,
    leagues,
    stadiumById: new Map(stadiums.map((s) => [s.id, s])),
    clubById: new Map(clubs.map((c) => [c.id, c])),
    clubByOld: new Map(clubs.map((c) => [clubNum(c), c])),
    clubsByStadium,
  };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [favorites, setFavorites] = useState<string[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [visitsLoaded, setVisitsLoaded] = useState(false);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [friendPlans, setFriendPlans] = useState<Plan[]>([]);
  const [settings, setSettingsState] = useState<Settings>(loadSettings);
  const setSettings = useCallback((patch: Partial<Settings>) => {
    setSettingsState((old) => {
      const next = { ...old, ...patch };
      localStorage.setItem("stands:settings", JSON.stringify(next));
      return next;
    });
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Stammdaten (öffentlich lesbar)
  useEffect(() => {
    (async () => {
      const core = (q: any) => q.or("source.is.null,source.eq.fd");
      const [s, c, l] = await Promise.all([
        selectAll<Stadium>("stadiums", STADIUM_COLS, (q) => core(q).order("id")),
        selectAll<Club>("clubs", CLUB_COLS, (q) => core(q).eq("active", true).order("id")),
        selectAll<League>("leagues", "*", (q) => q.eq("active", true).order("sort").order("id")),
      ]);
      const err = s.error || c.error || l.error;
      if (err) {
        setCatalogError(err.message);
        return;
      }
      const base = { s: s.data as Stadium[], c: c.data as Club[], l: l.data as League[] };
      coreRef.current = base;
      setCatalog(buildCatalog([...base.s], [...base.c], base.l));
      // danach (im Hintergrund) alle übrigen deutschen Vereine und Sportplätze
      const am = await loadAmateur();
      if (am) setCatalog(buildCatalog([...base.s, ...am.stadiums], [...base.c, ...am.clubs], base.l, true));
    })();
  }, []);

  const coreRef = useRef<{ s: Stadium[]; c: Club[]; l: League[] } | null>(null);
  const refreshAmateur = useCallback(async () => {
    const base = coreRef.current;
    const am = await loadAmateur(true);
    if (base && am) setCatalog(buildCatalog([...base.s, ...am.stadiums], [...base.c, ...am.clubs], base.l, true));
  }, []);

  const uid = session?.user.id;

  const refreshProfile = useCallback(async () => {
    if (!uid) return;
    const [p, f] = await Promise.all([
      supabase.from("profiles").select("id,display_name,friend_code,share_visits,share_plans,public_profile,is_admin").eq("id", uid).single(),
      supabase.from("favorite_clubs").select("club_id").eq("user_id", uid),
    ]);
    if (p.data) setProfile(p.data as Profile);
    if (f.data) setFavorites(f.data.map((r) => r.club_id as string));
  }, [uid]);

  const refreshVisits = useCallback(async () => {
    if (!uid) return;
    const { data } = await supabase.from("visits").select("*").eq("user_id", uid).order("match_date", { ascending: false });
    setVisits((data as Visit[]) || []);
    setVisitsLoaded(true);
  }, [uid]);

  const refreshPlans = useCallback(async () => {
    if (!uid) return;
    const today = new Date().toISOString().slice(0, 10);
    const [mine, friends] = await Promise.all([
      supabase.from("plans").select("*").eq("user_id", uid).order("match_date"),
      supabase.from("plans").select("*, profiles(display_name)").neq("user_id", uid).gte("match_date", today).order("match_date").limit(300),
    ]);
    setPlans((mine.data as Plan[]) || []);
    setFriendPlans((friends.data as Plan[]) || []);
  }, [uid]);

  useEffect(() => {
    if (!uid) {
      setPlans([]);
      setFriendPlans([]);
      setProfile(null);
      setFavorites([]);
      setVisits([]);
      setVisitsLoaded(false);
      return;
    }
    refreshProfile();
    refreshVisits();
    refreshPlans();
  }, [uid, refreshProfile, refreshVisits, refreshPlans]);

  const toggleFavorite = useCallback(
    async (clubId: string) => {
      if (!uid) return;
      if (favorites.includes(clubId)) {
        setFavorites((f) => f.filter((x) => x !== clubId));
        await supabase.from("favorite_clubs").delete().eq("user_id", uid).eq("club_id", clubId);
      } else {
        setFavorites((f) => [...f, clubId]);
        await supabase.from("favorite_clubs").insert({ club_id: clubId });
      }
    },
    [uid, favorites],
  );

  const value = useMemo<Store>(
    () => ({ session, authReady, catalog, catalogError, profile, favorites, visits, visitsLoaded, refreshVisits, refreshProfile, toggleFavorite, plans, friendPlans, refreshPlans, settings, setSettings, refreshAmateur }),
    [session, authReady, catalog, catalogError, profile, favorites, visits, visitsLoaded, refreshVisits, refreshProfile, toggleFavorite, plans, friendPlans, refreshPlans, settings, setSettings, refreshAmateur],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const s = useContext(Ctx);
  if (!s) throw new Error("StoreProvider fehlt");
  return s;
}

/** Anzahl Besuche je Stadion */
/** Heimstadion eines Vereins an einem Datum (berücksichtigt frühere Stadien, z. B. Parkstadion bis 2001) */
export function stadiumIdFor(club: Club | undefined, date: string): string | null {
  if (!club) return null;
  const d = date.slice(0, 10);
  const past = [...(club.stadium_history || [])].sort((a, b) => a.until.localeCompare(b.until)).find((h) => d <= h.until);
  return past?.stadium_id ?? club.stadium_id;
}

export function visitCounts(visits: Visit[]) {
  const m = new Map<string, number>();
  for (const v of visits) if (v.stadium_id) m.set(v.stadium_id, (m.get(v.stadium_id) || 0) + 1);
  return m;
}
