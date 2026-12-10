import { useEffect, useState } from "react";
import { Link } from "react-router";
import { communityMatchesAt, groundStats, joinMatch, seasonText, umExt, useAttendance, type GroundStats } from "../lib/community";
import { fmtDate, score } from "../lib/format";
import { useStore } from "../lib/store";
import type { CommunityMatch } from "../lib/types";
import { Icon } from "./Icon";

/** Wie viele waren hier, Top-Besucher und längste Serie (nur öffentliche Profile) */
export function GroundStatsBox({ stadiumId, ext }: { stadiumId: string; ext?: string | null }) {
  const { visits, profile } = useStore();
  const [st, setSt] = useState<GroundStats | null>(null);
  const mine = visits.filter((v) => v.stadium_id === stadiumId).length;
  useEffect(() => {
    let alive = true;
    groundStats(stadiumId, ext).then((s) => alive && setSt(s));
    return () => {
      alive = false;
    };
  }, [stadiumId, ext, mine]);
  if (!st || (!st.visitors && !ext)) return null;
  return (
    <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
      {ext && st.match > 0 && (
        <div className="col-span-2 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2">
          <b>{st.match === 1 ? "Nur du" : `${st.match} Groundhopper`}</b> {st.match === 1 ? "warst bei diesem Spiel" : "waren bei diesem Spiel"}
        </div>
      )}
      <div className="rounded-xl bg-panel-2 px-3 py-2">
        <div className="text-[11px] text-muted">Hier gewesen</div>
        <div className="font-semibold">
          {st.visitors} {st.visitors === 1 ? "Person" : "Personen"} · {st.visits}×
        </div>
      </div>
      <div className="rounded-xl bg-panel-2 px-3 py-2">
        <div className="text-[11px] text-muted">Meiste Besuche</div>
        <div className="truncate font-semibold">{st.top ? `${st.top.me ? "Du" : st.top.name} · ${st.top.n}×` : "–"}</div>
      </div>
      <div className="col-span-2 rounded-xl bg-panel-2 px-3 py-2">
        <div className="text-[11px] text-muted">Längste Serie (Spielzeiten in Folge)</div>
        <div className="font-semibold">
          {st.streak ? `${st.streak.me ? "Du" : st.streak.name} · ${st.streak.n} Spielzeiten (${seasonText(st.streak.von)}–${seasonText(st.streak.bis)})` : "–"}
        </div>
      </div>
      {!profile?.public_profile && (st.top || st.streak) && (
        <Link to="/einstellungen/privatsphaere" className="col-span-2 text-[11px] text-muted underline">
          Hier erscheinen nur öffentliche Profile – in den Einstellungen freischalten
        </Link>
      )}
    </div>
  );
}

/** Von Nutzern eingetragene Spiele an diesem Platz, mit "Ich war auch da" */
export function CommunityMatches({ stadiumId }: { stadiumId: string }) {
  const { visits, refreshVisits } = useStore();
  const [list, setList] = useState<CommunityMatch[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const att = useAttendance((list || []).map((m) => umExt(m.id)), bump);
  useEffect(() => {
    let alive = true;
    communityMatchesAt(stadiumId).then((l) => alive && setList(l));
    return () => {
      alive = false;
    };
  }, [stadiumId, bump]);
  if (!list?.length) return null;
  const mine = new Set(visits.map((v) => v.external_id));
  async function join(m: CommunityMatch) {
    setBusy(m.id);
    setErr(null);
    try {
      await joinMatch(m);
      await refreshVisits();
      setBump((b) => b + 1);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(null);
  }
  return (
    <div className="mt-5 px-5">
      <h3 className="label">Von Groundhoppern eingetragen</h3>
      <ul className="space-y-1.5">
        {list.map((m) => {
          const ext = umExt(m.id);
          const n = att.get(ext) || 0;
          const done = mine.has(ext);
          return (
            <li key={m.id} className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2 text-sm">
              <span className="w-20 shrink-0 text-xs text-muted">{fmtDate(m.match_date)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  {m.home_name} – {m.away_name} <b className="tabular-nums">{score(m.home_goals, m.away_goals)}</b>
                </span>
                <span className="block text-[11px] text-muted">
                  {m.competition ? `${m.competition} · ` : ""}
                  {n} {n === 1 ? "war" : "waren"} da
                </span>
              </span>
              {done ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent">
                  <Icon name="check" className="h-4 w-4" /> dabei
                </span>
              ) : (
                <button className="btn-ghost px-2.5 py-1 text-xs" disabled={busy === m.id} onClick={() => join(m)}>
                  Ich war auch da
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {err && <p className="mt-1 text-xs text-danger">{err}</p>}
    </div>
  );
}
