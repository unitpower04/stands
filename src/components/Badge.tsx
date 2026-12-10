import { useId } from "react";
import type { BadgeIcon, Tier } from "../lib/achievements";

/** Farben je Stufe: Bronze, Silber, Gold, Platin, Diamant (hell → dunkel für den Verlauf) */
const TIERS: { a: string; b: string; rim: string; ink: string }[] = [
  { a: "#f0b27a", b: "#a0522d", rim: "#6e3416", ink: "#3b1a08" },
  { a: "#f4f6f8", b: "#9aa4ae", rim: "#5d6670", ink: "#2b3138" },
  { a: "#ffe680", b: "#d49b00", rim: "#8a6100", ink: "#4a3300" },
  { a: "#d8fbff", b: "#5fb7c9", rim: "#2c6d7c", ink: "#0f3640" },
  { a: "#f2d9ff", b: "#8a5cf6", rim: "#4b2a9e", ink: "#ffffff" },
];

/** Symbole (24er-Raster, Linien) */
const ICONS: Record<BadgeIcon, string> = {
  ball: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4.5 3.4 2.5-1.3 4h-4.2l-1.3-4L12 7.5ZM12 3v4.5m3.4 2.5 4.9-1.6m-6.2 5.6 2.9 4m-7.2-4-2.9 4m1.6-8-4.9-1.6",
  stadium: "M3 9c0-1.7 4-3 9-3s9 1.3 9 3v6c0 1.7-4 3-9 3s-9-1.3-9-3V9Zm0 0c0 1.7 4 3 9 3s9-1.3 9-3M7 11.5v5m10-5v5M12 12v6",
  pin: "M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21Zm0-9a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z",
  trophy: "M8 4h8v5a4 4 0 0 1-8 0V4Zm0 2H5a3 3 0 0 0 3 4m8-4h3a3 3 0 0 1-3 4m-4 3v4m-4 4h8m-6-4h4",
  flame: "M12 21a6 6 0 0 0 6-6c0-4-3-6-4-10-1 2-2 3-3.5 3.5C9 7 9 5 9 4c-2 2-3 5-3 8v3a6 6 0 0 0 6 6Zm0 0a2.5 2.5 0 0 0 2.5-2.5c0-1.6-1.5-2.5-2.5-4-1 1.5-2.5 2.4-2.5 4A2.5 2.5 0 0 0 12 21Z",
  crown: "M4 17h16M4 17 3 7l5 4 4-6 4 6 5-4-1 10",
  moon: "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5ZM17 3v3m-1.5-1.5h3",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-13v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4",
  snow: "M12 2v20M3.3 7l17.4 10M3.3 17 20.7 7M9 4l3 2 3-2M9 20l3-2 3 2",
  calendar: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm3 8h2m4 0h2m-8 4h2m4 0h2",
  route: "M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7",
  flag: "M5 21V4m0 0h11l-2 4 2 4H5",
  shield: "M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3Zm0 4v10m-4-6h8",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-4a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-4a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7l1-8Z",
  zero: "M12 4c3 0 5 3.6 5 8s-2 8-5 8-5-3.6-5-8 2-8 5-8Z",
  heart: "M12 20s-8-4.6-8-10.5A4.5 4.5 0 0 1 12 6.6a4.5 4.5 0 0 1 8 2.9C20 15.4 12 20 12 20Z",
  city: "M3 21h18M5 21V9l5-3v15m0 0V3l9 4v14M13 9h3m-3 4h3m-3 4h3M7 12h1m-1 4h1",
  layers: "m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5",
  grass: "M3 20h18M6 20c0-4-2-6-3-7 2 0 4 2 4 4 0-5 1-9 3-11 0 4 1 7 2 9 1-3 3-5 5-6-1 3-1 7 0 11",
  users: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1m17 0v-1a4 4 0 0 0-3-3.9M13 4.1a4 4 0 0 1 0 7.8M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3 2",
  star: "m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9L12 3Z",
  gift: "M4 11h16v9H4v-9Zm-1-4h18v4H3V7Zm9 0v13M12 7S10.5 3 8 3.5 7.5 7 12 7Zm0 0s1.5-4 4-3.5S16.5 7 12 7Z",
};

/**
 * Abzeichen: Medaille mit Band, Farbe nach Stufe, Symbol nach Erfolg. Höhere Stufen bekommen Strahlen bzw. Edelstein-Facetten.
 * Gesperrt: grau mit Schloss-Opazität.
 */
export function Badge({ icon, tier, locked = false, size = 64, label }: { icon: BadgeIcon; tier: Tier; locked?: boolean; size?: number; label?: string }) {
  const uid = useId().replace(/:/g, "");
  const t = TIERS[tier];
  const g = `bg${uid}`;
  const shine = `sh${uid}`;
  const a = locked ? "#4a525c" : t.a;
  const b = locked ? "#2a313a" : t.b;
  const rim = locked ? "#1e242b" : t.rim;
  const ink = locked ? "#8b929b" : t.ink;
  // Medaille: Wappenform für Bronze/Silber, Sechseck für Gold, Stern-Rosette ab Platin
  const body =
    tier >= 3
      ? "M32 4l6.5 5.2 8.3-.9 2.9 7.8 7.8 2.9-.9 8.3L61.8 34l-5.2 6.5.9 8.3-7.8 2.9-2.9 7.8-8.3-.9L32 63.8l-6.5-5.2-8.3.9-2.9-7.8-7.8-2.9.9-8.3L2.2 34l5.2-6.5-.9-8.3 7.8-2.9 2.9-7.8 8.3.9L32 4Z"
      : tier === 2
        ? "M32 4 56 17.5v29L32 60 8 46.5v-29L32 4Z"
        : "M32 4 54 11v19c0 15-9.5 25-22 30C19.5 55 10 45 10 30V11L32 4Z";
  return (
    <svg width={size} height={size} viewBox="0 0 64 68" role="img" aria-label={label} className={locked ? "opacity-70" : ""}>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
        <linearGradient id={shine} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* Bänder */}
      {!locked && (
        <g opacity="0.95">
          <path d="M20 50 14 66l7-3 4 5 5-14Z" fill={rim} />
          <path d="M44 50l6 16-7-3-4 5-5-14Z" fill={rim} />
        </g>
      )}
      <path d={body} fill={`url(#${g})`} stroke={rim} strokeWidth="2.5" strokeLinejoin="round" />
      {/* innerer Ring */}
      <circle cx="32" cy="33" r="17" fill="none" stroke={ink} strokeOpacity="0.25" strokeWidth="1.5" />
      <path d={body} fill={`url(#${shine})`} />
      <g transform="translate(20 21)" fill="none" stroke={ink} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d={ICONS[icon]} />
      </g>
      {tier === 4 && !locked && (
        <g fill="#fff">
          <path d="M50 6l1.2 2.8L54 10l-2.8 1.2L50 14l-1.2-2.8L46 10l2.8-1.2Z" />
          <path d="M12 46l.9 2.1 2.1.9-2.1.9L12 52l-.9-2.1L9 49l2.1-.9Z" />
        </g>
      )}
    </svg>
  );
}
