import { useEffect, useState } from "react";
import { Link } from "react-router";
import { fmtDate, fmtEuro, fmtInt, score } from "../lib/format";
import { clubNum, useStore } from "../lib/store";
import type { Stadium, Visit } from "../lib/types";
import { nearbyImages, stadiumImages, wikiSummary, type CommonsImage, type WikiSummary } from "../lib/wiki";
import { ClubLogo } from "./ClubLogo";
import { NextGames } from "./NextGames";
import { CommunityMatches, GroundStatsBox } from "./GroundCommunity";
import { ClubSheet, GroundSuggest } from "./ClubSheet";
import { useAttendance } from "../lib/community";
import { Icon } from "./Icon";

export default function StadiumSheet({ stadium, onClose, visitsOverride, matchExt }: { stadium: Stadium; onClose: () => void; visitsOverride?: Visit[]; matchExt?: string | null }) {
  const { catalog, visits: myVisits } = useStore();
  const visits = (visitsOverride ?? myVisits).filter((v) => v.stadium_id === stadium.id);
  const clubs = catalog?.clubsByStadium.get(stadium.id) || [];
  const [images, setImages] = useState<CommonsImage[] | null>(null);
  const [summary, setSummary] = useState<WikiSummary | null>(null);
  // kleine Sportplätze haben selten einen eigenen Artikel → Artikel des Heimvereins und Fotos aus der Umgebung
  const clubArticle = !stadium.wikipedia_de ? clubs.find((c) => c.wikipedia_de)?.wikipedia_de ?? null : null;
  const [nearby, setNearby] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [lightbox, setLightbox] = useState<CommonsImage | null>(null);
  const [clubOpen, setClubOpen] = useState<string | null>(null);
  const [fixGround, setFixGround] = useState(false);

  useEffect(() => {
    let alive = true;
    setImages(null);
    setSummary(null);
    setExpanded(false);
    setNearby(false);
    stadiumImages(stadium.image, stadium.commons_category)
      .then(async (i) => {
        if (i.length || stadium.wikipedia_de) return i;
        const n = await nearbyImages(stadium.lat, stadium.lng);
        if (alive) setNearby(n.length > 0);
        return n;
      })
      .then((i) => alive && setImages(i))
      .catch(() => alive && setImages([]));
    const article = stadium.wikipedia_de || clubArticle;
    if (article)
      wikiSummary(article)
        .then((s) => alive && setSummary(s))
        .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [stadium.id, stadium.image, stadium.commons_category, stadium.wikipedia_de, stadium.lat, stadium.lng, clubArticle]);

  const facts: [string, string | null][] = [
    ["Kapazität", stadium.capacity ? `${fmtInt(stadium.capacity)} Plätze` : null],
    ["Eröffnet", stadium.opened ? String(stadium.opened) : null],
    ["Ort", stadium.city],
    ["Architekt", stadium.architect],
    ["Eigentümer", stadium.owner],
    ["Baukosten", fmtEuro(stadium.cost_eur)],
    ["Adresse", stadium.address],
  ];
  const homeClub = clubs[0];
  const amateur = (catalog?.stadiumTier.get(stadium.id) ?? 5) >= 6;
  const att = useAttendance(visits.map((v) => v.external_id));
  const addLink = amateur || !homeClub?.league_id ? `/spiele/neu?manuell=1&platz=${encodeURIComponent(stadium.id)}` : `/spiele/neu?team=${clubNum(homeClub)}`;

  return (
    <div
      className={`animate-sheet absolute z-20 flex flex-col overflow-hidden border-line bg-bg/95 shadow-2xl backdrop-blur
        inset-x-0 bottom-0 rounded-t-3xl border-t ${expanded ? "max-h-[88%]" : "max-h-[52%]"}
        md:inset-y-3 md:left-3 md:right-auto md:bottom-3 md:max-h-none md:w-[400px] md:rounded-3xl md:border`}
    >
      {/* Griff */}
      <button className="flex justify-center pt-2 pb-1 md:hidden" onClick={() => setExpanded((e) => !e)} aria-label="Größe ändern">
        <span className="h-1.5 w-10 rounded-full bg-line" />
      </button>
      <div className="flex-1 overflow-y-auto pb-6" onScroll={(e) => !expanded && e.currentTarget.scrollTop > 30 && setExpanded(true)}>
        {/* Kopf */}
        <div className="flex items-start gap-3 px-5 pt-2 pb-3 md:pt-5">
          <div className="min-w-0 flex-1">
            <h2 className="text-xl leading-tight font-extrabold">{stadium.name}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              {clubs.map((c) => (
                <button key={c.id} onClick={() => setClubOpen(c.id)} className="inline-flex items-center gap-1.5 hover:text-text">
                  <ClubLogo name={c.name} url={c.logo_url} color={c.color_primary} size={18} />
                  <span className="underline decoration-line underline-offset-2">{c.name}</span>
                </button>
              ))}
            </div>
          </div>
          <button onClick={onClose} className="rounded-full bg-panel-2 p-2 text-muted hover:text-text" aria-label="Schließen">
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>

        {/* Status */}
        <div className="px-5">
          {visits.length > 0 ? (
            <div className="flex items-center gap-3 rounded-2xl border px-4 py-3" style={{ borderColor: homeClub?.color_primary || "#c6f432", background: `${homeClub?.color_primary || "#c6f432"}1a` }}>
              <Icon name="check" className="h-5 w-5 text-accent" />
              <div className="flex-1 text-sm">
                <b>{visits.length === 1 ? "1 Spiel" : `${visits.length} Spiele`}</b> hier gesehen · zuletzt {fmtDate(visits[0].match_date)}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-line px-4 py-3 text-sm text-muted">Noch nicht besucht – das Stadion ist auf der Karte grau.</div>
          )}
          {!visitsOverride && (
            <Link to={addLink} className="btn-primary mt-3 w-full">
              <Icon name="plus" className="h-4 w-4" /> Spiel {amateur ? "auf diesem Platz" : "in diesem Stadion"} eintragen
            </Link>
          )}
          {!visitsOverride && (stadium.source === "osm" || stadium.source === "wd" || stadium.source === "user") && !fixGround && (
            <button className="mt-2 text-xs text-muted underline" onClick={() => setFixGround(true)}>
              Name oder Lage des Platzes falsch? Korrektur vorschlagen
            </button>
          )}
          {fixGround && <GroundSuggest stadiumId={stadium.id} defaults={{ name: stadium.name, city: stadium.city || "" }} onClose={() => setFixGround(false)} />}
          {stadium.active === false && <p className="mt-2 text-xs text-muted">Dieser Platz ist im aktuellen Verzeichnis nicht mehr enthalten – deine Besuche bleiben erhalten.</p>}
          {!visitsOverride && <GroundStatsBox stadiumId={stadium.id} ext={matchExt} />}
        </div>

        {!visitsOverride && <NextGames stadiumId={stadium.id} />}
        {!visitsOverride && <CommunityMatches stadiumId={stadium.id} />}

        {/* Bilder */}
        <div className="mt-5">
          <div className="no-scrollbar flex snap-x gap-2 overflow-x-auto px-5">
            {images === null &&
              Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-40 w-60 shrink-0 animate-pulse rounded-2xl bg-panel-2" />)}
            {images?.map((img) => (
              <button key={img.page} onClick={() => setLightbox(img)} className="relative h-40 w-60 shrink-0 snap-start overflow-hidden rounded-2xl bg-panel-2">
                <img src={img.thumb} alt={img.title} loading="lazy" className="h-full w-full object-cover" />
                <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/80 to-transparent px-2.5 pt-4 pb-1.5 text-left text-[10px] text-white/80">
                  {img.author} · {img.license}
                </span>
              </button>
            ))}
            {images?.length === 0 && <div className="text-sm text-muted">Keine freien Bilder gefunden.</div>}
          </div>
          <p className="mt-1.5 px-5 text-[10px] text-muted">{nearby ? "Fotos aus der Umgebung des Platzes · " : ""}Bilder: Wikimedia Commons (freie Lizenzen, Urheber am Bild)</p>
        </div>

        {/* Fakten */}
        <div className="mt-5 px-5">
          <h3 className="label">Fakten</h3>
          <dl className="grid grid-cols-2 gap-2">
            {facts
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} className={`rounded-xl bg-panel-2 px-3 py-2 ${k === "Adresse" || k === "Architekt" ? "col-span-2" : ""}`}>
                  <dt className="text-[11px] text-muted">{k}</dt>
                  <dd className="text-sm font-semibold">{v}</dd>
                </div>
              ))}
          </dl>
        </div>

        {summary?.extract && (
          <div className="mt-5 px-5">
            <h3 className="label">{clubArticle ? `Über ${clubs.find((c) => c.wikipedia_de)?.name ?? "den Verein"}` : "Über das Stadion"}</h3>
            <p className="text-sm leading-relaxed text-text/90">{summary.extract}</p>
            <a href={summary.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs text-accent">
              Weiterlesen bei Wikipedia <Icon name="external" className="h-3.5 w-3.5" />
            </a>
          </div>
        )}

        {visits.length > 0 && (
          <div className="mt-5 px-5">
            <h3 className="label">{visitsOverride ? "Spiele hier" : "Deine Spiele hier"}</h3>
            <ul className="space-y-1.5">
              {visits.map((v) => (
                <li key={v.id} className="flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2 text-sm">
                  <span className="w-20 shrink-0 text-xs text-muted">{fmtDate(v.match_date)}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {v.home_name} – {v.away_name}
                  </span>
                  {!visitsOverride && v.external_id && (att.get(v.external_id) || 0) > 1 && (
                    <span className="text-[11px] text-muted" title="So viele Stands-Nutzer waren bei diesem Spiel">
                      {att.get(v.external_id)} da
                    </span>
                  )}
                  <span className="font-bold tabular-nums">{score(v.home_goals, v.away_goals)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-5 px-5 text-[10px] text-muted">
          Fakten: Wikidata{stadium.source === "osm" ? " · Platz: © OpenStreetMap-Mitwirkende (ODbL)" : ""}{stadium.source === "user" ? " · Platz von Nutzern eingetragen" : ""}
          {stadium.website && (
            <>
              {" · "}
              <a className="underline" href={stadium.website} target="_blank" rel="noreferrer">
                Website
              </a>
            </>
          )}
        </div>
      </div>

      {clubOpen && <ClubSheet clubId={clubOpen} onClose={() => setClubOpen(null)} />}
      {lightbox && (
        <div className="fixed inset-0 z-50 flex flex-col bg-black/95 p-4" onClick={() => setLightbox(null)}>
          <div className="flex justify-end">
            <button className="rounded-full bg-white/10 p-2 text-white" aria-label="Schließen">
              <Icon name="close" />
            </button>
          </div>
          <div className="flex flex-1 items-center justify-center">
            <img src={lightbox.thumb} alt={lightbox.title} className="max-h-full max-w-full rounded-xl object-contain" />
          </div>
          <a href={lightbox.page} target="_blank" rel="noreferrer" className="mt-3 text-center text-xs text-white/70" onClick={(e) => e.stopPropagation()}>
            {lightbox.title} · {lightbox.author} ·{" "}
            <span className="underline">{lightbox.license}</span> (Wikimedia Commons)
          </a>
        </div>
      )}
    </div>
  );
}
