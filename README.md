# Stands – Groundhopping-App

Sammle Stadien, trag deine Spiele ein und vergleiche dich mit Freunden.
Satellitenkarte mit 3D-Modellen aller Stadien: **grau** = noch nicht besucht, **in Vereinsfarben** = du warst da.

Stand: Grundlage mit der **1. Bundesliga 2026/27** (18 Stadien). Aufgebaut für weitere Ligen (2.–6. Liga, international).

## Funktionen
- **Karte**: Satellitenbild (Esri World Imagery), rund 130 Stadien (1. Bundesliga bis Regionalliga) als Punkte – je höher die Liga, desto größer aus OpenStreetMap-Gebäudedaten; Tippen fliegt zum Stadion, das Modell „wächst“ auf das echte Stadion.
- **Stadion-Infos**: freie Bilder (Wikimedia Commons, mit Urheber/Lizenz), Fakten (Wikidata), Kurztext (Wikipedia), eigene Besuche.
- **Spiel eintragen**: Saison + Verein wählen (Lieblingsvereine oben), Spiel antippen (Bundesliga ab 1990, 2. Bundesliga ab 1993, 3. Liga ab 2008, DFB-Pokal ab 2015, Regionalligen und Oberligen aktuell), Notiz; oder manuell (Pokal, Testspiel, Amateure …).
- **Meine Spiele**: Kurzstatistik und Liste nach Jahren.
- **Statistik**: eigener Tab mit Nerd-Statistiken (Ergebnisse, Wochentage, Serien, Strecken, Ligen komplett, Bilanz der Lieblingsvereine …).
- **Planen**: kommende Spiele mit „Hinfahren“ markieren; Freunde sehen das (inkl. Notiz) und können sich anschließen.
- **Spiele finden**: Standort oder Adresse, Zeitraum und Umkreis – sortiert nach Liga oder Entfernung.
- **Freunde**: eigener 6-stelliger Code / Link teilen, Anfragen annehmen, Karte und Spiele von Freunden ansehen, Rangliste nach Stadien.
- **Einstellungen**: Profil, Lieblingsvereine, Privatsphäre, App, Konto (Export, Löschen), Datenschutz, Impressum.

## Technik
- Vite + React 19 + TypeScript + Tailwind 4, MapLibre GL 6 (WebGL, `fill-extrusion` für 3D)
- Supabase (Auth, Postgres, RLS) – Projekt `stands` (eu-central-1)
- Reine Browser-App (SPA) → läuft auf Vercel und lässt sich später mit **Capacitor** als iOS-/Android-App verpacken.

## Befehle
| Befehl | Zweck |
|---|---|
| `npm run dev` | Dev-Server |
| `npm run build` / `npm run typecheck` / `npm run lint` | Qualität |
| `npm run data:wikidata -- data/bundesliga.json` | Stadion-Fakten aus Wikidata holen → `data/raw/wikidata-venues.json` |
| `npm run data:build -- data/bundesliga.json` | 3D-Modelle aus OSM bauen → `data/stadiums/<liga>.json` |
| `npm run data:import -- data/bundesliga.json` | Liga, Stadien, Vereine nach Supabase (braucht `IMPORT_SECRET` in `.env.local`; `--sql` gibt SQL aus) |
| `npm run sync:fd` | Amateur-Spielpläne von fussball.de abgleichen (läuft sonst automatisch nachts als Supabase Edge Function; `-- --dry` = nur testen) |
| `npm run fn:copy` | Abgleich-Logik in die Edge Functions `sync-fixtures` und `sync-wiki` (Wappen/Wikipedia) kopieren (vor dem Deploy) |
| `node scripts/build-history.mjs` | Historische Spielpläne (BL 1990–2001, 2. BL 1993–2005) → `public/history/` |

## Deployment (Vercel)
Repo in Vercel importieren – keine Einstellungen nötig (Framework „Vite“ wird erkannt, Supabase-URL und Publishable Key sind in `src/config.ts` hinterlegt). Jeder Push deployt automatisch.

## Datenquellen & Lizenzen
Satellit: Esri World Imagery · 3D-Gebäude: © OpenStreetMap-Mitwirkende (ODbL) · Fakten: Wikidata (CC0) · Texte: Wikipedia (CC BY-SA) · Bilder: Wikimedia Commons (Lizenz je Bild) · Spiele: OpenLigaDB; Regional-/Oberliga: fussball.de (nächtlicher Abgleich, Lizenz angefragt) · Geocoding: Nominatim/OpenStreetMap.
Hinweis: Für einen Store-Release mit vielen Nutzern sollte die Satellitenkarte auf einen Anbieter mit passender Lizenz umgestellt werden (z. B. MapTiler/Mapbox, nur `SAT_TILES` in `src/config.ts` ändern).
