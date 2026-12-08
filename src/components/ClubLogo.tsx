import { useState } from "react";
import { isLight } from "../lib/format";

/** Vereinslogo mit Fallback (Kürzel auf Vereinsfarbe) */
export function ClubLogo({ name, url, color, size = 28 }: { name: string; url?: string | null; color?: string | null; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    return <img src={url} alt="" width={size} height={size} loading="lazy" onError={() => setBroken(true)} className="shrink-0 object-contain" style={{ width: size, height: size }} />;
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
