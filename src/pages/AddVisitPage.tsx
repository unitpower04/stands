import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ClubLogo } from "../components/ClubLogo";
import { Icon } from "../components/Icon";
import { fmtDate, score } from "../lib/format";
import { currentSeason, FIRST_SEASON, seasonLabel, seasonMatches, teamsOf, type OLMatch, type OLTeam } from "../lib/openligadb";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";

export default function AddVisitPage() {
  const { catalog, favorites, visits, refreshVisits } = useStore();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [manual, setManual] = useState(false);

  const leagues = (catalog?.leagues || []).filter((l) => l.openligadb);
  const [leagueId, setLeagueId] = useState<string | null>(null);
  const league = leagues.find((l) => l.id === leagueId) || leagues[0];
  const [season, setSeason] = useState(() => Number(params.get("saison")) || currentSeason());
  const teamId = params.get("team") ? Number(params.get("team")) : null;

  const [matches, setMatches] = useState<OLMatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState<OLMatch | null>(null);

  useEffect(() => {
    if (!league?.openligadb) return;
    let alive = true;
    setMatches(null);
    setError(null);
    seasonMatches(league.openligadb, season)
      .then((m) => alive && setMatches(m))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [league?.openligadb, season]);

  const teams = useMemo(() => (matches ? teamsOf(matches) : []), [matches]);
  const favOld = useMemo(
    () => new Set(favorites.map((id) => catalog?.clubById.get(id)?.openligadb_id).filter((x): x is number => x != null)),
    [favorites, catalog],
  );
  const loggedIds = useMemo(() => new Set(visits.map((v) => v.external_id).filter(Boolean)), [visits]);

  if (!catalog) return null;
  const seasons = Array.from({ length: currentSeason() - FIRST_SEASON + 1 }, (_, i) => currentSeason() - i);
  const team = teams.find((t) => t.id === teamId) || null;
  const favTeams = teams.filter((t) => favOld.has(t.id));
  const otherTeams = teams.filter((t) => !favOld.has(t.id) && t.name.toLowerCase().includes(filter.trim().toLowerCase()));

  const setTeam = (id: number | null) => {
    const p = new URLSearchParams(params);
    if (id) p.set("team", String(id));
    else p.delete("team");
    setParams(p);
  };

  const now = Date.now();
  const teamMatches = team && matches
    ? matches
        .filter((m) => m.home.id === team.id || m.away.id === team.id)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];

  if (manual) return <ManualForm onCancel={() => setManual(false)} />;

  return (
    <div className="safe-top mx-auto max-w-xl px-4 pt-4 pb-10">
      <header className="mb-4 flex items-center gap-3">
        {team ? (
          <button onClick={() => setTeam(null)} className="rounded-full bg-panel-2 p-2" aria-label="Zurück">
            <Icon name="back" className="h-5 w-5" />
          </button>
        ) : null}
        <div className="flex-1">
          <h1 className="text-2xl font-extrabold">Spiel eintragen</h1>
          <p className="text-sm text-muted">{team ? `Spiele von ${team.name} · ${seasonLabel(season)}` : "Wähle Saison und Verein"}</p>
        </div>
      </header>

      <div className="mb-4 flex gap-2">
        {leagues.length > 1 && (
          <select className="input w-auto" value={league?.id} onChange={(e) => setLeagueId(e.target.value)}>
            {leagues.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}
        <select className="input" value={season} onChange={(e) => setSeason(Number(e.target.value))} aria-label="Saison">
          {seasons.map((s) => (
            <option key={s} value={s}>
              Saison {seasonLabel(s)}
            </option>
          ))}
        </select>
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
                  <TeamButton key={t.id} t={t} onClick={() => setTeam(t.id)} highlight />
                ))}
              </div>
            </section>
          )}
          <section>
            <h2 className="label">Alle Vereine der Saison</h2>
            <input className="input mb-2" placeholder="Verein suchen …" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              {otherTeams.map((t) => (
                <TeamButton key={t.id} t={t} onClick={() => setTeam(t.id)} />
              ))}
            </div>
            {favTeams.length === 0 && (
              <p className="mt-3 text-xs text-muted">
                Tipp: Unter <Link to="/profil" className="text-accent underline">Profil</Link> Lieblingsvereine wählen – die stehen dann hier ganz oben.
              </p>
            )}
          </section>
        </>
      )}

      {team && matches && (
        <>
          <MatchList matches={teamMatches.filter((m) => !isFuture(m, now))} team={team} logged={loggedIds} onPick={setPicked} />
          {teamMatches.some((m) => isFuture(m, now)) && (
            <details className="mt-5">
              <summary className="label cursor-pointer">Kommende Spiele ({teamMatches.filter((m) => isFuture(m, now)).length})</summary>
              <MatchList matches={[...teamMatches.filter((m) => isFuture(m, now))].reverse()} team={team} logged={loggedIds} onPick={setPicked} future />
            </details>
          )}
          {teamMatches.length === 0 && <p className="text-sm text-muted">Keine Spiele in dieser Saison.</p>}
        </>
      )}

      <button onClick={() => setManual(true)} className="btn-ghost mt-6 w-full">
        Spiel nicht dabei? Manuell eintragen
      </button>

      {picked && (
        <ConfirmSheet
          match={picked}
          onClose={() => setPicked(null)}
          onSaved={async (stadiumId) => {
            await refreshVisits();
            navigate(stadiumId ? `/?stadion=${stadiumId}` : "/spiele");
          }}
        />
      )}
    </div>
  );
}

const isFuture = (m: OLMatch, now: number) => new Date(m.utc || m.date).getTime() > now;

function MatchList({ matches, team, logged, onPick, future }: { matches: OLMatch[]; team: OLTeam; logged: Set<string | null>; onPick: (m: OLMatch) => void; future?: boolean }) {
  return (
    <ul className="space-y-2">
      {matches.map((m) => {
        const isHome = m.home.id === team.id;
        const opp = isHome ? m.away : m.home;
        const done = logged.has(`openligadb:${m.id}`);
        return (
          <li key={m.id}>
            <button
              disabled={future || done}
              onClick={() => onPick(m)}
              className="card flex w-full items-center gap-3 px-3.5 py-3 text-left transition enabled:hover:border-muted disabled:opacity-50"
            >
              <div className="w-14 shrink-0 text-center">
                <div className="text-xs font-semibold">{fmtDate(m.date, { day: "2-digit", month: "2-digit" })}</div>
                <div className="text-[10px] text-muted">{m.round.replace(". Spieltag", ". ST")}</div>
              </div>
              <ClubLogo name={opp.name} url={opp.icon} size={26} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold">
                  {isHome ? "vs." : "@"} {opp.name}
                </div>
                <div className="text-xs text-muted">
                  {isHome ? "Heimspiel" : "Auswärts"}
                  {done ? " · schon eingetragen" : ""}
                </div>
              </div>
              <span className="text-base font-extrabold tabular-nums">{future ? "–:–" : score(m.homeGoals, m.awayGoals)}</span>
            </button>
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

function ConfirmSheet({ match, onClose, onSaved }: { match: OLMatch; onClose: () => void; onSaved: (stadiumId: string | null) => void }) {
  const { catalog } = useStore();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const homeClub = catalog?.clubByOld.get(match.home.id);
  const awayClub = catalog?.clubByOld.get(match.away.id);
  const stadium = homeClub?.stadium_id ? catalog?.stadiumById.get(homeClub.stadium_id) : undefined;

  async function save() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.from("visits").insert({
      stadium_id: stadium?.id ?? null,
      match_date: match.date.slice(0, 10),
      kickoff: match.utc,
      home_name: match.home.name,
      away_name: match.away.name,
      home_club_id: homeClub?.id ?? null,
      away_club_id: awayClub?.id ?? null,
      home_goals: match.homeGoals,
      away_goals: match.awayGoals,
      competition: match.league,
      season: match.season,
      round: match.round,
      source: "openligadb",
      external_id: `openligadb:${match.id}`,
      note: note.trim() || null,
    });
    setBusy(false);
    if (error) setError(error.code === "23505" ? "Dieses Spiel hast du schon eingetragen." : error.message);
    else onSaved(stadium?.id ?? null);
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 md:items-center" onClick={onClose}>
      <div className="animate-sheet safe-bottom w-full max-w-md rounded-t-3xl border border-line bg-panel p-5 md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <p className="text-xs text-muted">
          {fmtDate(match.date, { weekday: "short", day: "2-digit", month: "long", year: "numeric" })} · {match.round}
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
        <label className="label" htmlFor="note">
          Notiz (optional)
        </label>
        <textarea id="note" className="input mb-4 min-h-20" maxLength={1000} placeholder="Mit wem warst du da? Stimmung, Block, Bratwurst …" value={note} onChange={(e) => setNote(e.target.value)} />
        {error && <p className="mb-3 text-sm text-danger">{error}</p>}
        <div className="flex gap-2">
          <button className="btn-ghost flex-1" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn-primary flex-1" onClick={save} disabled={busy}>
            {busy ? "Speichere …" : "Ich war dabei!"}
          </button>
        </div>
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
      <p className="text-sm text-muted">Für Pokal, Testspiele, Länderspiele, Amateure oder Spiele vor 2002.</p>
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
          <input className="input" list="clubs" required value={f.home} onChange={set("home")} />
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
