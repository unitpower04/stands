// Wappen, Wikipedia-Artikel und Stadion-Infos für Vereine ohne diese Angaben – aus Wikipedia/Wikidata (freie Inhalte).
// Läuft in der Edge Function "sync-wiki" (Supabase-Server), nie auf den Handys. Jeder Verein wird nur einmal geprüft
// (clubs.wiki_checked); vorhandene Werte werden nie überschrieben (RPC import_wiki).
const UA = "StandsApp/1.0 (groundhopping app; club info sync)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
let errors = 0;
let misses = 0;
let failed = false; // letzte Abfrage fehlgeschlagen → Verein nicht als geprüft markieren, nächster Lauf versucht es erneut

async function api(host, params) {
  for (let i = 0; i < 4; i++) {
    const wait = last + 250 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const qs = new URLSearchParams({ format: "json", formatversion: "2", ...params });
    try {
      const res = await fetch(`https://${host}/w/api.php?${qs}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429 || res.status >= 500) {
        const ra = Number(res.headers.get("retry-after")) || 0;
        throw new Error(`HTTP ${res.status}${ra ? ` retry-after ${ra}` : ""}`);
      }
      if (!res.ok) {
        if (errors++ < 5) console.log(`${host}: HTTP ${res.status}`);
        failed = true;
        return null;
      }
      return await res.json();
    } catch (e) {
      if (errors++ < 5) console.log(`${host}: ${e.message}`);
      await sleep(1500 * (i + 1));
    }
  }
  failed = true;
  return null;
}

const RES = /\s+(II|III|2|3|U\s?2[123])$/i;
const GENERIC = new Set(["fc", "sv", "sc", "tsv", "vfb", "vfl", "fsv", "spvgg", "spvg", "tus", "ssv", "sg", "bsv", "ev", "von", "und", "der", "die", "das", "de", "verein", "fussball", "sport", "sportverein", "sportfreunde", "eintracht", "borussia", "union", "tsg", "vfr", "sf", "fv", "1", "e", "v"]);
const fold = (s) =>
  s
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
const tokens = (name) =>
  fold(name.replace(RES, ""))
    .split(" ")
    .filter((t) => t.length >= 3 && !GENERIC.has(t) && !/^(18|19|20)\d\d$/.test(t) && !/^\d+$/.test(t));

const km = (a, b) => {
  const r = Math.PI / 180;
  const x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r);
  const y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};

/** Wikipedia-Artikel des Vereins suchen; Treffer muss ein Sport-/Fußballverein sein und zum Namen passen */
async function findArticle(name, city) {
  const tk = tokens(name);
  if (!tk.length) return null;
  const s = await api("de.wikipedia.org", { action: "query", list: "search", srsearch: `${name.replace(RES, "")} Fußball`, srlimit: "6", srnamespace: "0" });
  const titles = (s?.query?.search || []).map((h) => h.title).filter((t) => !/^Liste |saison|\d{4}\/\d{2}/i.test(t));
  if (!titles.length) return null;
  const d = await api("de.wikipedia.org", {
    action: "query", prop: "pageprops|pageimages|categories|extracts", ppprop: "wikibase_item", piprop: "name|thumbnail", pithumbsize: "160",
    cllimit: "max", exintro: "1", explaintext: "1", exchars: "500", exlimit: "max", redirects: "1", titles: titles.join("|"),
  });
  const pages = d?.query?.pages || [];
  for (const title of titles) {
    const p = pages.find((x) => x.title === title) || pages.find((x) => (d.query.redirects || []).some((r) => r.from === title && r.to === x.title));
    if (!p || p.missing) continue;
    const cats = (p.categories || []).map((c) => c.title).join(" ");
    if (!/Fußballverein|Sportverein|Fußballclub|Fußballmannschaft/i.test(cats)) continue;
    const hay = ` ${fold(`${p.title} ${p.extract || ""}`)} `;
    const inTitle = tk.some((t) => fold(p.title).includes(t));
    const hits = tk.filter((t) => hay.includes(t)).length;
    if (!inTitle || hits < Math.ceil(tk.length * 0.67)) continue;
    if (city && tk.length === 1 && !hay.includes(fold(city).split(" ")[0])) continue; // "SV Rot-Weiß" o. ä. nur mit passendem Ort
    return { title: p.title, qid: p.pageprops?.wikibase_item || null, pageImage: p.pageimage || null, thumb: p.thumbnail?.source || null };
  }
  if (misses++ < 6) console.log(`kein Artikel: ${name} · Kandidaten: ${titles.slice(0, 3).join(" | ")} · Seiten: ${pages.length}`);
  return null;
}

const fileUrl = (file, w = 120) => `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(file.replace(/ /g, "_"))}?width=${w}`;
const claim = (e, p) => e?.claims?.[p]?.find((c) => c.rank !== "deprecated")?.mainsnak?.datavalue?.value;

/** Wappen + Heimspielstätte aus Wikidata; Wappen sonst aus dem Artikelbild (bei Vereinsartikeln meist das Logo) */
async function details(article) {
  let logo = null;
  let venue = null;
  if (article.qid) {
    const d = await api("www.wikidata.org", { action: "wbgetentities", ids: article.qid, props: "claims" });
    const e = d?.entities?.[article.qid];
    const f = claim(e, "P154");
    if (f) logo = fileUrl(f);
    const v = claim(e, "P115")?.id;
    if (v) venue = v;
  }
  if (!logo && article.thumb && /logo|wappen|emblem|signet|vereinslogo|\.svg/i.test(article.pageImage || "")) logo = article.thumb;
  return { logo, venue };
}

async function venueInfo(qid) {
  const d = await api("www.wikidata.org", { action: "wbgetentities", ids: qid, props: "claims|sitelinks", sitefilter: "dewiki" });
  const e = d?.entities?.[qid];
  if (!e) return null;
  const coord = claim(e, "P625");
  const cap = claim(e, "P1083")?.amount;
  const opened = claim(e, "P1619")?.time?.match(/^\+?(\d{4})/)?.[1];
  return {
    wikidata: qid,
    wikipedia_de: e.sitelinks?.dewiki?.title || null,
    image: claim(e, "P18") || null,
    commons_category: claim(e, "P373") || null,
    capacity: cap ? Math.round(Number(cap)) : null,
    opened: opened ? Number(opened) : null,
    coord: coord ? { lat: coord.latitude, lng: coord.longitude } : null,
  };
}

/**
 * @param {{url:string,key:string,secret:string,timeBudgetMs?:number,limit?:number,log?:Function}} o
 */
export async function runWikiEnrich({ url, key, secret, timeBudgetMs = 100_000, limit = 400, log = console.log }) {
  const deadline = Date.now() + timeBudgetMs;
  const get = async (path) => {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const res = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, Range: `${from}-${from + 999}` } });
      if (!res.ok) throw new Error(`${path}: ${res.status}`);
      const rows = await res.json();
      out.push(...rows);
      if (rows.length < 1000) return out;
    }
  };
  const [clubs, stadiums] = await Promise.all([
    get("clubs?select=id,name,city,logo_url,wikipedia_de,wikidata,stadium_id,wiki_checked&country=eq.DE&active=eq.true&order=id"),
    get("stadiums?select=id,lat,lng,wikipedia_de,image,source"),
  ]);
  const stadiumById = new Map(stadiums.map((s) => [s.id, s]));
  const todo = clubs.filter((c) => !c.wiki_checked && (!c.logo_url || !c.wikipedia_de)).slice(0, limit);
  // Vereine ohne Wappen zuerst; erste Mannschaften vor Reserveteams (die übernehmen deren Ergebnis)
  todo.sort((a, b) => Number(!!a.logo_url) - Number(!!b.logo_url) || Number(RES.test(a.name)) - Number(RES.test(b.name)));
  const byBase = new Map();
  const send = async (payload) => {
    const res = await fetch(`${url}/rest/v1/rpc/import_wiki`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ secret, payload }),
    });
    if (!res.ok) throw new Error(`import_wiki: ${res.status} ${await res.text()}`);
    return res.json();
  };
  let batch = { clubs: [], stadiums: [] };
  const totals = { checked: 0, logos: 0, articles: 0, stadiums: 0, failed: 0, ms: 0 };
  for (const c of todo) {
    if (Date.now() > deadline) break;
    const base = fold(c.name.replace(RES, ""));
    let found = byBase.get(base);
    if (found === undefined) {
      failed = false;
      const art = await findArticle(c.name, c.city);
      found = art ? { ...art, ...(await details(art)) } : null;
      if (failed) {
        totals.failed++;
        continue;
      }
      byBase.set(base, found);
    }
    const row = { id: c.id };
    if (found) {
      row.wikipedia_de = found.title;
      row.wikidata = RES.test(c.name) ? null : found.qid; // Wikidata-Eintrag gehört zur ersten Mannschaft
      if (found.logo) row.logo_url = found.logo;
      // Spielstätte nur für die erste Mannschaft und nur, wenn sie zu unserem Spielort passt (≤ 2 km)
      const st = c.stadium_id ? stadiumById.get(c.stadium_id) : null;
      if (found.venue && st && !st.wikipedia_de && !RES.test(c.name)) {
        const v = await venueInfo(found.venue);
        if (v?.coord && km(v.coord, st) <= 2) {
          const { coord: _c, ...rest } = v;
          batch.stadiums.push({ id: st.id, ...rest });
          st.wikipedia_de = v.wikipedia_de || "x";
          totals.stadiums++;
        }
      }
      if (row.logo_url && !c.logo_url) totals.logos++;
      if (!c.wikipedia_de) totals.articles++;
    }
    batch.clubs.push(row);
    totals.checked++;
    if (batch.clubs.length >= 25) {
      await send(batch);
      batch = { clubs: [], stadiums: [] };
    }
  }
  if (batch.clubs.length) await send(batch);
  totals.ms = Date.now() - deadline + timeBudgetMs;
  log(`Wiki: ${JSON.stringify(totals)} · offen: ${todo.length - totals.checked}`);
  return totals;
}
