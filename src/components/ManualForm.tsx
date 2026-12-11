import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { communityMatchesOn, communityVisitRow, joinMatch, umExt, useAttendance } from "../lib/community";
import { fmtDate, score } from "../lib/format";
import { stadiumIdFor, useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { Club, CommunityMatch, Stadium } from "../lib/types";
import { Icon } from "./Icon";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss")
    .trim();

/** Mannschafts-Zusatz am Vereinsnamen (Reserve, Jugend, Frauen, Alte Herren …) */
const TEAM_SUFFIX = /\s+(I{2,4}|[2-4]|[2-4]\.\s?Mannschaft|U\s?\d{2}|[A-G]-?(Jugend|Junioren|Juniorinnen)|Frauen|Damen|Juniorinnen|Ü\s?\d{2}|Alte Herren|AH|Reserve|Res\.?)\s*$/i;

/**
 * Spiel selbst eintragen (alles ohne Spielplan-Quelle). Das Spiel wird für alle sichtbar angelegt
 * (community_matches) – andere können "Ich war auch da" sagen. Gibt es das Spiel schon, wird man nur dazugebucht.
 */
export function ManualForm({ onCancel, initialGround }: { onCancel: () => void; initialGround?: string | null }) {
  const { catalog, visits, refreshVisits, refreshAmateur } = useStore();
  const navigate = useNavigate();
  const [f, setF] = useState({ date: "", home: "", away: "", hg: "", ag: "", competition: "", note: "", kickoff: "" });
  const [ground, setGround] = useState<string | null>(initialGround ?? null);
  const [newClubs, setNewClubs] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existing, setExisting] = useState<CommunityMatch[]>([]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));

  const clubByName = useMemo(() => {
    const m = new Map<string, Club>();
    // aktive Vereine haben Vorrang vor nicht mehr gelisteten
    for (const c of catalog?.clubs || []) if (!m.has(norm(c.name)) || c.active !== false) m.set(norm(c.name), c);
    return m;
  }, [catalog]);
  const activeClubs = useMemo(() => (catalog?.clubs || []).filter((c) => c.active !== false), [catalog]);
  // "TSV Musterdorf II", "… U19", "… Frauen" → Verein "TSV Musterdorf" (Wappen, Platz)
  const findClub = (n: string) => clubByName.get(norm(n)) ?? clubByName.get(norm(n.replace(TEAM_SUFFIX, "")));
  const homeClub = findClub(f.home);
  const awayClub = findClub(f.away);
  const stadium = ground ? catalog?.stadiumById.get(ground) : undefined;

  // Heimverein gewählt → Platz automatisch (inkl. früherer Stadien je nach Datum)
  const autoFor = useRef<string | null>(null);
  useEffect(() => {
    if (!homeClub || ground || autoFor.current === homeClub.id) return;
    autoFor.current = homeClub.id;
    const sid = stadiumIdFor(homeClub, f.date || new Date().toISOString());
    if (sid) setGround(sid);
  }, [homeClub, f.date, ground]);

  // schon eingetragene Spiele an diesem Tag (gleicher Platz oder Verein)
  useEffect(() => {
    if (!f.date || (!ground && !homeClub && !awayClub)) return setExisting([]);
    let alive = true;
    communityMatchesOn(f.date, { stadiumId: ground, clubIds: [homeClub?.id, awayClub?.id].filter((x): x is string => !!x) }).then(
      (l) => alive && setExisting(l),
    );
    return () => {
      alive = false;
    };
  }, [f.date, ground, homeClub, awayClub]);
  const att = useAttendance(existing.map((m) => umExt(m.id)));
  const mine = new Set(visits.map((v) => v.external_id));

  if (!catalog) return null;
  const unknown = [f.home, f.away].filter((n) => n.trim().length >= 2 && !findClub(n));

  async function join(m: CommunityMatch) {
    setBusy(true);
    setError(null);
    try {
      await joinMatch(m);
      await refreshVisits();
      navigate(m.stadium_id ? `/?stadion=${m.stadium_id}&spiel=${encodeURIComponent(umExt(m.id))}` : "/spiele");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      let created = false;
      const idFor = async (name: string, isHome: boolean) => {
        const c = findClub(name);
        if (c) return c.id;
        if (!newClubs) return null;
        const { data, error } = await supabase.rpc("add_club", { p_name: name.trim(), p_city: stadium?.city ?? null, p_stadium: isHome ? ground : null });
        if (error) throw new Error(error.message);
        created = true;
        return data as string;
      };
      const homeId = await idFor(f.home, true);
      const awayId = await idFor(f.away, false);
      const { data, error } = await supabase.rpc("create_match", {
        p_date: f.date,
        p_home: f.home.trim(),
        p_away: f.away.trim(),
        p_home_id: homeId,
        p_away_id: awayId,
        p_stadium: ground,
        p_hg: f.hg === "" ? null : Number(f.hg),
        p_ag: f.ag === "" ? null : Number(f.ag),
        p_competition: f.competition.trim() || null,
        p_kickoff: f.kickoff || null,
      });
      if (error) throw new Error(error.message);
      const res = data as { id: string; created: boolean };
      // Besuch mit den Daten des (ggf. schon vorhandenen) Spiels
      const { data: m } = await supabase.from("community_matches").select("*").eq("id", res.id).single();
      const row = communityVisitRow(m as CommunityMatch, f.note.trim() || null);
      const ins = await supabase.from("visits").insert(row);
      if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
      await refreshVisits();
      if (created) refreshAmateur();
      const sid = (m as CommunityMatch).stadium_id;
      navigate(sid ? `/?stadion=${sid}&spiel=${encodeURIComponent(umExt(res.id))}` : "/spiele");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="safe-top mx-auto max-w-xl space-y-4 px-4 pt-4 pb-10">
      <header className="flex items-center gap-3">
        <button type="button" onClick={onCancel} className="rounded-full bg-panel-2 p-2" aria-label="Zurück">
          <Icon name="back" className="h-5 w-5" />
        </button>
        <h1 className="text-2xl font-extrabold">Spiel eintragen</h1>
      </header>
      <EntryTabs manual onChange={(m) => !m && onCancel()} />
      <p className="text-sm text-muted">
        Für alles ohne Spielplan: Landesliga bis Kreisliga C, Jugend, Frauen, Testspiele, Länderspiele, Spiele vor 1990. Das Spiel wird für alle sichtbar – wer auch da war, tippt
        „Ich war auch da“.
      </p>
      <div className="grid grid-cols-[1fr_7rem] gap-2">
        <div>
          <label className="label">Datum</label>
          <input type="date" className="input" required value={f.date} max={new Date().toISOString().slice(0, 10)} onChange={set("date")} />
        </div>
        <div>
          <label className="label">Anstoß</label>
          <input type="time" className="input" value={f.kickoff} onChange={set("kickoff")} />
        </div>
      </div>

      <datalist id="clubs">
        {activeClubs.map((c) => (
          <option key={c.id} value={c.name}>
            {c.city || ""}
          </option>
        ))}
      </datalist>
      <div className="grid grid-cols-[1fr_4rem] gap-2">
        <div>
          <label className="label">Heim</label>
          <input className="input" list="clubs" required minLength={2} maxLength={80} value={f.home} onChange={set("home")} placeholder="Verein tippen …" />
        </div>
        <div>
          <label className="label">Tore</label>
          <input className="input" type="number" min={0} max={99} value={f.hg} onChange={set("hg")} />
        </div>
        <div>
          <label className="label">Gast</label>
          <input className="input" list="clubs" required minLength={2} maxLength={80} value={f.away} onChange={set("away")} />
        </div>
        <div>
          <label className="label">Tore</label>
          <input className="input" type="number" min={0} max={99} value={f.ag} onChange={set("ag")} />
        </div>
      </div>
      {unknown.length > 0 && (
        <label className="flex items-start gap-2 rounded-xl bg-panel-2 px-3 py-2 text-xs text-muted">
          <input type="checkbox" className="mt-0.5" checked={newClubs} onChange={(e) => setNewClubs(e.target.checked)} />
          <span>
            {unknown.map((n) => `„${n.trim()}“`).join(" und ")} {unknown.length === 1 ? "ist" : "sind"} noch nicht bekannt – als neue{unknown.length === 1 ? "n Verein" : " Vereine"} anlegen (Schreibweise
            bitte prüfen).
          </span>
        </label>
      )}

      <GroundPicker value={ground} onChange={setGround} />

      {existing.length > 0 && (
        <div className="rounded-2xl border border-accent/40 bg-accent/5 p-3">
          <h3 className="mb-2 text-sm font-bold">Schon eingetragen – warst du bei einem davon?</h3>
          <ul className="space-y-1.5">
            {existing.map((m) => {
              const ext = umExt(m.id);
              const n = att.get(ext) || 0;
              return (
                <li key={m.id} className="flex items-center gap-2 rounded-xl bg-panel-2 px-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {m.home_name} – {m.away_name} <b>{score(m.home_goals, m.away_goals)}</b>
                    </span>
                    <span className="block text-[11px] text-muted">
                      {fmtDate(m.match_date)} · {n} {n === 1 ? "war" : "waren"} da
                    </span>
                  </span>
                  {mine.has(ext) ? (
                    <span className="text-xs font-semibold text-accent">dabei</span>
                  ) : (
                    <button type="button" className="btn-primary px-3 py-1.5 text-xs" disabled={busy} onClick={() => join(m)}>
                      Ich war auch da
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div>
        <label className="label">Wettbewerb</label>
        <input className="input" maxLength={80} placeholder="z. B. Kreisliga A, Landespokal, Testspiel, A-Jugend" value={f.competition} onChange={set("competition")} />
      </div>
      <div>
        <label className="label">Notiz (nur für dich)</label>
        <textarea className="input min-h-20" maxLength={1000} value={f.note} onChange={set("note")} />
      </div>
      {error && <p className="text-sm text-danger">{error}</p>}
      <button className="btn-primary w-full py-3" disabled={busy}>
        {busy ? "Speichere …" : "Speichern"}
      </button>
    </form>
  );
}

/** Umschalter oben auf der Eintragen-Seite: Spielplan (bis Oberliga) oder selbst eintragen (alle Ligen) */
export function EntryTabs({ manual, onChange }: { manual: boolean; onChange: (manual: boolean) => void }) {
  const tab = (on: boolean, title: string, sub: string, value: boolean) => (
    <button
      type="button"
      onClick={() => onChange(value)}
      className={`flex flex-1 flex-col items-start rounded-xl px-3 py-2.5 text-left transition ${on ? "bg-accent text-accent-ink shadow-lg shadow-accent/20" : "text-muted hover:text-text"}`}
    >
      <span className="text-sm font-extrabold">{title}</span>
      <span className={`text-[11px] ${on ? "opacity-80" : ""}`}>{sub}</span>
    </button>
  );
  return (
    <div className="mb-4 flex gap-1 rounded-2xl border border-line bg-panel-2 p-1">
      {tab(!manual, "Aus Spielplan", "Bundesliga bis Oberliga", false)}
      {tab(manual, "Selbst eintragen", "Alle Ligen bis Kreisliga C", true)}
    </div>
  );
}

/** Platz suchen (alle Stadien und Sportplätze) oder neu anlegen */
export function GroundPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { catalog, refreshAmateur } = useStore();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [nf, setNf] = useState({ name: "", city: "" });
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const selected = value ? catalog?.stadiumById.get(value) : undefined;
  const results = useMemo(() => {
    const t = norm(q);
    if (!catalog || t.length < 2) return [] as Stadium[];
    return catalog.stadiums
      .filter((s) => s.active !== false)
      .filter((s) => norm(`${s.name} ${s.city || ""} ${(catalog.clubsByStadium.get(s.id) || []).map((c) => c.name).join(" ")}`).includes(t))
      .sort((a, b) => (catalog.stadiumTier.get(a.id) ?? 6) - (catalog.stadiumTier.get(b.id) ?? 6) || a.name.localeCompare(b.name, "de"))
      .slice(0, 30);
  }, [q, catalog]);

  if (!catalog) return null;

  function locate() {
    setMsg("Standort wird bestimmt …");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPos({ lat: p.coords.latitude, lng: p.coords.longitude });
        setMsg(null);
      },
      () => setMsg("Standort nicht verfügbar – bitte Freigabe prüfen."),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  async function create() {
    if (!pos) return;
    const { data, error } = await supabase.rpc("add_ground", { p_name: nf.name.trim(), p_city: nf.city.trim() || null, p_lat: pos.lat, p_lng: pos.lng });
    if (error) return setMsg(error.message);
    await refreshAmateur();
    onChange(data as string);
    setAdding(false);
  }

  if (selected)
    return (
      <div>
        <label className="label">Platz</label>
        <div className="flex items-center gap-3 rounded-xl border border-line bg-panel-2 px-3 py-2.5">
          <Icon name="pin" className="h-4 w-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{selected.name}</span>
            <span className="block truncate text-xs text-muted">{selected.city}</span>
          </span>
          <button type="button" className="text-xs text-muted underline" onClick={() => onChange(null)}>
            ändern
          </button>
        </div>
      </div>
    );

  return (
    <div>
      <label className="label">Platz</label>
      {!adding ? (
        <>
          <input className="input" placeholder="Sportplatz, Stadion, Ort oder Verein suchen …" value={q} onChange={(e) => setQ(e.target.value)} />
          {results.length > 0 && (
            <ul className="mt-1 max-h-60 overflow-y-auto rounded-xl border border-line bg-panel">
              {results.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => onChange(s.id)} className="flex w-full flex-col px-3 py-2 text-left hover:bg-panel-2">
                    <span className="truncate text-sm font-semibold">{s.name}</span>
                    <span className="truncate text-xs text-muted">
                      {[s.city, ...(catalog.clubsByStadium.get(s.id) || []).slice(0, 2).map((c) => c.name)].filter(Boolean).join(" · ")}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!catalog.amateur && <p className="mt-1 text-[11px] text-muted">Sportplätze werden noch geladen …</p>}
          <button type="button" className="mt-1.5 text-xs text-accent underline" onClick={() => setAdding(true)}>
            Platz nicht dabei? Neu anlegen
          </button>
        </>
      ) : (
        <div className="space-y-2 rounded-xl border border-line bg-panel-2 p-3">
          <input className="input" placeholder="Name, z. B. Sportplatz Am Waldrand" value={nf.name} onChange={(e) => setNf({ ...nf, name: e.target.value })} />
          <input className="input" placeholder="Ort" value={nf.city} onChange={(e) => setNf({ ...nf, city: e.target.value })} />
          <button type="button" className="btn-ghost w-full text-sm" onClick={locate}>
            <Icon name="pin" className="h-4 w-4" /> {pos ? `Standort: ${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)}` : "Ich bin am Platz – Standort verwenden"}
          </button>
          {msg && <p className="text-xs text-muted">{msg}</p>}
          <div className="flex gap-2">
            <button type="button" className="btn-ghost flex-1 text-sm" onClick={() => setAdding(false)}>
              Abbrechen
            </button>
            <button type="button" className="btn-primary flex-1 text-sm" disabled={!pos || nf.name.trim().length < 3} onClick={create}>
              Platz anlegen
            </button>
          </div>
          <p className="text-[11px] text-muted">Ohne Standort kein neuer Platz – du kannst das Spiel aber auch ohne Platz speichern.</p>
        </div>
      )}
    </div>
  );
}
