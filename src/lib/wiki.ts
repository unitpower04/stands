// Öffentliche Infos und frei lizenzierte Bilder von Wikipedia / Wikimedia Commons (CORS mit origin=*)

export interface WikiSummary {
  extract: string;
  url: string;
}
export interface CommonsImage {
  title: string;
  thumb: string;
  page: string;
  author: string;
  license: string;
  licenseUrl: string | null;
}

const cache = new Map<string, Promise<unknown>>();
function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  if (!cache.has(key)) {
    const p = fn();
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return cache.get(key) as Promise<T>;
}

export function wikiSummary(title: string): Promise<WikiSummary | null> {
  return cached(`sum:${title}`, async () => {
    const res = await fetch(`https://de.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, "_"))}`);
    if (!res.ok) return null;
    const j = await res.json();
    return { extract: j.extract as string, url: j.content_urls?.desktop?.page as string };
  });
}

const strip = (html: string) => {
  const d = document.createElement("div");
  d.innerHTML = html;
  return (d.textContent || "").replace(/\s+/g, " ").trim();
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toImages(pages: Record<string, any> | undefined): CommonsImage[] {
  if (!pages) return [];
  return Object.values(pages)
    .filter((p) => p.imageinfo?.[0] && /^image\/(jpeg|png|webp)$/.test(p.imageinfo[0].mime))
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((p) => {
      const ii = p.imageinfo[0];
      const md = ii.extmetadata || {};
      return {
        title: (p.title as string).replace(/^File:|^Datei:/, "").replace(/\.[a-z]+$/i, ""),
        thumb: ii.thumburl || ii.url,
        page: ii.descriptionurl,
        author: md.Artist ? strip(md.Artist.value).slice(0, 80) : "unbekannt",
        license: md.LicenseShortName?.value || "siehe Quelle",
        licenseUrl: md.LicenseUrl?.value || null,
      };
    });
}

async function commonsQuery(params: Record<string, string>) {
  const q = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    prop: "imageinfo",
    iiprop: "url|extmetadata|mime",
    iiurlwidth: "960",
    ...params,
  });
  const res = await fetch(`https://commons.wikimedia.org/w/api.php?${q}`);
  if (!res.ok) return [];
  const j = await res.json();
  return toImages(j.query?.pages);
}

/** Hauptbild + bis zu `limit` Bilder aus der Commons-Kategorie */
export function stadiumImages(mainFile: string | null, category: string | null, limit = 12): Promise<CommonsImage[]> {
  return cached(`img:${mainFile}:${category}`, async () => {
    const [main, cat] = await Promise.all([
      mainFile ? commonsQuery({ titles: `File:${mainFile}` }) : Promise.resolve([]),
      category
        ? commonsQuery({ generator: "categorymembers", gcmtitle: `Category:${category}`, gcmtype: "file", gcmlimit: String(limit + 8) })
        : Promise.resolve([]),
    ]);
    const seen = new Set<string>();
    return [...main, ...cat].filter((i) => (seen.has(i.page) ? false : (seen.add(i.page), true))).slice(0, limit);
  });
}

/** Fotos in der Nähe eines Spielorts (für Sportplätze ohne eigene Commons-Kategorie) */
export function nearbyImages(lat: number, lng: number, radius = 250, limit = 8): Promise<CommonsImage[]> {
  return cached(`geo:${lat.toFixed(4)}:${lng.toFixed(4)}`, () =>
    commonsQuery({ generator: "geosearch", ggscoord: `${lat}|${lng}`, ggsradius: String(radius), ggsnamespace: "6", ggslimit: String(limit) }),
  );
}
