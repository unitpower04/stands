import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Splash } from "../App";
import { Icon } from "../components/Icon";
import StadiumMap from "../components/StadiumMap";
import StadiumSheet from "../components/StadiumSheet";
import { ClubSheet } from "../components/ClubSheet";
import { ClubLogo } from "../components/ClubLogo";
import { useStore, visitCounts } from "../lib/store";

export default function MapPage() {
  const { catalog, catalogError, visits, favorites, visitsLoaded, plans } = useStore();
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("stadion");
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState("");
  const [clubOpen, setClubOpen] = useState<string | null>(null);
  const visited = useMemo(() => visitCounts(visits), [visits]);
  // Plätze, die der Monatsabgleich nicht mehr findet, nur zeigen, wenn man dort war
  const shown = useMemo(() => (catalog ? catalog.stadiums.filter((s) => s.active !== false || visited.has(s.id)) : []), [catalog, visited]);
  const planned = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return new Set(plans.filter((p) => p.match_date >= today && p.stadium_id).map((p) => p.stadium_id!));
  }, [plans]);

  if (catalogError) return <p className="p-6 text-danger">Daten konnten nicht geladen werden: {catalogError}</p>;
  if (!catalog) return <Splash />;

  const select = (id: string | null) => {
    setSearchOpen(false);
    setParams(id ? { stadion: id } : {}, { replace: !!selectedId && !!id });
  };
  const seen = catalog.stadiums.filter((s) => visited.has(s.id) && (catalog.stadiumTier.get(s.id) ?? 6) <= 5).length;
  const selected = selectedId ? catalog.stadiumById.get(selectedId) : undefined;
  const t = q.trim().toLowerCase();
  // ohne Suchbegriff nur die Stadien bis Oberliga, sonst auch alle Amateurplätze (max. 80 Treffer)
  const results = (t ? catalog.stadiums : catalog.stadiums.filter((s) => (catalog.stadiumTier.get(s.id) ?? 6) <= 5))
    .filter((s) => {
      if (s.active === false && !visited.has(s.id)) return false;
      if (!t) return true;
      const clubs = catalog.clubsByStadium.get(s.id) || [];
      const hay = [s.name, s.city, ...clubs.map((c) => c.name)].join(" ").toLowerCase();
      return hay.includes(t);
    })
    .sort((a, b) => (catalog.stadiumTier.get(a.id) ?? 6) - (catalog.stadiumTier.get(b.id) ?? 6))
    .slice(0, t ? 30 : 80);
  const clubHits =
    t.length >= 2
      ? catalog.clubs
          .filter((c) => c.active !== false && `${c.name} ${c.city || ""}`.toLowerCase().includes(t))
          .sort((a, b) => (a.name.toLowerCase().startsWith(t) ? 0 : 1) - (b.name.toLowerCase().startsWith(t) ? 0 : 1))
          .slice(0, 25)
      : [];

  return (
    <>
      <StadiumMap
        stadiums={shown}
        clubsByStadium={catalog.clubsByStadium}
        tiers={catalog.stadiumTier}
        visited={visited}
        planned={planned}
        selectedId={selectedId}
        onSelect={select}
      />

      {/* Kopfzeile */}
      <div className="safe-top pointer-events-none absolute inset-x-0 top-0 z-10 p-3">
        <div className="pointer-events-auto flex max-w-md items-center gap-2">
          <button onClick={() => setSearchOpen((o) => !o)} className="flex flex-1 items-center gap-2 rounded-2xl border border-line bg-bg/85 px-3.5 py-3 text-left text-sm text-muted shadow-xl backdrop-blur">
            <Icon name="search" className="h-4 w-4" />
            Stadion, Sportplatz oder Verein
          </button>
          <div className="rounded-2xl border border-line bg-bg/85 px-3.5 py-2 text-center shadow-xl backdrop-blur">
            <div className="text-lg leading-none font-extrabold text-accent">
              {seen}
              <span className="text-sm font-semibold text-muted">/{catalog.coreStadiums}</span>
            </div>
            <div className="text-[10px] tracking-wide text-muted uppercase">Stadien</div>
          </div>
        </div>

        {searchOpen && (
          <div className="pointer-events-auto mt-2 max-w-md overflow-hidden rounded-2xl border border-line bg-panel/95 shadow-2xl backdrop-blur">
            <input autoFocus className="input rounded-none border-0 border-b" placeholder="z. B. Dortmund, Allianz, Bremen …" value={q} onChange={(e) => setQ(e.target.value)} />
            <ul className="max-h-[50vh] overflow-y-auto">
              {results.map((s) => {
                const clubs = catalog.clubsByStadium.get(s.id) || [];
                const n = visited.get(s.id) || 0;
                return (
                  <li key={s.id}>
                    <button onClick={() => select(s.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-panel-2">
                      <span className="h-3 w-3 shrink-0 rounded-full border-2 border-white/80" style={{ background: n ? clubs[0]?.color_primary || "#c6f432" : "#8b929b" }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold">{s.name}</span>
                        <span className="block truncate text-xs text-muted">
                          {clubs.map((c) => c.name).join(", ")} · {s.city}
                        </span>
                      </span>
                      {n > 0 && <span className="text-xs font-semibold text-accent">{n}×</span>}
                    </button>
                  </li>
                );
              })}
              {clubHits.length > 0 && <li className="bg-panel-2/60 px-4 py-1.5 text-[11px] font-semibold tracking-wide text-muted uppercase">Vereine</li>}
              {clubHits.map((c) => (
                <li key={c.id}>
                  <button onClick={() => setClubOpen(c.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-panel-2">
                    <ClubLogo name={c.name} url={c.logo_url} color={c.color_primary} size={24} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{c.name}</span>
                      <span className="block truncate text-xs text-muted">
                        {[c.city, c.stadium_id ? catalog.stadiumById.get(c.stadium_id)?.name : "Platz unbekannt"].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
              {!results.length && !clubHits.length && <li className="px-4 py-3 text-sm text-muted">Nichts gefunden.</li>}
            </ul>
          </div>
        )}

        {!selected && !searchOpen && visitsLoaded && favorites.length === 0 && (
          <Link to="/einstellungen/vereine" className="pointer-events-auto mt-2 flex max-w-md items-center gap-3 rounded-2xl border border-accent/40 bg-bg/85 px-4 py-3 text-sm shadow-xl backdrop-blur">
            <Icon name="star" className="h-5 w-5 text-accent" />
            <span className="flex-1">Wähle deine Lieblingsvereine – dann findest du deine Spiele schneller.</span>
            <Icon name="chevron" className="h-4 w-4 text-muted" />
          </Link>
        )}
      </div>

      {!selected && !searchOpen && (
        <Link
          to="/finden"
          className="absolute right-3 bottom-10 z-10 flex items-center gap-2 rounded-full border border-line bg-bg/90 px-4 py-2.5 text-sm font-semibold shadow-xl backdrop-blur hover:border-accent"
        >
          <Icon name="radar" className="h-4 w-4 text-accent" />
          Spiele finden
        </Link>
      )}

      {clubOpen && (
        <ClubSheet
          clubId={clubOpen}
          onClose={() => {
            setClubOpen(null);
            setSearchOpen(false);
          }}
        />
      )}
      {selected && <StadiumSheet stadium={selected} matchExt={params.get("spiel")} onClose={() => select(null)} />}
    </>
  );
}
