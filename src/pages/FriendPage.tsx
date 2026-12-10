import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { Icon } from "../components/Icon";
import StadiumMap from "../components/StadiumMap";
import StadiumSheet from "../components/StadiumSheet";
import { StatsRow, VisitList } from "../components/VisitList";
import { useStore, visitCounts } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { Visit } from "../lib/types";
import { Avatar } from "./FriendsPage";
import { PlanButton, PlanCard } from "../components/PlanButton";

export default function FriendPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { catalog, visits: mine, friendPlans } = useStore();
  const [name, setName] = useState<string | null>(null);
  const [visits, setVisits] = useState<Visit[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<"karte" | "spiele">("karte");

  useEffect(() => {
    if (!id) return;
    (async () => {
      const [p, v] = await Promise.all([
        supabase.from("profiles").select("display_name").eq("id", id).maybeSingle(),
        supabase.from("visits").select("*").eq("user_id", id).order("match_date", { ascending: false }),
      ]);
      setName(p.data?.display_name ?? "Unbekannt");
      setVisits((v.data as Visit[]) || []);
    })();
  }, [id]);

  const counts = useMemo(() => visitCounts(visits || []), [visits]);
  const mineSet = useMemo(() => new Set(mine.map((v) => v.stadium_id).filter(Boolean)), [mine]);
  const shared = [...counts.keys()].filter((s) => mineSet.has(s)).length;
  const onlyThem = [...counts.keys()].filter((s) => !mineSet.has(s)).length;

  if (!catalog || !visits) return <div className="p-6 text-muted">Lade …</div>;
  const sel = selected ? catalog.stadiumById.get(selected) : undefined;

  async function unfriend() {
    if (!id || !confirm(`${name} wirklich als Freund entfernen?`)) return;
    await supabase.rpc("remove_friend", { other: id });
    navigate("/freunde");
  }

  return (
    <div className="flex h-full flex-col">
      <header className="safe-top border-b border-line px-4 pt-3 pb-3">
        <div className="mx-auto flex max-w-xl items-center gap-3">
          <Link to="/freunde" className="rounded-full bg-panel-2 p-2" aria-label="Zurück">
            <Icon name="back" className="h-5 w-5" />
          </Link>
          <Avatar name={name || "?"} />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-extrabold">{name}</h1>
            <p className="text-xs text-muted">
              {shared} gemeinsame Stadien · {onlyThem} kennst du noch nicht
            </p>
          </div>
          <button onClick={unfriend} className="text-xs text-muted hover:text-danger">
            Entfernen
          </button>
        </div>
        <div className="mx-auto mt-3 grid max-w-xl grid-cols-2 gap-1 rounded-xl bg-panel-2 p-1 text-sm font-semibold">
          {(["karte", "spiele"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-lg py-1.5 ${tab === t ? "bg-accent text-accent-ink" : "text-muted"}`}>
              {t === "karte" ? "Karte" : `Spiele (${visits.length})`}
            </button>
          ))}
        </div>
      </header>
      {tab === "karte" ? (
        <div className="relative flex-1">
          <StadiumMap stadiums={catalog.stadiums} clubsByStadium={catalog.clubsByStadium} tiers={catalog.stadiumTier} visited={counts} selectedId={selected} onSelect={setSelected} />
          {sel && <StadiumSheet stadium={sel} onClose={() => setSelected(null)} visitsOverride={visits} />}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto max-w-xl space-y-6 px-4 py-4">
            {friendPlans.some((p) => p.user_id === id) && (
              <section>
                <h2 className="label">Fährt demnächst zu</h2>
                <ul className="space-y-2">
                  {friendPlans
                    .filter((p) => p.user_id === id)
                    .map((p) => (
                      <li key={p.id}>
                        <PlanCard plan={p}>
                          <PlanButton item={p} />
                        </PlanCard>
                      </li>
                    ))}
                </ul>
              </section>
            )}
            <StatsRow visits={visits} total={catalog.stadiums.length} />
            {visits.length ? <VisitList visits={visits} /> : <p className="text-sm text-muted">{name} hat noch keine Spiele eingetragen.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
