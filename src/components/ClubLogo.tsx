import { useState } from "react";
import { isLight } from "../lib/format";

/**
 * Originale von Wikimedia (teils große SVGs) als kleines Vorschaubild laden: schneller und weniger Daten.
 * Wikimedia erzeugt nur Standardbreiten (u. a. 60, 120, 250).
 */
export function logoThumb(url: string, w = 120) {
  const m = url.match(/^https?:\/\/upload\.wikimedia\.org\/wikipedia\/([a-z]+)\/([0-9a-f])\/([0-9a-f]{2})\/([^?#]+)/);
  if (!m) return url.replace(/^http:/, "https:");
  const [, wiki, a, b, file] = m;
  return `https://upload.wikimedia.org/wikipedia/${wiki}/thumb/${a}/${b}/${file}/${w}px-${file}${/\.(svg|tiff?)$/i.test(file) ? ".png" : ""}`;
}

/** Vereinslogo mit Fallback (Kürzel auf Vereinsfarbe) */
export function ClubLogo({ name, url, color, size = 28 }: { name: string; url?: string | null; color?: string | null; size?: number }) {
  // 0 = Vorschaubild, 1 = Original (kleine Rastergrafiken gibt es nicht als 120px-Vorschau), 2 = Kürzel
  const [stage, setStage] = useState(0);
  if (url && stage < 2) {
    const src = stage === 0 ? logoThumb(url) : url;
    return <img key={src} src={src} alt="" width={size} height={size} loading="lazy" onError={() => setStage((s) => (s === 0 && src !== url ? 1 : 2))} className="shrink-0 object-contain" style={{ width: size, height: size }} />;
  }
  const initials = name
    .replace(/^(1\.|FC|SV|SC|VfB|VfL|TSG|FSV|RB|Borussia|Bayer|Eintracht|TSV|SpVgg)\s+/g, "")
    .slice(0, 3)
    .toUpperCase();
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full text-[10px] font-bold"
      style={{ width: size, height: size, background: color || "#253140", color: isLight(color) ? "#111" : "#fff" }}
    >
      {initials}
    </span>
  );
}
