# Stands – Projektregeln

Groundhopping-App: Spiele eintragen, Stadien auf einer Satellitenkarte sammeln (3D, grau → Vereinsfarben), Freunde. Sprache von UI und Doku: Deutsch.
Vite + React 19 + TypeScript + Tailwind 4 + MapLibre GL 6, Supabase (Projekt `stands`, ref `iwjyrsidqyjvxppxznet`). Reine SPA, später Capacitor (iOS/Android) – **keine Server-Features** (kein SSR, keine API-Routen) einbauen.

## Befehle
siehe README (`dev`, `build`, `typecheck`, `lint`, `data:wikidata`, `data:build`, `data:import`).
Daten-Skripte in der Sandbox mit `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` ausführen.

## Architektur
- `src/lib/store.tsx` – Session, Katalog (Ligen/Stadien/Vereine), Profil, Favoriten, eigene Besuche.
- `src/components/StadiumMap.tsx` – Karte: Esri-Satellit, Punkte (niedriger Zoom), `fill-extrusion`-Modelle ab Zoom 12, Flug + „Aufbau“-Animation.
- `src/components/StadiumSheet.tsx` – Stadion-Infos (Commons-Bilder, Wikipedia, Fakten, Besuche).
- `src/lib/openligadb.ts` – Spiele je Liga/Saison (ab 2002), Cache; `src/lib/wiki.ts` – Wikipedia/Commons.
- Seiten: `MapPage`, `AddVisitPage` (Verein → alle Wettbewerbe der Saison: bl1, bl2, bl3, DFB-Pokal; „+“ speichert sofort, Toast mit Rückgängig/Zur Karte; manuell), `VisitsPage`, `FriendsPage`, `FriendPage`, `ProfilePage`, `AuthPage`.

## Daten-Pipeline (neue Liga/Stadien)
1. `data/<liga>.json` anlegen (vorhanden: `bundesliga.json`, `2bundesliga.json`) (Format wie `data/bundesliga.json`: Liga + Vereine mit `openligadb_id`, Farben, Stadion-`id` + deutschem Wikipedia-Titel `dewiki`).
2. `npm run data:wikidata -- data/<liga>.json` (WDQS drosselt zeitweise auf 1 Anfrage/min – Skript wartet).
3. `npm run data:build -- data/<liga>.json` → stilisierte Modelle ("Lego-Prinzip", `scripts/lib/designer.mjs`): OSM (Overpass, Cache `data/raw/osm/`) liefert nur Lage, Ausrichtung, Umriss, Höhe; Grundstruktur je Stadion in `data/stadium-designs.json`: meist `shape: "box"` = vier Tribünen mit [Tiefe, Höhe, Dach, Länge], Ecken offen/zu, Flutlichtmasten (`lights`); die größere Tribüne legt der Build per OSM-Tiefe auf die richtige Seite. Runde Schüsseln ohne `shape` (Form `n`, Kuppeldach, Videowürfel, Wall …). Stadien ohne Eintrag bekommen `_default`. Hilfe: `node scripts/analyze-stands.mjs data/stadiums/<liga>.json <id>` zeigt OSM-Gebäude je Seite. Fehlende Fakten per `data/stadium-overrides.json` (lat/lng, name, capacity, opened …).
4. Modelle prüfen (Screenshots: Karte mit `?stadion=<id>` öffnen). `model_source: generated` = Ersatzmodell.
5. `npm run data:import -- data/<liga>.json`.
Modell-Features: `{k: pitch|pitch2|stand|roof|facade|tower|pylon|cube|bank|mast|lamp, h, b}` – Farben (grau / Vereinsfarben) in `StadiumMap.tsx` (Höhe/Basis in m). Stadion-IDs und Vereins-IDs sind stabile Slugs – nie ändern (Besuche verweisen darauf).

## Datenbank (`supabase/migrations`, per Supabase-MCP eingespielt)
- Stammdaten: `leagues`, `stadiums` (inkl. `model` jsonb), `clubs` – öffentlich lesbar, Schreiben nur über `import_catalog(secret, payload)` (Schlüssel in `private.settings`, lokal `.env.local` → `IMPORT_SECRET`).
- Nutzer: `profiles` (friend_code), `favorite_clubs`, `visits`, `friendships`; RLS: eigene Daten + angenommene Freunde lesen (`are_friends`).
- RPCs: `send_friend_request(code)`, `respond_friend_request(other, accept)`, `remove_friend(other)`, `friends_overview()`.
- Registrierung offen; Trigger bestätigt E-Mail automatisch (kein Mailversand) und legt Profil an.

## Konventionen
- Keine Secrets committen (`.env*` ignoriert). Publishable Key in `src/config.ts` ist öffentlich (RLS schützt).
- Mobile first, dunkles Design, Utilities `card btn-primary btn-ghost input label` in `src/index.css`.
- Nach Phasen `PROGRESS.md` aktualisieren, committen, pushen.
