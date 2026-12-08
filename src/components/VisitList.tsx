import { Link } from "react-router";
import { fmtDate, score } from "../lib/format";
import { useStore } from "../lib/store";
import type { Visit } from "../lib/types";
import { Icon } from "./Icon";

/** Kennzahlen zu einer Besuchsliste */
export function visitStats(visits: Visit[]) {
  const stadiums = new Set(visits.map((v) => v.stadium_id).filter(Boolean));
  const goals = visits.reduce((s, v) => s + (v.home_goals ?? 0) + (v.away_goals ?? 0), 0);
  const seasons = new Set(visits.map((v) => v.match_date.slice(0, 4)));
  return { stadiums: stadiums.size, games: visits.length, goals, years: seasons.size };
}

export function StatsRow({ visits, total }: { visits: Visit[]; total: number }) {
  const s = visitStats(visits);
  const items: [string, string | number][] = [
    ["Stadien", `${s.stadiums}/${total}`],
    ["Spiele", s.games],
    ["Tore gesehen", s.goals],
    ["Ø Tore", s.games ? (s.goals / s.games).toFixed(1).replace(".", ",") : "–"],
  ];
  return (
    <div className="grid grid-cols-4 gap-2">
      {items.map(([k, v]) => (
        <div key={k} className="card px-2 py-3 text-center">
          <div className="text-xl font-extrabold text-accent tabular-nums">{v}</div>
          <div className="mt-0.5 text-[10px] leading-tight text-muted">{k}</div>
        </div>
      ))}
    </div>
  );
}

export function VisitList({ visits, onDelete }: { visits: Visit[]; onDelete?: (v: Visit) => void }) {
  const { catalog } = useStore();
  const byYear = new Map<string, Visit[]>();
  for (const v of visits) {
    const y = v.match_date.slice(0, 4);
    byYear.set(y, [...(byYear.get(y) || []), v]);
  }
  if (!visits.length) return null;
  return (
    <div className="space-y-5">
      {[...byYear.entries()].map(([year, list]) => (
        <section key={year}>
          <h2 className="label">
            {year} · {list.length} {list.length === 1 ? "Spiel" : "Spiele"}
          </h2>
          <ul className="space-y-2">
            {list.map((v) => {
              const st = v.stadium_id ? catalog?.stadiumById.get(v.stadium_id) : undefined;
              const home = v.home_club_id ? catalog?.clubById.get(v.home_club_id) : undefined;
              return (
                <li key={v.id} className="card flex items-stretch overflow-hidden">
                  <span className="w-1.5 shrink-0" style={{ background: home?.color_primary || "#3a4554" }} />
                  <div className="min-w-0 flex-1 px-3.5 py-3">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                        {v.home_name} – {v.away_name}
                      </span>
                      <span className="text-base font-extrabold tabular-nums">{score(v.home_goals, v.away_goals)}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                      <span>{fmtDate(v.match_date)}</span>
                      {v.round && <span>· {v.round}</span>}
                      {v.competition && !v.round && <span>· {v.competition}</span>}
                    </div>
                    {st ? (
                      <Link to={`/?stadion=${st.id}`} className="mt-1 inline-flex items-center gap-1 text-xs text-accent">
                        <Icon name="pin" className="h-3.5 w-3.5" /> {st.name}
                      </Link>
                    ) : (
                      <div className="mt-1 text-xs text-muted">Stadion noch nicht auf der Karte</div>
                    )}
                    {v.note && <p className="mt-1.5 text-sm text-text/80 italic">„{v.note}“</p>}
                  </div>
                  {onDelete && (
                    <button onClick={() => onDelete(v)} className="px-3 text-muted hover:text-danger" aria-label="Löschen">
                      <Icon name="trash" className="h-4 w-4" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
