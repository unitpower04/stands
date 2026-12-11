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

/** Vereinsfarben-Paare für Platzhalter-Wappen (deterministisch aus dem Namen) */
const CREST_COLORS: [string, string][] = [
  ["#c8102e", "#ffffff"], ["#0b3d91", "#ffffff"], ["#1b7f3a", "#ffffff"], ["#111111", "#ffffff"], ["#f2c500", "#111111"],
  ["#5b2a86", "#ffffff"], ["#0a7ea4", "#ffffff"], ["#8b1e2d", "#f2c500"], ["#1f4e2c", "#f2c500"], ["#e35205", "#ffffff"],
  ["#003c71", "#e4002b"], ["#6b7280", "#ffffff"],
];
const CLUB_PREFIX = /^(1\.\s?)?(FC|SV|SC|VfB|VfL|VfR|TSG|FSV|RB|TSV|SpVgg|TuS|SG|SSV|DJK|TV|MTV|ESV|PSV|BSC|FV|SpG|SF|Spfr|Sportfreunde|TuRa|SuS|KSV|ASV|BSV|Eintracht|Borussia|Germania|Fortuna|Viktoria|Union|Bayer)\b\.?\s*/i;

function hashStr(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Platzhalter-Wappen: Schild in (Vereins-)Farben mit Kürzel und Anfangsbuchstaben des Ortes */
export function CrestPlaceholder({ name, color, size = 28 }: { name: string; color?: string | null; size?: number }) {
  const m = name.match(CLUB_PREFIX);
  const prefix = (m?.[2] || "").toUpperCase().slice(0, 4);
  const rest = name.replace(CLUB_PREFIX, "").replace(/^(von|v\.)\s+/i, "").trim();
  const letter = (rest.match(/[A-Za-zÄÖÜäöü]/)?.[0] || name[0] || "?").toUpperCase();
  const [bg0, fg0] = CREST_COLORS[hashStr(name) % CREST_COLORS.length];
  const bg = color || bg0;
  const fg = color ? (isLight(color) ? "#111" : "#fff") : fg0;
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className="shrink-0" aria-hidden>
      <path d="M16 1.5 29 5v10.5C29 23.5 23 28.5 16 30.5 9 28.5 3 23.5 3 15.5V5L16 1.5Z" fill={bg} stroke={fg} strokeOpacity="0.55" strokeWidth="1.5" />
      <path d="M3.8 11h24.4" stroke={fg} strokeOpacity="0.35" strokeWidth="1" />
      {prefix && (
        <text x="16" y="9.4" textAnchor="middle" fontSize={prefix.length > 3 ? 4.6 : 5.6} fontWeight="800" fill={fg} fontFamily="system-ui, sans-serif">
          {prefix}
        </text>
      )}
      <text x="16" y={prefix ? 23.5 : 21.5} textAnchor="middle" fontSize={prefix ? 12 : 14} fontWeight="900" fill={fg} fontFamily="system-ui, sans-serif">
        {letter}
      </text>
    </svg>
  );
}

/** Vereinslogo mit Fallback (Platzhalter-Wappen) */
export function ClubLogo({ name, url, color, size = 28 }: { name: string; url?: string | null; color?: string | null; size?: number }) {
  // 0 = Vorschaubild, 1 = Original (kleine Rastergrafiken gibt es nicht als 120px-Vorschau), 2 = Platzhalter
  const [stage, setStage] = useState(0);
  if (url && stage < 2) {
    const src = stage === 0 ? logoThumb(url) : url;
    return <img key={src} src={src} alt="" width={size} height={size} loading="lazy" onError={() => setStage((s) => (s === 0 && src !== url ? 1 : 2))} className="shrink-0 object-contain" style={{ width: size, height: size }} />;
  }
  return <CrestPlaceholder name={name} color={color} size={size} />;
}
