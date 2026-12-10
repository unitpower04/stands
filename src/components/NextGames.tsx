import { useEffect, useState } from "react";
import { fixturesBetween, type Fixture } from "../lib/fixtures";
import { fmtDate, fmtTime } from "../lib/format";
import { matchExtId } from "../lib/openligadb";
import { useStore } from "../lib/store";
import { ClubLogo } from "./ClubLogo";
import { FriendsGoing, PlanButton, useFriendsGoing } from "./PlanButton";

/** Die nächsten Spiele in einem Stadion (nächste 8 Wochen) mit "Hinfahren" */
export function NextGames({ stadiumId }: { stadiumId: string }) {
  const { catalog } = useStore();
  const going = useFriendsGoing();
  const [games, setGames] = useState<Fixture[] | null>(null);

  useEffect(() => {
    if (!catalog) return;
    let alive = true;
    const now = new Date();
    fixturesBetween(now, new Date(now.getTime() + 56 * 864e5), catalog)
      .then((f) => alive && setGames(f.filter((x) => x.stadium?.id === stadiumId).slice(0, 3)))
      .catch(() => alive && setGames([]));
    return () => {
      alive = false;
    };
  }, [stadiumId, catalog]);

  if (!games?.length) return null;
  return (
    <div className="mt-5 px-5">
      <h3 className="label">Nächste Spiele hier</h3>
      <ul className="space-y-1.5">
        {games.map((g) => (
          <li key={g.id} className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2">
            <div className="w-14 shrink-0 text-xs">
              <div className="font-semibold">{fmtDate(g.date, { weekday: "short", day: "2-digit", month: "2-digit" })}</div>
              <div className="text-muted">{fmtTime(g.date) ?? "offen"}</div>
            </div>
            <ClubLogo name={g.away.name} url={g.away.icon} size={22} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">vs. {g.away.name}</div>
              <FriendsGoing plans={going(matchExtId(g))} />
            </div>
            <PlanButton item={g} compact />
          </li>
        ))}
      </ul>
    </div>
  );
}
