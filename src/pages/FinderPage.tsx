import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ClubLogo } from "../components/ClubLogo";
import { Icon } from "../components/Icon";
import { FriendsGoing, PlanButton, useFriendsGoing } from "../components/PlanButton";
import { compOf, distanceKm, fixturesBetween, type Fixture } from "../lib/fixtures";
import { fmtDate, fmtKm, fmtTime } from "../lib/format";
import { matchExtId } from "../lib/openligadb";
import { useStore, type Settings } from "../lib/store";

type Place = { label: string; lat: number; lng: number };
type Sort = Settings["sort"];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const MAX_DAYS = 90;

/** Adresssuche über Photon (OpenStreetMap, komoot) – ohne Schlüssel, CORS erlaubt */
async function geocode(q: string, signal: AbortSignal): Promise<Place[]> {
  const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lang=de`, { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as { features: { geometry: { coordinates: [number, number] }; properties: Record<string, string> }[] };
  return data.features.map((f) => {
    const p = f.properties;
    const street = p.street ? `${p.street}${p.housenumber ? " " + p.housenumber : ""}` : null;
    const parts = [p.name !== p.city ? p.name : null, street, p.postcode && p.city ? `${p.postcode} ${p.city}` : p.city, p.country !== "Deutschland" ? p.country : null];
    return { label: [...new Set(parts.filter(Boolean))].join(", "), lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
  });
}

export default function FinderPage() {
  const { catalog, settings } = useStore();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const going = useFriendsGoing();

  // Zustand steckt in der URL (teilbar, Zurück-Taste funktioniert)
  const today = iso(new Date());
  const from = params.get("von") || today;
  const to = params.get("bis") || iso(new Date(Date.now() + settings.days * 864e5));
  const km = Number(params.get("km")) || settings.radius;
  const sort = (params.get("sort") as Sort) || settings.sort;
  const [pLat, pLng, pOrt] = [params.get("lat"), params.get("lng"), params.get("ort")];
  const place = useMemo<Place | null>(() => (pLat && pLng ? { label: pOrt || "Gewählter Ort", lat: Number(pLat), lng: Number(pLng) } : null), [pLat, pLng, pOrt]);
  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v == null) p.delete(k);
      else p.set(k, v);
    }
    setParams(p, { replace: true });
  };
  const setPlace = (pl: Place) => set({ ort: pl.label, lat: pl.lat.toFixed(5), lng: pl.lng.toFixed(5) });

  // Ort-Eingabe mit Vorschlägen
  const [q, setQ] = useState("");
  const [suggest, setSuggest] = useState<Place[]>([]);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    if (q.trim().length < 3) return;
    const t = setTimeout(() => {
      abort.current?.abort();
      abort.current = new AbortController();
      geocode(q.trim(), abort.current.signal)
        .then(setSuggest)
        .catch(() => undefined);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  function locate() {
    setLocError(null);
    if (!navigator.geolocation) return setLocError("Standort wird von diesem Gerät nicht unterstützt.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setPlace({ label: "Mein Standort", lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      () => {
        setLocating(false);
        setLocError("Standort nicht freigegeben – gib stattdessen eine Adresse ein.");
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  }

  // Spiele laden
  const [all, setAll] = useState<Fixture[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const range = useMemo(() => {
    const a = new Date(`${from}T00:00:00`);
    let b = new Date(`${to}T23:59:59`);
    if (b < a) b = new Date(a.getTime() + 864e5 - 1000);
    if (b.getTime() - a.getTime() > MAX_DAYS * 864e5) b = new Date(a.getTime() + MAX_DAYS * 864e5);
    return [a, b] as const;
  }, [from, to]);
  useEffect(() => {
    if (!catalog || !place) return;
    let alive = true;
    setAll(null);
    setError(null);
    fixturesBetween(range[0], range[1], catalog)
      .then((f) => alive && setAll(f))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [catalog, range, place]);

  const results = useMemo(() => {
    if (!all || !place) return [];
    const withDist = all.filter((f) => f.stadium).map((f) => ({ f, d: distanceKm(place, f.stadium!) }));
    const inRange = withDist.filter((x) => x.d <= km);
    const cmp: Record<Sort, (a: (typeof inRange)[number], b: (typeof inRange)[number]) => number> = {
      liga: (a, b) => a.f.level - b.f.level || a.f.time - b.f.time || a.d - b.d,
      entfernung: (a, b) => a.d - b.d || a.f.time - b.f.time,
      datum: (a, b) => a.f.time - b.f.time || a.f.level - b.f.level,
    };
    return inRange.sort(cmp[sort]);
  }, [all, place, km, sort]);

  // Stadien im Umkreis, für deren Liga es (noch) keinen Spielplan gibt
  const noSchedule = useMemo(() => {
    if (!catalog || !place) return [];
    const withSchedule = new Set(catalog.leagues.filter((l) => l.openligadb).map((l) => l.id));
    return catalog.clubs
      .filter((c) => c.league_id && !withSchedule.has(c.league_id) && c.stadium_id)
      .map((c) => ({ c, s: catalog.stadiumById.get(c.stadium_id!) }))
      .filter((x): x is { c: (typeof x)["c"]; s: NonNullable<(typeof x)["s"]> } => !!x.s && distanceKm(place, x.s) <= km)
      .sort((a, b) => distanceKm(place, a.s) - distanceKm(place, b.s));
  }, [catalog, place, km]);

  if (!catalog) return null;

  return (
    <div className="safe-top mx-auto max-w-xl px-4 pt-4 pb-28">
      <header className="mb-4 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="rounded-full bg-panel-2 p-2" aria-label="Zurück">
          <Icon name="back" className="h-5 w-5" />
        </button>
        <h1 className="flex-1 text-2xl font-extrabold">Spiele finden</h1>
      </header>

      {/* Ort */}
      <section className="card mb-3 p-3">
        <div className="relative">
          <Icon name="pin" className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            className="input pl-9"
            placeholder={place ? place.label : "Adresse, Stadt oder Hotel …"}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (e.target.value.trim().length < 3) setSuggest([]);
            }}
            aria-label="Ort"
          />
          {suggest.length > 0 && q && (
            <ul className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-line bg-panel-2 shadow-2xl">
              {suggest.map((s) => (
                <li key={`${s.lat},${s.lng}`}>
                  <button
                    className="w-full px-3.5 py-2.5 text-left text-sm hover:bg-panel"
                    onClick={() => {
                      setPlace(s);
                      setQ("");
                      setSuggest([]);
                    }}
                  >
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <button className="btn-ghost px-3 py-2 text-xs" onClick={locate} disabled={locating}>
            <Icon name="locate" className="h-4 w-4" /> {locating ? "Suche Standort …" : "Mein Standort"}
          </button>
          {place && (
            <span className="min-w-0 flex-1 truncate text-right text-xs text-muted">
              um <b className="text-text">{place.label}</b>
            </span>
          )}
        </div>
        {locError && <p className="mt-2 text-xs text-danger">{locError}</p>}

        {/* Zeitraum + Umkreis */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div>
            <label className="label" htmlFor="von">
              Von
            </label>
            <input id="von" type="date" className="input py-2" value={from} min={today} onChange={(e) => set({ von: e.target.value || null })} />
          </div>
          <div>
            <label className="label" htmlFor="bis">
              Bis
            </label>
            <input id="bis" type="date" className="input py-2" value={to} min={from} onChange={(e) => set({ bis: e.target.value || null })} />
          </div>
        </div>
        <div className="mt-3">
          <label className="label flex justify-between" htmlFor="km">
            <span>Umkreis</span>
            <span className="text-text">{km} km</span>
          </label>
          <input id="km" type="range" min={10} max={300} step={10} value={km} onChange={(e) => set({ km: e.target.value })} className="w-full accent-[#c6f432]" />
        </div>
      </section>

      {!place ? (
        <div className="card flex flex-col items-center px-6 py-10 text-center">
          <Icon name="radar" className="mb-3 h-10 w-10 text-muted" />
          <p className="font-semibold">Wo bist du unterwegs?</p>
          <p className="mt-1 text-sm text-muted">Standort freigeben oder eine Adresse eingeben – z. B. dein Hotel in Berlin. Dann siehst du alle Spiele im Umkreis.</p>
        </div>
      ) : (
        <>
          <div className="mb-3 flex items-center gap-1.5">
            <span className="mr-1 text-xs text-muted">Sortieren:</span>
            {(["liga", "entfernung", "datum"] as const).map((s) => (
              <button key={s} onClick={() => set({ sort: s })} className={`chip px-2.5 py-1 text-xs ${sort === s ? "chip-active" : ""}`}>
                {s === "liga" ? "Liga" : s === "entfernung" ? "Entfernung" : "Datum"}
              </button>
            ))}
          </div>

          {error && <p className="mb-3 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">Spiele konnten nicht geladen werden ({error}).</p>}
          {!all && !error && <div className="h-40 animate-pulse rounded-2xl bg-panel" />}

          {all && (
            <>
              <p className="mb-2 text-xs text-muted">
                {results.length === 1 ? "1 Spiel" : `${results.length} Spiele`} im Umkreis von {km} km · {fmtDate(from, { day: "2-digit", month: "2-digit" })}–{fmtDate(to, { day: "2-digit", month: "2-digit" })}
              </p>
              <ul className="space-y-2">
                {results.map(({ f, d }) => (
                  <li key={`${f.comp}-${f.id}`}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => navigate(`/?stadion=${f.stadium!.id}`)}
                      className="card flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:border-muted"
                    >
                      <div className="w-12 shrink-0 text-center">
                        <div className="text-[10px] font-semibold text-muted uppercase">{fmtDate(f.date, { weekday: "short" })}</div>
                        <div className="text-sm leading-tight font-extrabold">{fmtDate(f.date, { day: "2-digit", month: "2-digit" })}</div>
                        <div className="text-[10px] text-muted">{fmtTime(f.date) ?? "offen"}</div>
                      </div>
                      <div className="flex shrink-0 -space-x-1.5">
                        <ClubLogo name={f.home.name} url={f.home.icon} size={26} />
                        <ClubLogo name={f.away.name} url={f.away.icon} size={26} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold">
                          {f.home.short || f.home.name} – {f.away.short || f.away.name}
                        </div>
                        <div className="truncate text-xs text-muted">
                          <span className="font-semibold text-text/80">{compOf(f.comp)?.short}</span> · {f.stadium!.name} · {fmtKm(d)}
                        </div>
                        <FriendsGoing plans={going(matchExtId(f))} />
                      </div>
                      <PlanButton item={f} compact />
                    </div>
                  </li>
                ))}
              </ul>
              {results.length === 0 && (
                <div className="card px-5 py-6 text-center text-sm text-muted">
                  Keine Spiele in diesem Zeitraum und Umkreis gefunden.
                  {(() => {
                    const m = new Date(from).getMonth();
                    return m === 11 || m === 0 ? " Zwischen Weihnachten und Mitte Januar ist in Deutschland meist Winterpause." : "";
                  })()}{" "}
                  Vergrößere den Umkreis oder den Zeitraum.
                </div>
              )}
              {noSchedule.length > 0 && (
                <p className="mt-4 text-xs leading-relaxed text-muted">
                  Ohne Spielplan in der App (Regionalliga West, Südwest, Bayern) liegen im Umkreis:{" "}
                  {noSchedule.slice(0, 6).map((x, i) => (
                    <span key={x.c.id}>
                      {i > 0 && ", "}
                      <Link to={`/?stadion=${x.s.id}`} className="text-text underline">
                        {x.c.name}
                      </Link>
                    </span>
                  ))}
                  {noSchedule.length > 6 && ` und ${noSchedule.length - 6} weitere`}. Termine dort bitte beim Verein nachsehen.
                </p>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
