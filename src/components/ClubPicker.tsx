import { useMemo, useState } from "react";
import type { Club, League } from "../lib/types";
import { ClubLogo } from "./ClubLogo";
import { Icon } from "./Icon";

export const COUNTRY_NAMES: Record<string, string> = { DE: "Deutschland", AT: "Österreich", CH: "Schweiz", EN: "England", ES: "Spanien", IT: "Italien", FR: "Frankreich", NL: "Niederlande" };

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ß/g, "ss");

/**
 * Vereinsauswahl, die auch mit tausenden Vereinen funktioniert:
 * Suchfeld (Name, Kurzname, Stadt) + aufklappbarer Baum Land → Liga → Verein.
 */
export function ClubPicker({ clubs, leagues, selected, onToggle }: { clubs: Club[]; leagues: League[]; selected: string[]; onToggle: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [openCountry, setOpenCountry] = useState<string | null>(null);
  const [openLeague, setOpenLeague] = useState<string | null>(null);

  const leagueById = useMemo(() => new Map(leagues.map((l) => [l.id, l])), [leagues]);
  const tree = useMemo(() => {
    const byCountry = new Map<string, League[]>();
    for (const l of [...leagues].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name, "de"))) {
      byCountry.set(l.country, [...(byCountry.get(l.country) || []), l]);
    }
    const byLeague = new Map<string, Club[]>();
    for (const c of clubs) if (c.league_id) byLeague.set(c.league_id, [...(byLeague.get(c.league_id) || []), c]);
    for (const list of byLeague.values()) list.sort((a, b) => a.name.localeCompare(b.name, "de"));
    return { byCountry, byLeague };
  }, [clubs, leagues]);

  const results = useMemo(() => {
    const t = norm(q.trim());
    if (t.length < 2) return [];
    return clubs
      .filter((c) => c.active !== false && norm(`${c.name} ${c.short_name || ""} ${c.city || ""}`).includes(t))
      .sort((a, b) => (norm(a.name).startsWith(t) ? 0 : 1) - (norm(b.name).startsWith(t) ? 0 : 1) || a.name.localeCompare(b.name, "de"))
      .slice(0, 40);
  }, [q, clubs]);

  const row = (c: Club, showLeague = false) => {
    const on = selected.includes(c.id);
    const l = c.league_id ? leagueById.get(c.league_id) : undefined;
    return (
      <li key={c.id}>
        <button onClick={() => onToggle(c.id)} className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition ${on ? "bg-accent/10" : "hover:bg-panel-2"}`}>
          <ClubLogo name={c.name} url={c.logo_url} color={c.color_primary} size={26} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-semibold">{c.name}</span>
            {showLeague && (
              <span className="block truncate text-xs text-muted">
                {COUNTRY_NAMES[c.country] || c.country} · {l?.name ?? "Amateurverein"}
                {c.city ? ` · ${c.city}` : ""}
              </span>
            )}
          </span>
          <Icon name="star" className={`h-5 w-5 shrink-0 ${on ? "text-accent" : "text-line"}`} filled={on} />
        </button>
      </li>
    );
  };

  const selectedClubs = selected.map((id) => clubs.find((c) => c.id === id)).filter((c): c is Club => !!c);

  return (
    <div className="space-y-3">
      {selectedClubs.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selectedClubs.map((c) => (
            <button key={c.id} onClick={() => onToggle(c.id)} className="chip flex items-center gap-1.5 border-accent/60 bg-accent/10 py-1 pr-2 pl-1" aria-label={`${c.name} entfernen`}>
              <ClubLogo name={c.name} url={c.logo_url} color={c.color_primary} size={20} />
              <span className="text-sm font-semibold">{c.short_name || c.name}</span>
              <Icon name="close" className="h-3.5 w-3.5 text-muted" />
            </button>
          ))}
        </div>
      )}

      <div className="relative">
        <Icon name="search" className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
        <input className="input pl-9" placeholder="Verein oder Stadt suchen …" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Verein suchen" />
      </div>

      {q.trim().length >= 2 ? (
        <div className="card p-1.5">
          {results.length ? <ul>{results.map((c) => row(c, true))}</ul> : <p className="p-3 text-sm text-muted">Kein Verein gefunden.</p>}
        </div>
      ) : (
        <div className="card divide-y divide-line overflow-hidden">
          {[...tree.byCountry.entries()].map(([country, ls]) => {
            const open = openCountry === country || tree.byCountry.size === 1;
            return (
              <div key={country}>
                {tree.byCountry.size > 1 && (
                  <button className="flex w-full items-center gap-2 px-4 py-3 text-left font-semibold" onClick={() => setOpenCountry(open ? null : country)}>
                    <span className="flex-1">{COUNTRY_NAMES[country] || country}</span>
                    <Icon name="chevron" className={`h-4 w-4 text-muted transition ${open ? "rotate-90" : ""}`} />
                  </button>
                )}
                {open &&
                  ls.map((l) => {
                    const lo = openLeague === l.id;
                    const list = tree.byLeague.get(l.id) || [];
                    const favCount = list.filter((c) => selected.includes(c.id)).length;
                    return (
                      <div key={l.id} className="border-t border-line first:border-t-0">
                        <button className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm" onClick={() => setOpenLeague(lo ? null : l.id)} aria-expanded={lo}>
                          {tree.byCountry.size === 1 && <span className="text-muted">{COUNTRY_NAMES[country] || country} ·</span>}
                          <span className="flex-1 font-semibold">{l.name}</span>
                          {favCount > 0 && <span className="rounded-full bg-accent px-1.5 text-xs font-bold text-black">{favCount}</span>}
                          <span className="text-xs text-muted">{list.length}</span>
                          <Icon name="chevron" className={`h-4 w-4 text-muted transition ${lo ? "rotate-90" : ""}`} />
                        </button>
                        {lo && <ul className="px-1.5 pb-2">{list.map((c) => row(c))}</ul>}
                      </div>
                    );
                  })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
