import { useState } from "react";
import { Link } from "react-router";
import { fmtDate, fmtTime } from "../lib/format";
import { matchExtId } from "../lib/openligadb";
import { planRow, type Fixture } from "../lib/fixtures";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { Plan } from "../lib/types";
import { Icon } from "./Icon";

const extOf = (x: Fixture | Plan) => ("external_id" in x ? x.external_id : matchExtId(x));

/** Plan eines Freundes übernehmen ("Ich auch") – ohne dessen Notiz */
function copyPlan(p: Plan) {
  return {
    external_id: p.external_id,
    league: p.league,
    stadium_id: p.stadium_id,
    match_date: p.match_date,
    kickoff: p.kickoff,
    home_name: p.home_name,
    away_name: p.away_name,
    home_club_id: p.home_club_id,
    away_club_id: p.away_club_id,
    competition: p.competition,
    season: p.season,
    round: p.round,
  };
}

/** "Ich fahre hin" an/aus – speichert sofort */
export function usePlanToggle() {
  const { plans, refreshPlans } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  const planFor = (extId: string) => plans.find((p) => p.external_id === extId);
  async function toggle(x: Fixture | Plan) {
    const ext = extOf(x);
    if (busy) return;
    setBusy(ext);
    const existing = planFor(ext);
    if (existing) await supabase.from("plans").delete().eq("id", existing.id);
    else await supabase.from("plans").insert("external_id" in x ? copyPlan(x) : planRow(x));
    await refreshPlans();
    setBusy(null);
  }
  return { planFor, toggle, busy };
}

export function PlanButton({ item, compact }: { item: Fixture | Plan; compact?: boolean }) {
  const { planFor, toggle, busy } = usePlanToggle();
  const ext = extOf(item);
  const on = !!planFor(ext);
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        toggle(item);
      }}
      disabled={busy === ext}
      aria-pressed={on}
      aria-label={on ? "Nicht mehr hinfahren" : "Ich fahre hin"}
      className={`flex shrink-0 items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition active:scale-95 disabled:opacity-50 ${
        compact ? "h-10 w-10" : "h-9 px-3"
      } ${on ? "bg-accent text-black" : "border border-line bg-panel-2 text-text hover:border-accent"}`}
    >
      <Icon name={on ? "check" : "calendar"} className="h-4 w-4" />
      {!compact && (on ? "Dabei" : "Hinfahren")}
    </button>
  );
}

/** Freunde, die zu einem Spiel fahren */
export function useFriendsGoing() {
  const { friendPlans } = useStore();
  return (extId: string) => friendPlans.filter((p) => p.external_id === extId);
}

/** "Max & Lisa fahren hin" */
export function FriendsGoing({ plans, className = "" }: { plans: Plan[]; className?: string }) {
  if (!plans.length) return null;
  const names = plans.map((p) => p.profiles?.display_name || "Freund");
  const text = names.length <= 2 ? names.join(" & ") : `${names[0]}, ${names[1]} +${names.length - 2}`;
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-semibold text-accent ${className}`}>
      <Icon name="users" className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">
        {text} {names.length === 1 ? "fährt" : "fahren"} hin
      </span>
    </span>
  );
}

/** Ein geplantes Spiel als Karte (eigene Pläne und Pläne von Freunden) */
export function PlanCard({ plan, showOwner, children }: { plan: Plan; showOwner?: boolean; children?: React.ReactNode }) {
  const { catalog } = useStore();
  const going = useFriendsGoing()(plan.external_id).filter((p) => p.user_id !== plan.user_id);
  const stadium = plan.stadium_id ? catalog?.stadiumById.get(plan.stadium_id) : undefined;
  const time = fmtTime(plan.kickoff);
  return (
    <div className="card px-4 py-3">
      <div className="flex items-start gap-3">
        <div className="w-12 shrink-0 text-center">
          <div className="text-[10px] font-semibold text-muted uppercase">{fmtDate(plan.match_date, { weekday: "short" })}</div>
          <div className="text-lg leading-tight font-extrabold">{fmtDate(plan.match_date, { day: "2-digit", month: "2-digit" })}</div>
          {time && <div className="text-[10px] text-muted">{time}</div>}
        </div>
        <div className="min-w-0 flex-1">
          {showOwner && <div className="mb-0.5 text-xs font-semibold text-accent">{plan.profiles?.display_name || "Freund"} fährt hin</div>}
          <div className="truncate text-sm font-semibold">
            {plan.home_name} – {plan.away_name}
          </div>
          <div className="truncate text-xs text-muted">
            {plan.competition}
            {stadium && (
              <>
                {" · "}
                <Link to={`/?stadion=${stadium.id}`} className="hover:text-text">
                  {stadium.name}
                </Link>
              </>
            )}
          </div>
          {plan.note && <p className="mt-1.5 rounded-lg bg-panel-2 px-2.5 py-1.5 text-xs">„{plan.note}“</p>}
          {!showOwner && <FriendsGoing plans={going} className="mt-1.5" />}
        </div>
        {children}
      </div>
    </div>
  );
}
