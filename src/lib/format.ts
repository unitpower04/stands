export const fmtInt = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString("de-DE"));

export function fmtDate(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" }) {
  if (!iso) return "–";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  return d.toLocaleDateString("de-DE", opts);
}

export function fmtEuro(n: number | null | undefined) {
  if (n == null) return null;
  if (n >= 1e6) return `${(n / 1e6).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Mio. €`;
  return `${n.toLocaleString("de-DE")} €`;
}

export function score(h: number | null, a: number | null) {
  return h == null || a == null ? "–:–" : `${h}:${a}`;
}

/** helle Farbe? (für Text auf Vereinsfarbe) */
export function isLight(hex: string | null | undefined) {
  if (!hex) return false;
  const m = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 160;
}

/** Anstoßzeit "15:30" (ohne Zeit bzw. 00:00 → null) */
export function fmtTime(iso: string | null | undefined) {
  if (!iso || iso.length <= 10) return null;
  // mit Zeitzone (UTC) → deutsche Ortszeit des Stadions; ohne Zone ist es schon Ortszeit
  const t = /Z$|[+-]\d\d:?\d\d$/.test(iso)
    ? new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })
    : iso.slice(11, 16);
  return t === "00:00" ? null : t;
}

export function fmtKm(km: number) {
  return km < 10 ? `${km.toLocaleString("de-DE", { maximumFractionDigits: 1 })} km` : `${Math.round(km).toLocaleString("de-DE")} km`;
}
