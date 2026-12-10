import type { Session } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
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

const STADIUM_COLS =
  "id,name,city,country,lat,lng,bearing,capacity,opened,architect,owner,cost_eur,address,website,wikidata,wikipedia_de,commons_category,image,historic";

function buildCatalog(stadiums: Stadium[], clubs: Club[], leagues: League[]): Catalog {
  const clubsByStadium = new Map<string, Club[]>();
  for (const c of clubs) {
    if (!c.stadium_id) continue;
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
  for (const st of stadiums) {
    const lv = clubs.filter((c) => c.stadium_id === st.id).map((c) => leagueLevel.get(c.league_id || "") ?? 5);
    stadiumTier.set(st.id, lv.length ? Math.min(...lv) : 5);
  }
  return {
    stadiums,
    clubs,
    stadiumTier,
    leagueLevel,
    leagues,
    stadiumById: new Map(stadiums.map((s) => [s.id, s])),
    clubById: new Map(clubs.map((c) => [c.id, c])),
    clubByOld: new Map(clubs.filter((c) => c.openligadb_id != null).map((c) => [c.openligadb_id!, c])),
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
      const [s, c, l] = await Promise.all([
        supabase.from("stadiums").select(STADIUM_COLS).order("name"),
        supabase.from("clubs").select("*").eq("active", true).order("name"),
        supabase.from("leagues").select("*").eq("active", true).order("sort"),
      ]);
      const err = s.error || c.error || l.error;
      if (err) {
        setCatalogError(err.message);
        return;
      }
      setCatalog(buildCatalog(s.data as Stadium[], c.data as Club[], l.data as League[]));
    })();
  }, []);

  const uid = session?.user.id;

  const refreshProfile = useCallback(async () => {
    if (!uid) return;
    const [p, f] = await Promise.all([
      supabase.from("profiles").select("id,display_name,friend_code,share_visits,share_plans").eq("id", uid).single(),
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
    () => ({ session, authReady, catalog, catalogError, profile, favorites, visits, visitsLoaded, refreshVisits, refreshProfile, toggleFavorite, plans, friendPlans, refreshPlans, settings, setSettings }),
    [session, authReady, catalog, catalogError, profile, favorites, visits, visitsLoaded, refreshVisits, refreshProfile, toggleFavorite, plans, friendPlans, refreshPlans, settings, setSettings],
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
