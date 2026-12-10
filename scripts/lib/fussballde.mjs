// Zugriff auf fussball.de (öffentliche Seiten, keine offizielle Schnittstelle).
// Datum, Uhrzeit und Ergebnisse sind dort mit einer Webfont verschleiert: jede Seite nennt eine Font-ID
// (data-obfuscation), die Glyphen-Namen der Font ("zero", "one", "colon" …) verraten das echte Zeichen.
import opentype from "opentype.js";

const BASE = "https://www.fussball.de";
const UA = "Mozilla/5.0 (compatible; StandsApp/1.0; groundhopping fixtures sync)";
const DELAY = Number(globalThis.process?.env?.FD_DELAY_MS || globalThis.Deno?.env?.get("FD_DELAY_MS") || 700); // Pause zwischen Anfragen (Server schonen)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;

export async function fetchText(path, { tries = 4 } = {}) {
  const url = path.startsWith("http") ? path : BASE + path;
  for (let i = 0; i < tries; i++) {
    const wait = last + DELAY - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "de-DE" }, signal: AbortSignal.timeout(30000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      if (i === tries - 1) throw new Error(`${url}: ${e.message}`);
      await sleep(3000 * (i + 1));
    }
  }
}
export const fetchJson = async (path) => JSON.parse((await fetchText(path)) ?? "null");

// ---------- Font-Entschlüsselung ----------
const NAMES = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  colon: ":", period: ".", comma: ",", hyphen: "-", space: " ", slash: "/", bar: "|",
};
const fonts = new Map();
async function fontMap(id) {
  if (fonts.has(id)) return fonts.get(id);
  const p = (async () => {
    const wait = last + DELAY - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(`${BASE}/export.fontface/-/format/ttf/id/${id}/type/font`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`Font ${id}: HTTP ${res.status}`);
    const font = opentype.parse(await res.arrayBuffer());
    const map = new Map();
    for (let i = 0; i < font.glyphs.length; i++) {
      const g = font.glyphs.get(i);
      if (!g.unicode || !g.name || g.name === ".notdef") continue;
      const ch = NAMES[g.name] ?? (g.name.length === 1 ? g.name : null);
      if (ch != null) for (const u of g.unicodes || [g.unicode]) map.set(u, ch);
    }
    return map;
  })();
  fonts.set(id, p);
  return p;
}

const decodeEntities = (s) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
const stripTags = (s) => decodeEntities(s.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

/** Alle verschleierten <span data-obfuscation="id">…</span> in Klartext umwandeln */
export async function deobfuscate(html) {
  const ids = [...new Set([...html.matchAll(/data-obfuscation="([a-z0-9]+)"/g)].map((m) => m[1]))];
  const maps = new Map(await Promise.all(ids.map(async (id) => [id, await fontMap(id)])));
  return html.replace(/(<span[^>]*data-obfuscation="([a-z0-9]+)"[^>]*>)([^<]*)/g, (_, open, id, text) => {
    const m = maps.get(id);
    const plain = [...decodeEntities(text)].map((c) => m.get(c.codePointAt(0)) ?? (c.codePointAt(0) >= 0xe000 && c.codePointAt(0) <= 0xf8ff ? "" : c)).join("");
    return open.replace(/\sdata-obfuscation="[^"]*"/, "") + plain.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  });
}

// ---------- Wettbewerbe ----------
export async function wamBase() {
  return fetchJson("/wam_base.json");
}
export async function wamKinds(mandant, season) {
  return fetchJson(`/wam_kinds_${mandant}_${season}_1.json`);
}
/** Staffeln einer Spielklasse in einem Gebiet: [{id, name, url}] */
export async function wamCompetitions(mandant, season, teamType, league, area) {
  const d = await fetchJson(`/wam_competitions_${mandant}_${season}_1_${teamType}_${league}_${area}.json`);
  const out = [];
  for (const byArea of Object.values(d || {}))
    for (const comps of Object.values(byArea))
      for (const [k, name] of Object.entries(comps)) {
        const url = k.replace(/^_/, "");
        const id = url.match(/\/staffel\/([A-Z0-9-]+)/)?.[1];
        if (id) out.push({ id, name, url });
      }
  return out;
}

// ---------- Spielplan ----------

/**
 * Alle Spiele einer Staffel in einem Zeitraum.
 * Datum steht nur in der ersten Zeile eines Tages; folgende Zeilen haben nur die Uhrzeit.
 */
export async function fixtureList(staffelId, from, to) {
  const raw = await fetchText(`/ajax.fixturelist/-/staffel/${staffelId}/datum-von/${from}/datum-bis/${to}/max/2000/offset/0`);
  if (!raw) return [];
  const html = await deobfuscate(raw.replace(/\s+/g, " "));
  const body = html.slice(html.indexOf("<tbody"));
  const rows = body.match(/<tr[^>]*>.*?<\/tr>/g) || [];
  const out = [];
  let date = null;
  let round = null;
  for (const r of rows) {
    if (/row-headline/.test(r)) {
      const t = stripTags(r);
      const d = t.match(/(\d{2})\.(\d{2})\.(\d{4})/);
      if (d) date = `${d[3]}-${d[2]}-${d[1]}`;
      const sp = t.match(/(\d+)\.\s*Spieltag/);
      if (sp) round = `${sp[1]}. Spieltag`;
      continue;
    }
    const tds = r.match(/<td[^>]*>.*?<\/td>(?=\s*<td|\s*<\/tr>)/g) || [];
    const dateCell = r.match(/<td class="column-date">(.*?)<\/td>/)?.[1] ?? "";
    const dt = stripTags(dateCell);
    const d = dt.match(/(\d{2})\.(\d{2})\.(\d{2,4})/);
    if (d) date = `${d[3].length === 2 ? "20" + d[3] : d[3]}-${d[2]}-${d[1]}`;
    const time = dt.match(/(\d{2}):(\d{2})/)?.[0] ?? null;
    // Mannschafts-Links fehlen in manchen Verbänden (z. B. Bayern) → dann Name als ID
    const teams = [...r.matchAll(/<a([^>]*class="club-wrapper"[^>]*)>.*?<img src="([^"]*)" alt="([^"]*)"/g)].map((m) => {
      const name = decodeEntities(m[3]).trim();
      const id = m[1].match(/\/team-id\/([A-Z0-9]+)/)?.[1] ?? `n-${name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, "-")}`;
      return { id, logo: m[2].startsWith("//") ? "https:" + m[2] : m[2], name };
    });
    const href = r.match(/href="(https:\/\/www\.fussball\.de\/spiel\/[^"]*\/-\/spiel\/([A-Z0-9]+))"/);
    const matchId = href?.[2] ?? r.match(/\/-\/spiel\/([A-Z0-9]+)/)?.[1];
    if (!matchId || teams.length < 2 || !date) continue;
    const scoreCell = r.match(/<td class="column-score">(.*?)<\/td>/)?.[1] ?? "";
    const sl = scoreCell.match(/score-left[^>]*>([^<]*)/)?.[1]?.trim();
    const sr = scoreCell.match(/score-right[^>]*>([^<]*)/)?.[1]?.trim();
    const info = stripTags(scoreCell);
    const nr = stripTags(tds[0] || "");
    out.push({
      id: matchId,
      url: href?.[1] ?? null,
      date,
      time,
      round: round,
      number: /^\d+$/.test(nr) ? nr : null,
      home: teams[0],
      away: teams[1],
      homeGoals: sl && /^\d+$/.test(sl) ? Number(sl) : null,
      awayGoals: sr && /^\d+$/.test(sr) ? Number(sr) : null,
      status: /abgesagt|ausgefallen|abgebrochen|annulliert|verlegt|nichtantritt/i.test(info) ? info.toLowerCase() : null,
    });
  }
  return out;
}

/**
 * Spielort eines Spiels (z. B. "Kunstrasenplatz, Bezirkssportanlage Nievenheim, Südstr., 41542 Dormagen").
 * fussball.de leitet Spielseiten gelegentlich zufällig auf die Startseite um – dann erneut versuchen.
 */
export async function matchVenue(matchIdOrUrl, { tries = 5 } = {}) {
  const url = matchIdOrUrl.startsWith("http") ? matchIdOrUrl : `/spiel/x/-/spiel/${matchIdOrUrl}`;
  for (let i = 0; i < tries; i++) {
    const html = await fetchText(url);
    if (!html) return null;
    const flat = html.replace(/\s+/g, " ");
    const m = flat.match(/<a href="https:\/\/www\.google\.de\/maps\?q=([^"]*)" class="location"[^>]*>(.*?)<span/);
    if (m) return { label: stripTags(m[2]), query: decodeURIComponent(m[1].replace(/\+/g, " ")) };
    // echte Spielseite ohne Ortsangabe → kein erneuter Versuch
    if (/class="match-stage"/.test(flat)) return null;
    await sleep(1500 * (i + 1));
  }
  return null;
}

export { stripTags };
