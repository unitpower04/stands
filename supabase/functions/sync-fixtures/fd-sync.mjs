// Abgleich fussball.de → Supabase. Wird vom CLI (scripts/sync-fussballde.mjs) und von der
// Supabase Edge Function "sync-fixtures" (nächtlich per pg_cron) benutzt.
import { discover, slug } from "./fd-discover.mjs";
import { fixtureList, matchVenue } from "./fussballde.mjs";

// Regionalligen gibt es schon im Katalog (Vereine mit Wikidata-Stadien) → nur Spielplan dazu
const EXISTING = { "Regionalliga Nord": "de-rln", "Regionalliga Nordost": "de-rlno", "Regionalliga Südwest": "de-rlsw", "Regionalliga West": "de-rlw", "Regionalliga Bayern": "de-rlby" };
const REGION_89 = { "NOFV-Oberliga Nord": "Nordost", "NOFV-Oberliga Süd": "Nordost", "Oberliga Rheinland-Pfalz/Saar": "Südwest" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function rest(URL_, KEY, path) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const res = await fetch(`${URL_}/rest/v1/${path}`, { headers: { apikey: KEY, Range: `${from}-${from + 999}` }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    const rows = await res.json();
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

async function rpc(URL_, KEY, SECRET, payload) {
  const res = await fetch(`${URL_}/rest/v1/rpc/import_fixtures`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ secret: SECRET, payload }),
    signal: AbortSignal.timeout(60000),
  });
  const t = await res.text();
  if (!res.ok) throw new Error(`import_fixtures: ${res.status} ${t}`);
  return JSON.parse(t);
}

/** "HEBC 1.Hr." → "HEBC" (Hamburger Zusatz für die erste Mannschaft) */
const teamName = (n) => n.replace(/\s+1\.\s?(Hr|Herren)\.?$/i, "").trim();

// Vereinsnamen vergleichbar machen ("1. FC Kaan-Marienborn 07" ~ "1. FC Kaan-Marienborn")
const RES = /\s+(II|2|U\s?2[123])$/i;
const norm = (s) =>
  slug(s.replace(RES, ""))
    .replace(/\b(e-?v|19\d\d|20\d\d|\d{2})\b/g, "")
    .replace(/\b(fc|sv|sc|tsv|vfb|vfl|fsv|spvgg|tus|ssv|sg|bsv|1|ev|von|und|der)\b/g, "")
    .replace(/-+/g, "")
    .trim();
const matchClub = (name, clubs) => {
  const n = norm(name);
  const reserve = RES.test(name.trim());
  return clubs.find((c) => {
    const cr = RES.test(c.name.trim());
    if (cr !== reserve) return false;
    const a = norm(c.name);
    const b = c.short_name ? norm(c.short_name) : "";
    return a === n || b === n || (n.length > 5 && (a.includes(n) || n.includes(a)));
  });
};

// Geocoding über Nominatim (OpenStreetMap): höchstens 1 Anfrage/s, nur für neue Spielorte.
// Treffer muss im richtigen PLZ-Gebiet liegen (gleiche Ortsnamen gibt es oft mehrfach).
export async function geocode(street, plz, city) {
  const tries = [
    street && plz ? { street, postalcode: plz, city: city || "" } : null,
    plz ? { postalcode: plz, city: city || "" } : null,
    city ? { city } : null,
  ].filter(Boolean);
  for (const t of tries) {
    await sleep(1100);
    try {
      const qs = new URLSearchParams({ format: "jsonv2", limit: "3", countrycodes: "de", addressdetails: "1", ...t }).toString();
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${qs}`, {
        headers: { "User-Agent": "StandsApp/1.0 (groundhopping app; fixtures sync)", "Accept-Language": "de" },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) continue;
      const hits = await res.json();
      const pc = (h) => h.address?.postcode || "";
      const f = plz ? hits.find((h) => pc(h) === plz) || hits.find((h) => pc(h).slice(0, 3) === plz.slice(0, 3)) : hits[0];
      if (f) return { lat: Number(f.lat), lng: Number(f.lon) };
    } catch {
      /* nächster Versuch */
    }
  }
  return null;
}

const SURFACE = /\bNR\s*\d*\b|\bKuRa\b|\bRa\b|\s(neu|alt)$|\bKR\s*\d*\b|\(u\)|\(o\)|\b(kunst)?rasen(platz|pl\.?|feld)?(\s*\d+)?\b|\bhartplatz\b|\bnaturrasen\b|\bKR\s*\d*\b|\bRP\s*\d*\b|\b(haupt|neben)platz\b|(?<![-\w])platz\s*\d+\b/gi;
const PLACE_WORD = /stadion|arena|sportpl|sportpark|park|anlage|sportfeld|wiese|zentrum|kampfbahn|platz|höhe|feld/i;

/** "Rasenplatz, Stadion Feuerbachstraße, Feuerbachstr. 82, 40223 Düsseldorf" → Name, Adresse, Ort, PLZ */
export function parseVenue(v) {
  const parts = v.label.split(/,\s*/).filter(Boolean);
  const plzIdx = parts.findIndex((p) => /^\d{5}\s/.test(p));
  const plz = plzIdx >= 0 ? parts[plzIdx].slice(0, 5) : null;
  const rawCity = plzIdx >= 0 ? parts[plzIdx].replace(/^\d{5}\s+/, "") : null;
  const city = rawCity && rawCity === rawCity.toUpperCase() ? rawCity.charAt(0) + rawCity.slice(1).toLowerCase() : rawCity;
  const street = plzIdx > 0 ? parts[plzIdx - 1] : null;
  const nameParts = parts
    .slice(0, plzIdx > 0 ? plzIdx - 1 : parts.length)
    .map((p) => p.replace(SURFACE, "").replace(/^Mz-/, "Mainz-").replace(/Sportanl\./g, "Sportanlage").replace(/Sportf\./g, "Sportfeld").replace(/\(\s*\)/g, "").replace(/\s+/g, " ").replace(/[-–\s]+$/, "").trim())
    .filter((p) => p && p.length > 1);
  // "Bad Neuenahr, Stadion" → "Stadion Bad Neuenahr"; reiner Ortsteil → "Sportplatz <Ortsteil>"
  let name = nameParts.find((p) => PLACE_WORD.test(p) && p.split(" ").length > 1) || null;
  if (!name) {
    const place = nameParts.find((p) => !PLACE_WORD.test(p)) || city || "";
    const kind = nameParts.find((p) => PLACE_WORD.test(p));
    if (kind && !/^(stadion|sportplatz|sportpark|arena|platz|sportanlage)$/i.test(kind)) name = kind;
    else name = `${kind || "Sportplatz"} ${place}`.trim();
  }
  return { name, city, plz, street, address: [street, plz && city ? `${plz} ${city}` : null].filter(Boolean).join(", ") || v.query };
}

/**
 * @param {object} o
 * @param {string} o.url Supabase-URL   @param {string} o.key Publishable Key   @param {string} [o.secret] Import-Secret
 * @param {number} [o.maxLevel=5]  @param {boolean} [o.dry]  @param {number} [o.maxVenues=60] neue Spielorte pro Lauf
 * @param {number} [o.timeBudgetMs] danach keine Spielorte mehr nachschlagen (Edge-Function-Zeitlimit)
 */
export async function runSync({ url: URL_, key: KEY, secret: SECRET, maxLevel: MAX_LEVEL = 5, dry: DRY = false, maxVenues = 60, timeBudgetMs = Infinity, log = console.log, debug = false, fromDb = false }) {
  let venueBudget = maxVenues;
  const deadline = Date.now() + timeBudgetMs;
  const t0 = Date.now();
  // fromDb: Staffeln aus leagues.fd_staffel (schnell, für den täglichen Lauf); sonst alle Staffeln bei fussball.de suchen
  let seasonCode, staffeln;
  if (fromDb) {
    const rows = await rest(URL_, KEY, `leagues?select=id,name,level,region,fd_staffel&fd_staffel=not.is.null&level=lte.${MAX_LEVEL}`);
    const now = new Date();
    const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    seasonCode = `${String(y % 100).padStart(2, "0")}${String((y + 1) % 100).padStart(2, "0")}`;
    staffeln = rows.map((r) => ({ id: r.fd_staffel, name: r.name, level: r.level, verband: r.region }));
    if (!staffeln.length) return runSync({ url: URL_, key: KEY, secret: SECRET, maxLevel: MAX_LEVEL, dry: DRY, maxVenues, timeBudgetMs, log, debug });
  } else {
    ({ season: seasonCode, staffeln } = await discover({ maxLevel: MAX_LEVEL, log: () => {} }));
  }
  const season = 2000 + Number(seasonCode.slice(0, 2));
  const from = `${season}-07-01`;
  const to = `${season + 1}-06-30`;
  log(`Saison ${season}/${season + 1}: ${staffeln.length} Staffeln bis Ebene ${MAX_LEVEL}`);

  const [clubs, leagues, stadiums] = await Promise.all([
    rest(URL_, KEY, "clubs?select=id,name,short_name,league_id,stadium_id,fd_team,city"),
    rest(URL_, KEY, "leagues?select=id,openligadb,fd_staffel"),
    rest(URL_, KEY, "stadiums?select=id,source"),
  ]);
  const clubByFd = new Map(clubs.filter((c) => c.fd_team).map((c) => [c.fd_team, c]));
  const clubIds = new Set(clubs.map((c) => c.id));
  const stadiumIds = new Set(stadiums.map((s) => s.id));
  const olLeague = new Set(leagues.filter((l) => l.openligadb).map((l) => l.id));

  const totals = { leagues: 0, clubs: 0, stadiums: 0, fixtures: 0, deleted: 0, venues: 0 };
  for (const st of staffeln) {
    const leagueId = EXISTING[st.name] || `fd-${slug(st.name)}`;
    if (olLeague.has(leagueId)) {
      log(`– ${st.name}: Spielplan kommt von OpenLigaDB, übersprungen`);
      continue;
    }
    const list = await fixtureList(st.id, from, to);
    if (!list.length) {
      log(`– ${st.name}: keine Spiele`);
      continue;
    }
    const leagueClubs = clubs.filter((c) => c.league_id === leagueId);
    const teams = new Map();
    for (const f of list) for (const t of [f.home, f.away]) teams.set(t.id, t);

    const newClubs = [];
    const links = [];
    const newStadiums = [];
    const teamClub = new Map();
    for (const t of teams.values()) {
      let c = clubByFd.get(t.id);
      if (!c && EXISTING[st.name]) {
        c = matchClub(t.name, leagueClubs);
        if (c) links.push({ id: c.id, fd_team: t.id });
      }
      if (!c || c.id.startsWith("fd-")) {
        let id = c?.id || `fd-${slug(teamName(t.name))}`;
        if (!c && clubIds.has(id)) id = `${id}-${t.id.slice(-6).toLowerCase()}`;
        c = { ...(c || {}), id, name: teamName(t.name), league_id: leagueId, fd_team: t.id, logo_url: null }; // keine Logos von fussball.de (Bildrechte, kein Hotlinking)
        // Spielort einmalig ermitteln (aus einem Heimspiel)
        if (!c.stadium_id && !DRY && venueBudget > 0 && Date.now() < deadline) {
          venueBudget--;
          const home = list.find((f) => f.home.id === t.id && f.url && f.homeGoals != null) || list.find((f) => f.home.id === t.id && f.url);
          const v = home ? await matchVenue(home.url) : null;
          totals.venues++;
          if (v) {
            const pv = parseVenue(v);
            const sid = `fd-${slug(`${pv.name}-${pv.city || ""}`)}`.slice(0, 90);
            if (!stadiumIds.has(sid)) {
              const geo = await geocode(pv.street, pv.plz, pv.city);
              if (geo) {
                newStadiums.push({ id: sid, name: pv.name, city: pv.city, address: pv.address, ...geo });
                stadiumIds.add(sid);
              }
            }
            if (stadiumIds.has(sid)) c.stadium_id = sid;
            if (pv.city) c.city = pv.city;
          }
        }
        newClubs.push({ id: c.id, name: c.name, short_name: null, city: c.city || null, league_id: leagueId, stadium_id: c.stadium_id || null, logo_url: c.logo_url, fd_team: t.id });
        clubIds.add(c.id);
        clubByFd.set(t.id, c);
      }
      teamClub.set(t.id, c);
    }

    const fixtures = list.map((f) => {
      const hc = teamClub.get(f.home.id);
      const ac = teamClub.get(f.away.id);
      return {
        id: `fd:${f.id}`,
        league_id: leagueId,
        season,
        date: f.date,
        time: f.time,
        round: f.round,
        home_club_id: hc?.id ?? null,
        away_club_id: ac?.id ?? null,
        home_name: teamName(f.home.name),
        away_name: teamName(f.away.name),
        home_goals: f.homeGoals,
        away_goals: f.awayGoals,
        stadium_id: hc?.stadium_id ?? null,
        status: f.status,
      };
    });
    const payload = {
      leagues: EXISTING[st.name] ? [] : [{ id: leagueId, name: st.name, level: st.level, region: st.verband || REGION_89[st.name] || null, fd_staffel: st.id }],
      league_links: EXISTING[st.name] ? [{ id: leagueId, fd_staffel: st.id }] : [],
      stadiums: newStadiums,
      clubs: newClubs,
      club_links: links,
      fixtures,
      replace: [{ league_id: leagueId, season }],
    };
    const unmatched = EXISTING[st.name] ? [...teams.values()].filter((t) => !teamClub.get(t.id) || teamClub.get(t.id).id.startsWith("fd-")).map((t) => t.name) : [];
    if (DRY) {
      if (debug) for (const l of links) log(`    ${teams.get(l.fd_team).name} → ${l.id}`);
      log(`✓ ${st.name} (${leagueId}): ${fixtures.length} Spiele, ${teams.size} Teams, ${newClubs.length} neue Vereine, ${newStadiums.length} neue Spielorte${unmatched.length ? `, nicht zugeordnet: ${unmatched.join(", ")}` : ""}`);
      continue;
    }
    const r = await rpc(URL_, KEY, SECRET, payload);
    for (const k of Object.keys(r)) totals[k] = (totals[k] || 0) + r[k];
    log(`✓ ${st.name}: ${JSON.stringify(r)}${unmatched.length ? ` · neu angelegt: ${unmatched.join(", ")}` : ""}`);
  }
  log(`Fertig in ${Math.round((Date.now() - t0) / 1000)} s ${JSON.stringify(totals)}`);
  return totals;
}
