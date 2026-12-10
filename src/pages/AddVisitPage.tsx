import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ClubLogo } from "../components/ClubLogo";
import { Icon } from "../components/Icon";
import { fmtDate, fmtTime, score } from "../lib/format";
import { compLabel, compShort, enrich, leagueGroup, LEVEL_NAMES, loadSeason, type LeagueGroup, type Match } from "../lib/fixtures";
import { currentSeason, FIRST_SEASON, matchExtId, seasonLabel, teamsOf, type OLMatch, type OLTeam } from "../lib/openligadb";
import { FriendsGoing, PlanButton, useFriendsGoing } from "../components/PlanButton";
import { clubNum, stadiumIdFor, useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { Club, Stadium } from "../lib/types";

const isFuture = (m: OLMatch, now: number) => new Date(m.utc || m.date).getTime() > now;
const extId = matchExtId;

type Toast = { text: string; stadiumId: string | null; undo?: () => void };

export default function AddVisitPage() {
  const { catalog, favorites, visits, refreshVisits, plans, refreshPlans } = useStore();
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [manual, setManual] = useState(false);

  const season = Number(params.get("saison")) || currentSeason();
  const teamId = params.get("team") ? Number(params.get("team")) : null;
  // Auswahl: Ebene (Regionalliga, Oberliga …) und darin eine einzelne Staffel
  const [lvl, setLvl] = useState<number | "all">("all");
  const [sub, setSub] = useState<string | null>(null);

  const [matches, setMatches] = useState<Match[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [detail, setDetail] = useState<Match | null>(null);
  const [busy, setBusy] = useState<Set<number>>(new Set());
  // Optimistisch: Haken erscheint sofort, Speichern läuft im Hintergrund
  const [optimistic, setOptimistic] = useState<Map<string, boolean>>(new Map());
  const [toast, setToast] = useState<Toast | null>(null);
  const toastTimer = useRef<number | null>(null);

  useEffect(() => {
    if (!catalog) return;
    let alive = true;
    setMatches(null);
    setError(null);
    loadSeason(season, catalog)
      .then((m) => alive && setMatches(m))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [season, catalog]);

  // Teams der Ligen mit ihrer Staffel (Pokal-Amateure nicht in der Vereinsauswahl)
  const leagueTeams = useMemo(() => {
    if (!matches) return [] as (OLTeam & { group: LeagueGroup })[];
    const out = new Map<number, OLTeam & { group: LeagueGroup }>();
    for (const m of matches) {
      if (m.comp === "dfb") continue;
      const g = leagueGroup(m);
      for (const t of [m.home, m.away]) if (!out.has(t.id)) out.set(t.id, { ...t, group: g });
    }
    return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, "de"));
  }, [matches]);
  const groups = useMemo(() => {
    const m = new Map<string, LeagueGroup>();
    for (const t of leagueTeams) m.set(t.group.key, t.group);
    return [...m.values()].sort((a, b) => a.level - b.level || a.order - b.order || a.label.localeCompare(b.label, "de"));
  }, [leagueTeams]);
  const levels = [...new Set(groups.map((g) => g.level))];
  const favOld = useMemo(
    () => new Set(favorites.map((id) => catalog?.clubById.get(id)).filter((c): c is Club => !!c).map(clubNum)),
    [favorites, catalog],
  );
  const logged = useMemo(() => new Map(visits.filter((v) => v.external_id).map((v) => [v.external_id!, v.id])), [visits]);
  const isDone = useCallback((m: OLMatch) => optimistic.get(extId(m)) ?? logged.has(extId(m)), [optimistic, logged]);

  const showToast = useCallback((t: Toast) => {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4500);
  }, []);

  if (!catalog) return null;
  const seasons = Array.from({ length: currentSeason() - FIRST_SEASON + 1 }, (_, i) => currentSeason() - i);
  const allTeams = matches ? teamsOf(matches) : [];
  const team = allTeams.find((t) => t.id === teamId) || (teamId ? { id: teamId, name: catalog.clubByOld.get(teamId)?.name || "Verein", short: catalog.clubByOld.get(teamId)?.short_name || "", icon: catalog.clubByOld.get(teamId)?.logo_url || null } : null);
  const favTeams = leagueTeams.filter((t) => favOld.has(t.id));
  const q = filter.trim().toLowerCase();
  const otherTeams = leagueTeams.filter(
    (t) => !favOld.has(t.id) && (lvl === "all" || t.group.level === lvl) && (!sub || t.group.key === sub) && t.name.toLowerCase().includes(q),
  );
  const subGroups = lvl === "all" ? [] : groups.filter((g) => g.level === lvl);
  const shownGroups = groups.filter((g) => otherTeams.some((t) => t.group.key === g.key));

  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v) p.set(k, v);
    else p.delete(k);
    setParams(p, { replace: k === "saison" });
  };
  const setSeason = (s: number) => setParam("saison", s === currentSeason() ? null : String(s));

  const now = Date.now();
  const teamMatches = team && matches ? matches.filter((m) => m.home.id === team.id || m.away.id === team.id).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const played = teamMatches.filter((m) => !isFuture(m, now));
  const upcoming = teamMatches.filter((m) => isFuture(m, now)).reverse();
  const loggedCount = played.filter(isDone).length;
  // vorgemerkte Spiele: Plan vorhanden; nach dem Spiel noch zu bestätigen
  const planByExt = new Map(plans.map((p) => [p.external_id, p]));
  const plannedCount = upcoming.filter((m) => planByExt.has(extId(m))).length;
  const today = new Date().toISOString().slice(0, 10);
  const toConfirm = plans.filter((p) => p.match_date < today && !logged.has(p.external_id));

  async function discardPlan(m: Match) {
    const p = planByExt.get(extId(m));
    if (!p) return;
    await supabase.from("plans").delete().eq("id", p.id);
    await refreshPlans();
    showToast({ text: `Vormerkung entfernt: ${m.home.short} – ${m.away.short}`, stadiumId: null });
  }

  // Ein Tipp auf "+" speichert sofort – man bleibt in der Liste
  async function toggle(m: Match, note?: string) {
    if (busy.has(m.id)) return;
    setBusy((b) => new Set(b).add(m.id));
    const existing = logged.get(extId(m));
    const { stadium, row } = visitRow(m, catalog!, note);
    setOptimistic((o) => new Map(o).set(extId(m), !existing));
    let err: string | null = null;
    if (existing) {
      const { error } = await supabase.from("visits").delete().eq("id", existing);
      err = error?.message ?? null;
      if (!err) showToast({ text: `Entfernt: ${m.home.short} – ${m.away.short}`, stadiumId: null });
    } else {
      const { data, error } = await supabase.from("visits").insert(row).select("id").single();
      err = error && error.code !== "23505" ? error.message : null;
      if (!err) {
        const plan = plans.find((p) => p.external_id === extId(m));
        if (plan) {
          await supabase.from("plans").delete().eq("id", plan.id);
          refreshPlans();
        }
        const id = data?.id as string | undefined;
        showToast({
          text: stadium ? `Gespeichert · ${stadium.name}` : "Gespeichert",
          stadiumId: stadium?.id ?? null,
          undo: id
            ? async () => {
                await supabase.from("visits").delete().eq("id", id);
                setToast(null);
                refreshVisits();
              }
            : undefined,
        });
      }
    }
    if (err) showToast({ text: `Fehler: ${err}`, stadiumId: null });
    await refreshVisits();
    setOptimistic((o) => {
      const n = new Map(o);
      n.delete(extId(m));
      return n;
    });
    setBusy((b) => {
      const n = new Set(b);
      n.delete(m.id);
      return n;
    });
  }

  if (manual) return <ManualForm onCancel={() => setManual(false)} />;

  return (
    <div className="safe-top mx-auto max-w-xl px-4 pt-4 pb-28">
      <header className="mb-4 flex items-center gap-3">
        {team && (
          <button onClick={() => setParam("team", null)} className="rounded-full bg-panel-2 p-2" aria-label="Zurück">
            <Icon name="back" className="h-5 w-5" />
          </button>
        )}
        {team && <ClubLogo name={team.name} url={team.icon} size={34} />}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-extrabold">{team ? team.name : "Spiel eintragen"}</h1>
          <p className="text-sm text-muted">
            {team ? `${loggedCount} von ${played.length} Spielen dabei${plannedCount ? ` · ${plannedCount} vorgemerkt` : ""}` : "Verein wählen, dann auf + (war da) oder Vormerken (fahre hin) tippen"}
          </p>
        </div>
      </header>

      {!team && toConfirm.length > 0 && (
        <Link to="/spiele?tab=geplant" className="card mb-4 flex items-center gap-3 border-accent/50 px-4 py-3">
          <Icon name="calendar" className="h-5 w-5 text-accent" />
          <span className="flex-1 text-sm">
            <b>{toConfirm.length === 1 ? "1 vorgemerktes Spiel" : `${toConfirm.length} vorgemerkte Spiele`}</b> vorbei – warst du da?
          </span>
          <Icon name="chevron" className="h-4 w-4 text-muted" />
        </Link>
      )}

      {/* Saison schnell wechseln – der Verein bleibt ausgewählt */}
      <div className="mb-4 flex items-center gap-2">
        <button className="btn-ghost px-3" disabled={season <= FIRST_SEASON} onClick={() => setSeason(season - 1)} aria-label="Vorherige Saison">
          <Icon name="back" className="h-4 w-4" />
        </button>
        <select className="input text-center font-semibold" value={season} onChange={(e) => setSeason(Number(e.target.value))} aria-label="Saison">
          {seasons.map((s) => (
            <option key={s} value={s}>
              Saison {seasonLabel(s)}
            </option>
          ))}
        </select>
        <button className="btn-ghost px-3" disabled={season >= currentSeason()} onClick={() => setSeason(season + 1)} aria-label="Nächste Saison">
          <Icon name="chevron" className="h-4 w-4" />
        </button>
      </div>

      {error && <p className="mb-3 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">Spiele konnten nicht geladen werden ({error}).</p>}
      {!matches && !error && <div className="h-40 animate-pulse rounded-2xl bg-panel" />}

      {matches && !team && (
        <>
          {favTeams.length > 0 && (
            <section className="mb-5">
              <h2 className="label flex items-center gap-1.5">
                <Icon name="star" className="h-3.5 w-3.5 text-accent" filled /> Deine Vereine
              </h2>
              <div className="grid grid-cols-2 gap-2">
                {favTeams.map((t) => (
                  <TeamButton key={t.id} t={t} onClick={() => setParam("team", String(t.id))} highlight />
                ))}
              </div>
            </section>
          )}
          <section>
            <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
              {(["all", ...levels] as const).map((l) => (
                <button
                  key={l}
                  onClick={() => {
                    setLvl(l);
                    setSub(null);
                  }}
                  className={`chip shrink-0 ${lvl === l ? "bg-accent text-black" : ""}`}
                >
                  {l === "all" ? "Alle Ligen" : LEVEL_NAMES[l] ?? `Ebene ${l}`}
                </button>
              ))}
            </div>
            {subGroups.length > 1 && (
              <div className="no-scrollbar mb-2 flex gap-1.5 overflow-x-auto">
                <button onClick={() => setSub(null)} className={`chip shrink-0 text-xs ${!sub ? "border-accent text-accent" : ""}`}>
                  Alle
                </button>
                {subGroups.map((g) => (
                  <button key={g.key} onClick={() => setSub(g.key)} className={`chip shrink-0 text-xs ${sub === g.key ? "border-accent text-accent" : ""}`}>
                    {g.short}
                  </button>
                ))}
              </div>
            )}
            <input className="input mb-2" placeholder="Verein suchen …" value={filter} onChange={(e) => setFilter(e.target.value)} />
            {shownGroups.map((g) => (
              <div key={g.key} className="mb-4">
                <h3 className="mb-1.5 text-xs font-semibold text-muted">{g.label}</h3>
                <div className="grid grid-cols-2 gap-2">
                  {otherTeams
                    .filter((t) => t.group.key === g.key)
                    .map((t) => (
                      <TeamButton key={t.id} t={t} onClick={() => setParam("team", String(t.id))} />
                    ))}
                </div>
              </div>
            ))}
            {otherTeams.length === 0 && <p className="text-sm text-muted">Kein Verein gefunden.</p>}
            <p className="mt-3 text-xs text-muted">
              Spielpläne gibt es für Bundesliga (ab 1990), 2. Bundesliga (ab 1993), 3. Liga (ab 2008), DFB-Pokal (ab 2015) sowie alle Regionalligen und Oberligen (aktuelle Saison). Anderes Spiel:{" "}
              <button className="text-accent underline" onClick={() => setManual(true)}>
                manuell eintragen
              </button>
              .
            </p>
            {favTeams.length === 0 && (
              <p className="mt-3 text-xs text-muted">
                Tipp: Unter <Link to="/einstellungen/vereine" className="text-accent underline">Einstellungen</Link> Lieblingsvereine wählen – die stehen dann hier ganz oben.
              </p>
            )}
          </section>
        </>
      )}

      {team && matches && (
        <>
          {teamMatches.length === 0 && <p className="text-sm text-muted">Keine Spiele in dieser Saison (Liga nicht bei OpenLigaDB?).</p>}
          {upcoming.length > 0 && (
            <section className="mb-5">
              <h2 className="label">Kommende Spiele – vormerken, wenn du hinfährst</h2>
              <MatchList matches={showAllUpcoming ? upcoming : upcoming.slice(0, 3)} team={team} done={isDone} busy={busy} onToggle={toggle} onDetail={setDetail} future />
              {upcoming.length > 3 && (
                <button className="mt-1.5 w-full py-1.5 text-xs font-semibold text-muted hover:text-text" onClick={() => setShowAllUpcoming((v) => !v)}>
                  {showAllUpcoming ? "Weniger anzeigen" : `Alle ${upcoming.length} kommenden Spiele anzeigen`}
                </button>
              )}
            </section>
          )}
          {played.length > 0 && upcoming.length > 0 && <h2 className="label">Gespielt</h2>}
          <MatchList matches={played} team={team} done={isDone} busy={busy} onToggle={toggle} onDetail={setDetail} planned={(m) => planByExt.has(extId(m))} onDiscard={discardPlan} />
        </>
      )}

      <button onClick={() => setManual(true)} className="btn-ghost mt-6 w-full">
        Spiel nicht dabei? Manuell eintragen
      </button>

      {detail && (
        <ConfirmSheet
          match={detail}
          logged={logged.has(extId(detail))}
          onClose={() => setDetail(null)}
          onSave={async (note) => {
            setDetail(null);
            await toggle(detail, note);
          }}
        />
      )}

      {toast && (
        <div className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4 md:bottom-6">
          <div role="status" className="animate-sheet flex w-full max-w-md items-center gap-3 rounded-2xl border border-line bg-panel-2 px-4 py-3 text-sm shadow-xl">
            <Icon name="check" className="h-4 w-4 shrink-0 text-accent" />
            <span className="min-w-0 flex-1 truncate">{toast.text}</span>
            {toast.undo && (
              <button className="font-semibold text-muted hover:text-white" onClick={toast.undo}>
                Rückgängig
              </button>
            )}
            {toast.stadiumId && (
              <button className="font-semibold text-accent" onClick={() => navigate(`/?stadion=${toast.stadiumId}`)}>
                Zur Karte
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function visitRow(m: Match, catalog: { clubByOld: Map<number, Club>; stadiumById: Map<string, Stadium> }, note?: string) {
  const homeClub = catalog.clubByOld.get(m.home.id);
  const awayClub = catalog.clubByOld.get(m.away.id);
  const sid = stadiumIdFor(homeClub, m.date);
  const stadium = sid ? catalog.stadiumById.get(sid) : undefined;
  return {
    stadium,
    row: {
      stadium_id: stadium?.id ?? null,
      match_date: m.date.slice(0, 10),
      kickoff: m.utc,
      home_name: m.home.name,
      away_name: m.away.name,
      home_club_id: homeClub?.id ?? null,
      away_club_id: awayClub?.id ?? null,
      home_goals: m.homeGoals,
      away_goals: m.awayGoals,
      competition: compLabel(m),
      season: m.season,
      round: m.round || null,
      source: m.ext?.startsWith("fd:") ? "fussballde" : m.ext ? "history" : "openligadb",
      external_id: extId(m),
      note: note?.trim() || null,
    },
  };
}

function MatchList({
  matches,
  team,
  done: isDone,
  busy,
  onToggle,
  onDetail,
  future,
  planned,
  onDiscard,
}: {
  matches: Match[];
  team: OLTeam;
  done: (m: OLMatch) => boolean;
  busy: Set<number>;
  onToggle: (m: Match) => void;
  onDetail: (m: Match) => void;
  future?: boolean;
  planned?: (m: Match) => boolean;
  onDiscard?: (m: Match) => void;
}) {
  const { catalog } = useStore();
  const going = useFriendsGoing();
  return (
    <ul className="space-y-1.5">
      {matches.map((m) => {
        const isHome = m.home.id === team.id;
        const opp = isHome ? m.away : m.home;
        const done = isDone(m);
        const pending = !future && !done && !!planned?.(m); // vorgemerkt, Spiel vorbei, noch nicht bestätigt
        return (
          <li key={m.id} className={`card flex items-center gap-3 py-2 pr-2 pl-3 ${done ? "border-accent/50" : ""} ${pending ? "border-dashed border-accent" : ""}`}>
            <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => onDetail(m)} disabled={future}>
              <div className="w-12 shrink-0 text-center">
                <div className="text-xs font-semibold">{fmtDate(m.date, { day: "2-digit", month: "2-digit" })}</div>
                <div className="truncate text-[10px] text-muted">{future ? (fmtTime(m.date) ?? "offen") : m.comp === "dfb" ? "Pokal" : m.round.replace(". Spieltag", ". ST")}</div>
              </div>
              <ClubLogo name={opp.name} url={opp.icon} size={26} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">
                  {isHome ? "vs." : "@"} {opp.name}
                </div>
                <div className="text-xs text-muted">
                  {isHome ? "Heim" : "Auswärts"} · {compShort(m)}
                </div>
                {pending ? <div className="text-xs font-semibold text-accent">Vorgemerkt – warst du da?</div> : <FriendsGoing plans={going(extId(m))} />}
              </div>
              {!future && <span className="text-base font-extrabold tabular-nums">{score(m.homeGoals, m.awayGoals)}</span>}
            </button>
            {future && catalog && <PlanButton item={enrich(m, catalog)} />}
            {pending && onDiscard && (
              <button onClick={() => onDiscard(m)} aria-label="War nicht da" className="p-1 text-muted hover:text-danger">
                <Icon name="close" className="h-4 w-4" />
              </button>
            )}
            {!future && (
              <button
                onClick={() => onToggle(m)}
                disabled={busy.has(m.id)}
                aria-label={done ? "Eintrag entfernen" : pending ? "Ich war da – bestätigen" : "Ich war dabei"}
                aria-pressed={done}
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition active:scale-90 disabled:opacity-50 ${
                  done ? "bg-accent text-black" : pending ? "border-2 border-accent bg-accent/15 text-accent" : "border border-line bg-panel-2 text-white hover:border-accent"
                }`}
              >
                <Icon name={done || pending ? "check" : "plus"} className="h-5 w-5" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function TeamButton({ t, onClick, highlight }: { t: OLTeam; onClick: () => void; highlight?: boolean }) {
  return (
    <button onClick={onClick} className={`card flex items-center gap-2.5 px-3 py-2.5 text-left text-sm font-semibold hover:border-muted ${highlight ? "border-accent/50" : ""}`}>
      <ClubLogo name={t.name} url={t.icon} size={26} />
      <span className="min-w-0 truncate">{t.short || t.name}</span>
    </button>
  );
}

function ConfirmSheet({ match, logged, onClose, onSave }: { match: Match; logged: boolean; onClose: () => void; onSave: (note: string) => void }) {
  const { catalog } = useStore();
  const [note, setNote] = useState("");
  const homeClub = catalog?.clubByOld.get(match.home.id);
  const sid = stadiumIdFor(homeClub, match.date);
  const stadium = sid ? catalog?.stadiumById.get(sid) : undefined;

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 md:items-center" onClick={onClose}>
      <div className="animate-sheet safe-bottom w-full max-w-md rounded-t-3xl border border-line bg-panel p-5 md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <p className="text-xs text-muted">
          {fmtDate(match.date, { weekday: "short", day: "2-digit", month: "long", year: "numeric" })} · {compLabel(match)}{match.round ? ` · ${match.round}` : ""}
        </p>
        <div className="my-4 flex items-center justify-between gap-2">
          <div className="flex flex-1 flex-col items-center gap-1 text-center">
            <ClubLogo name={match.home.name} url={match.home.icon} size={44} />
            <span className="text-sm font-semibold">{match.home.short}</span>
          </div>
          <span className="text-3xl font-extrabold tabular-nums">{score(match.homeGoals, match.awayGoals)}</span>
          <div className="flex flex-1 flex-col items-center gap-1 text-center">
            <ClubLogo name={match.away.name} url={match.away.icon} size={44} />
            <span className="text-sm font-semibold">{match.away.short}</span>
          </div>
        </div>
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-panel-2 px-3 py-2.5 text-sm">
          <Icon name="pin" className="h-4 w-4 text-accent" />
          {stadium ? (
            <span>
              <b>{stadium.name}</b>, {stadium.city}
            </span>
          ) : (
            <span className="text-muted">Stadion von {match.home.name} ist noch nicht auf der Karte – das Spiel wird trotzdem gespeichert.</span>
          )}
        </div>
        {logged ? (
          <div className="flex gap-2">
            <button className="btn-ghost flex-1" onClick={onClose}>
              Schließen
            </button>
            <button className="btn-danger flex-1" onClick={() => onSave("")}>
              Eintrag entfernen
            </button>
          </div>
        ) : (
          <>
            <label className="label" htmlFor="note">
              Notiz (optional)
            </label>
            <textarea id="note" className="input mb-4 min-h-20" maxLength={1000} placeholder="Mit wem warst du da? Stimmung, Block, Bratwurst …" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="flex gap-2">
              <button className="btn-ghost flex-1" onClick={onClose}>
                Abbrechen
              </button>
              <button className="btn-primary flex-1" onClick={() => onSave(note)}>
                Ich war dabei!
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ManualForm({ onCancel }: { onCancel: () => void }) {
  const { catalog, refreshVisits } = useStore();
  const navigate = useNavigate();
  const [f, setF] = useState({ date: "", stadium: "", home: "", away: "", hg: "", ag: "", competition: "", note: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  // Heimverein gewählt → Stadion automatisch (inkl. früherer Stadien je nach Datum)
  const setHome = (e: { target: { value: string } }) =>
    setF((x) => {
      const club = catalog?.clubs.find((c) => c.name.toLowerCase() === e.target.value.trim().toLowerCase());
      const sid = club ? stadiumIdFor(club, x.date || new Date().toISOString()) : null;
      return { ...x, home: e.target.value, stadium: sid || x.stadium };
    });
  if (!catalog) return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const byName = (n: string) => catalog!.clubs.find((c) => c.name.toLowerCase() === n.trim().toLowerCase());
    const { error } = await supabase.from("visits").insert({
      stadium_id: f.stadium || null,
      match_date: f.date,
      home_name: f.home.trim(),
      away_name: f.away.trim(),
      home_club_id: byName(f.home)?.id ?? null,
      away_club_id: byName(f.away)?.id ?? null,
      home_goals: f.hg === "" ? null : Number(f.hg),
      away_goals: f.ag === "" ? null : Number(f.ag),
      competition: f.competition.trim() || null,
      source: "manual",
      note: f.note.trim() || null,
    });
    setBusy(false);
    if (error) return setError(error.message);
    await refreshVisits();
    navigate(f.stadium ? `/?stadion=${f.stadium}` : "/spiele");
  }

  return (
    <form onSubmit={submit} className="safe-top mx-auto max-w-xl space-y-4 px-4 pt-4 pb-10">
      <header className="flex items-center gap-3">
        <button type="button" onClick={onCancel} className="rounded-full bg-panel-2 p-2" aria-label="Zurück">
          <Icon name="back" className="h-5 w-5" />
        </button>
        <h1 className="text-2xl font-extrabold">Manuell eintragen</h1>
      </header>
      <p className="text-sm text-muted">Für Regionalliga West, Südwest und Bayern, Testspiele, Länderspiele, Amateure oder Spiele vor 1990. Tipp: Heimverein wählen – das Stadion wird automatisch gesetzt.</p>
      <div>
        <label className="label">Datum</label>
        <input type="date" className="input" required value={f.date} max={new Date().toISOString().slice(0, 10)} onChange={set("date")} />
      </div>
      <div>
        <label className="label">Stadion</label>
        <select className="input" value={f.stadium} onChange={set("stadium")}>
          <option value="">– nicht auf der Karte –</option>
          {catalog.stadiums.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.city})
            </option>
          ))}
        </select>
      </div>
      <datalist id="clubs">
        {catalog.clubs.map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>
      <div className="grid grid-cols-[1fr_4rem] gap-2">
        <div>
          <label className="label">Heim</label>
          <input className="input" list="clubs" required value={f.home} onChange={setHome} placeholder="Verein tippen …" />
        </div>
        <div>
          <label className="label">Tore</label>
          <input className="input" type="number" min={0} max={99} value={f.hg} onChange={set("hg")} />
        </div>
        <div>
          <label className="label">Gast</label>
          <input className="input" list="clubs" required value={f.away} onChange={set("away")} />
        </div>
        <div>
          <label className="label">Tore</label>
          <input className="input" type="number" min={0} max={99} value={f.ag} onChange={set("ag")} />
        </div>
      </div>
      <div>
        <label className="label">Wettbewerb</label>
        <input className="input" placeholder="z. B. DFB-Pokal, Testspiel, Länderspiel" value={f.competition} onChange={set("competition")} />
      </div>
      <div>
        <label className="label">Notiz</label>
        <textarea className="input min-h-20" maxLength={1000} value={f.note} onChange={set("note")} />
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <button className="btn-primary w-full py-3" disabled={busy}>
        {busy ? "Speichere …" : "Speichern"}
      </button>
    </form>
  );
}
