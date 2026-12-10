import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Icon } from "../components/Icon";
import { PlanButton, PlanCard } from "../components/PlanButton";
import { ProfileButton } from "../components/ProfileButton";
import { StatsRow, VisitList } from "../components/VisitList";
import { resultFor } from "../lib/fixtures";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { Plan, Visit } from "../lib/types";

export default function VisitsPage() {
  const { visits, visitsLoaded, catalog, refreshVisits, plans } = useStore();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "geplant" ? "geplant" : "besucht";
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = plans.filter((p) => p.match_date >= today).length;

  async function remove(v: Visit) {
    if (!confirm(`„${v.home_name} – ${v.away_name}“ wirklich löschen?`)) return;
    await supabase.from("visits").delete().eq("id", v.id);
    refreshVisits();
  }

  return (
    <div className="safe-top mx-auto max-w-xl px-4 pt-4 pb-10">
      <header className="mb-4 flex items-center gap-3">
        <h1 className="flex-1 text-2xl font-extrabold">Meine Spiele</h1>
        <ProfileButton />
      </header>

      <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-panel-2 p-1 text-sm font-semibold" role="tablist">
        {(["besucht", "geplant"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setParams(t === "geplant" ? { tab: t } : {}, { replace: true })}
            className={`rounded-lg py-1.5 ${tab === t ? "bg-accent text-accent-ink" : "text-muted"}`}
          >
            {t === "besucht" ? "Besucht" : `Geplant${upcoming ? ` (${upcoming})` : ""}`}
          </button>
        ))}
      </div>

      {tab === "geplant" ? (
        <Planned />
      ) : (
        <>
          <StatsRow visits={visits} total={catalog?.stadiums.length ?? 0} />
          {visits.length > 0 && (
            <Link to="/statistik" className="mt-2 flex items-center justify-end gap-1 text-sm font-semibold text-accent">
              Mehr Statistik <Icon name="chevron" className="h-4 w-4" />
            </Link>
          )}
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
        </>
      )}
    </div>
  );
}

function Planned() {
  const { plans, friendPlans, refreshPlans, refreshVisits } = useStore();
  const today = new Date().toISOString().slice(0, 10);
  const mine = plans.filter((p) => p.match_date >= today);
  const { visits } = useStore();
  const loggedExt = new Set(visits.map((v) => v.external_id));
  const past = plans.filter((p) => p.match_date < today && !loggedExt.has(p.external_id)).reverse();
  const myExt = new Set(plans.map((p) => p.external_id));
  const friends = friendPlans.filter((p) => !myExt.has(p.external_id));

  async function attended(p: Plan, yes: boolean) {
    if (yes) {
      const r = await resultFor(p);
      await supabase.from("visits").insert({
        stadium_id: p.stadium_id,
        match_date: p.match_date,
        kickoff: p.kickoff,
        home_name: p.home_name,
        away_name: p.away_name,
        home_club_id: p.home_club_id,
        away_club_id: p.away_club_id,
        home_goals: r.home,
        away_goals: r.away,
        competition: p.competition,
        season: p.season,
        round: p.round,
        source: p.external_id.startsWith("fd:") ? "fussballde" : "openligadb",
        external_id: p.external_id,
        note: p.note,
      });
      await refreshVisits();
    }
    await supabase.from("plans").delete().eq("id", p.id);
    await refreshPlans();
  }

  return (
    <div className="space-y-6">
      <Link to="/finden" className="card flex items-center gap-3 px-4 py-3.5 hover:border-accent">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/15 text-accent">
          <Icon name="radar" className="h-5 w-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Spiele finden</span>
          <span className="block text-xs text-muted">In der Nähe oder an deinem Reiseziel – nach Liga oder Entfernung</span>
        </span>
        <Icon name="chevron" className="h-4 w-4 text-muted" />
      </Link>

      {past.length > 0 && (
        <section>
          <h2 className="label">Warst du da?</h2>
          <ul className="space-y-2">
            {past.map((p) => (
              <li key={p.id}>
                <PlanCard plan={p}>
                  <div className="flex shrink-0 flex-col gap-1.5">
                    <button className="btn-primary px-3 py-1.5 text-xs" onClick={() => attended(p, true)}>
                      Ja
                    </button>
                    <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => attended(p, false)}>
                      Nein
                    </button>
                  </div>
                </PlanCard>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="label">Deine nächsten Spiele</h2>
        {mine.length === 0 ? (
          <p className="text-sm text-muted">Noch nichts geplant. Bei kommenden Spielen auf „Hinfahren“ tippen – deine Freunde sehen das und können sich anschließen.</p>
        ) : (
          <ul className="space-y-2">
            {mine.map((p) => (
              <li key={p.id}>
                <PlanCard plan={p}>
                  <PlanButton item={p} compact />
                </PlanCard>
                <NoteEditor plan={p} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="label">Freunde unterwegs</h2>
        {friends.length === 0 ? (
          <p className="text-sm text-muted">Gerade plant keiner deiner Freunde ein Spiel.</p>
        ) : (
          <ul className="space-y-2">
            {friends.map((p) => (
              <li key={p.id}>
                <PlanCard plan={p} showOwner>
                  <PlanButton item={p} />
                </PlanCard>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Notiz für Freunde, z. B. "Fahre ab Hamburg, 2 Plätze frei" */
function NoteEditor({ plan }: { plan: Plan }) {
  const { refreshPlans } = useStore();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(plan.note || "");
  if (!open)
    return (
      <button className="mt-1 ml-4 text-xs font-semibold text-muted hover:text-text" onClick={() => setOpen(true)}>
        {plan.note ? "Notiz ändern" : "+ Notiz für Freunde (z. B. Mitfahrgelegenheit)"}
      </button>
    );
  return (
    <form
      className="mt-1.5 flex gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        await supabase.from("plans").update({ note: text.trim() || null }).eq("id", plan.id);
        await refreshPlans();
        setOpen(false);
      }}
    >
      <input autoFocus className="input py-2 text-sm" maxLength={300} placeholder="Fahre ab Hamburg, 2 Plätze frei …" value={text} onChange={(e) => setText(e.target.value)} />
      <button className="btn-primary px-3">OK</button>
    </form>
  );
}
