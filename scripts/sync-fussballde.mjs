// Nächtlicher Abgleich: Spielpläne von fussball.de (Regionalliga + Oberliga) → Supabase (Tabelle fixtures).
// Läuft auf dem Server (Supabase Edge Function "sync-fixtures", täglich per pg_cron), nie auf den Handys.
// Die App liest nur aus Supabase. Dieses Skript ist dieselbe Logik zum manuellen Starten:
//
//   npm run sync:fd                 (braucht IMPORT_SECRET in .env.local)
//   npm run sync:fd -- --dry        (nur abrufen und zählen, nichts schreiben)
//   FD_MAX_LEVEL=5                  (tiefste Ebene: 4 Regionalliga, 5 Oberliga, 6 … 9 Bezirksliga)
import { runSync } from "./lib/fd-sync.mjs";

const dry = process.argv.includes("--dry");
const secret = process.env.IMPORT_SECRET;
if (!dry && !secret) {
  console.error("IMPORT_SECRET fehlt");
  process.exit(1);
}
await runSync({
  url: process.env.VITE_SUPABASE_URL || "https://iwjyrsidqyjvxppxznet.supabase.co",
  key: process.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_chwLtMPL-L1iC-PWXEP1Jw_2KdmPlQe",
  secret,
  dry,
  maxLevel: Number(process.env.FD_MAX_LEVEL || 5),
  maxVenues: Number(process.env.FD_MAX_VENUES || 400),
  debug: !!process.env.FD_DEBUG,
});
