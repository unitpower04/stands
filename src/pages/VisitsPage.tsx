import { Link } from "react-router";
import { Icon } from "../components/Icon";
import { StatsRow, VisitList } from "../components/VisitList";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { Visit } from "../lib/types";

export default function VisitsPage() {
  const { visits, visitsLoaded, catalog, refreshVisits } = useStore();

  async function remove(v: Visit) {
    if (!confirm(`„${v.home_name} – ${v.away_name}“ wirklich löschen?`)) return;
    await supabase.from("visits").delete().eq("id", v.id);
    refreshVisits();
  }

  return (
    <div className="safe-top mx-auto max-w-xl px-4 pt-4 pb-10">
      <h1 className="mb-4 text-2xl font-extrabold">Meine Spiele</h1>
      <StatsRow visits={visits} total={catalog?.stadiums.length ?? 0} />
      <div className="mt-6">
        {visitsLoaded && visits.length === 0 ? (
          <div className="card flex flex-col items-center px-6 py-10 text-center">
            <Icon name="ticket" className="mb-3 h-10 w-10 text-muted" />
            <p className="font-semibold">Noch keine Spiele eingetragen</p>
            <p className="mt-1 text-sm text-muted">Trag dein erstes Spiel ein – das Stadion leuchtet dann auf der Karte in Vereinsfarben.</p>
            <Link to="/spiele/neu" className="btn-primary mt-5">
              <Icon name="plus" className="h-4 w-4" /> Erstes Spiel eintragen
            </Link>
          </div>
        ) : (
          <VisitList visits={visits} onDelete={remove} />
        )}
      </div>
    </div>
  );
}
