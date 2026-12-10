import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { CommunityMatch, Visit } from "./types";

/** Besuchs-ID eines von Nutzern eingetragenen Spiels */
export const umExt = (id: string) => `um:${id}`;

export const seasonOf = (date: string) => {
  const y = Number(date.slice(0, 4));
  return Number(date.slice(5, 7)) < 7 ? y - 1 : y;
};

/** Besuch zu einem Community-Spiel ("Ich war auch da") */
export function communityVisitRow(m: CommunityMatch, note?: string | null): Partial<Visit> {
  return {
    stadium_id: m.stadium_id,
    match_date: m.match_date,
    kickoff: m.kickoff ? `${m.match_date}T${m.kickoff}` : null,
    home_name: m.home_name,
    away_name: m.away_name,
    home_club_id: m.home_club_id,
    away_club_id: m.away_club_id,
    home_goals: m.home_goals,
    away_goals: m.away_goals,
    competition: m.competition,
    season: seasonOf(m.match_date),
    source: "community",
    external_id: umExt(m.id),
    note: note ?? null,
  };
}

export async function joinMatch(m: CommunityMatch) {
  const { error } = await supabase.from("visits").insert(communityVisitRow(m));
  if (error && error.code !== "23505") throw new Error(error.message);
}

/** Wie viele Nutzer waren bei diesen Spielen (nur Zahlen) */
export function useAttendance(extIds: (string | null | undefined)[], refresh = 0) {
  const ids = [...new Set(extIds.filter((x): x is string => !!x))].sort();
  const key = ids.join("|");
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    if (!key) return setCounts(new Map());
    let alive = true;
    supabase.rpc("attendance", { p_ext: key.split("|").slice(0, 500) }).then(({ data }) => {
      if (alive && data) setCounts(new Map((data as { external_id: string; n: number }[]).map((r) => [r.external_id, r.n])));
    });
    return () => {
      alive = false;
    };
  }, [key, refresh]);
  return counts;
}

export interface GroundStats {
  match: number;
  visitors: number;
  visits: number;
  me: number;
  top: { name: string; n: number; me: boolean } | null;
  streak: { name: string; n: number; von: number; bis: number; me: boolean } | null;
}

export async function groundStats(stadiumId: string, ext?: string | null): Promise<GroundStats | null> {
  const { data } = await supabase.rpc("ground_stats", { p_stadium: stadiumId, p_ext: ext ?? null });
  return (data as GroundStats) ?? null;
}

export async function communityMatchesAt(stadiumId: string, limit = 20): Promise<CommunityMatch[]> {
  const { data } = await supabase.from("community_matches").select("*").eq("stadium_id", stadiumId).order("match_date", { ascending: false }).limit(limit);
  return (data as CommunityMatch[]) || [];
}

/** schon eingetragene Spiele an einem Tag (für den Dubletten-Hinweis beim Eintragen) */
export async function communityMatchesOn(date: string, opts: { stadiumId?: string | null; clubIds?: string[] }): Promise<CommunityMatch[]> {
  const { data } = await supabase.from("community_matches").select("*").eq("match_date", date).limit(50);
  const list = (data as CommunityMatch[]) || [];
  const ids = new Set(opts.clubIds?.filter(Boolean));
  return list.filter(
    (m) => (opts.stadiumId && m.stadium_id === opts.stadiumId) || (m.home_club_id && ids.has(m.home_club_id)) || (m.away_club_id && ids.has(m.away_club_id)),
  );
}

export const seasonText = (s: number) => `${s}/${String((s + 1) % 100).padStart(2, "0")}`;
