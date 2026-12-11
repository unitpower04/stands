export interface Stadium {
  id: string;
  name: string;
  city: string | null;
  country: string;
  lat: number;
  lng: number;
  bearing: number;
  capacity: number | null;
  opened: number | null;
  architect: string | null;
  owner: string | null;
  cost_eur: number | null;
  address: string | null;
  website: string | null;
  wikidata: string | null;
  wikipedia_de: string | null;
  commons_category: string | null;
  image: string | null;
  historic?: boolean;
  /** Herkunft: null = gepflegt, fd = fussball.de-Abgleich, osm/wd = Katalog (OpenStreetMap/Wikidata), user = von Nutzern */
  source?: string | null;
  /** false: im letzten Monatsabgleich nicht mehr gefunden (Besuche bleiben erhalten) */
  active?: boolean;
}

export interface Club {
  id: string;
  name: string;
  short_name: string | null;
  city: string | null;
  country: string;
  league_id: string | null;
  stadium_id: string | null;
  color_primary: string | null;
  color_secondary: string | null;
  logo_url: string | null;
  openligadb_id: number | null;
  fd_team?: string | null;
  /** Wikipedia-Artikel des Vereins (bei Reserveteams der des Hauptvereins) */
  wikipedia_de?: string | null;
  /** frühere Heimstätten: bis einschließlich `until` gilt `stadium_id` */
  stadium_history?: { stadium_id: string; until: string }[];
  source?: string | null;
  active?: boolean;
}

export interface League {
  id: string;
  name: string;
  country: string;
  level: number;
  openligadb: string | null;
  /** Landesverband (Ligen aus dem fussball.de-Abgleich) */
  region?: string | null;
  fd_staffel?: string | null;
}

export interface Visit {
  id: string;
  user_id: string;
  stadium_id: string | null;
  match_date: string;
  kickoff: string | null;
  home_name: string;
  away_name: string;
  home_club_id: string | null;
  away_club_id: string | null;
  home_goals: number | null;
  away_goals: number | null;
  competition: string | null;
  season: number | null;
  round: string | null;
  source: string;
  external_id: string | null;
  note: string | null;
  created_at: string;
}

export interface Profile {
  id: string;
  display_name: string;
  friend_code: string;
  share_visits: boolean;
  share_plans: boolean;
  /** Name darf in Stadion-Bestenlisten (Top-Besucher, längste Serie) erscheinen */
  public_profile: boolean;
  /** darf Änderungsvorschläge freigeben */
  is_admin?: boolean;
}

/** Änderungsvorschlag eines Nutzers (Wappen, Name/Ort, Heimplatz, Platz) */
export interface ChangeRequest {
  id: string;
  user_id: string;
  kind: "logo" | "club" | "club_ground" | "ground";
  club_id: string | null;
  stadium_id: string | null;
  payload: { path?: string; name?: string; city?: string; stadium_id?: string; lat?: number; lng?: number };
  note: string | null;
  status: "pending" | "approved" | "rejected";
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
}

/** Von Nutzern eingetragenes Spiel (alles ohne Spielplan-Quelle) */
export interface CommunityMatch {
  id: string;
  match_date: string;
  kickoff: string | null;
  home_club_id: string | null;
  away_club_id: string | null;
  home_name: string;
  away_name: string;
  home_goals: number | null;
  away_goals: number | null;
  stadium_id: string | null;
  competition: string | null;
  created_by: string | null;
  created_at: string;
}

/** Geplantes Spiel ("Ich fahre hin") */
export interface Plan {
  id: string;
  user_id: string;
  external_id: string;
  league: string | null;
  stadium_id: string | null;
  match_date: string;
  kickoff: string | null;
  home_name: string;
  away_name: string;
  home_club_id: string | null;
  away_club_id: string | null;
  competition: string | null;
  season: number | null;
  round: string | null;
  note: string | null;
  created_at: string;
  /** nur bei Plänen von Freunden */
  profiles?: { display_name: string } | null;
}

export interface FriendRow {
  id: string;
  display_name: string;
  status: "pending" | "accepted";
  direction: "in" | "out";
  stadiums: number | null;
  games: number | null;
  last_visit: string | null;
}
