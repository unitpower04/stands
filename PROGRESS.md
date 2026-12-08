# Fortschritt

## Phase 1 – Grundlage (08.12.2026) ✅
- Projekt aufgesetzt (Vite/React/TS/Tailwind/MapLibre), eigenes Supabase-Projekt `stands`, Schema + RLS + RPCs.
- Daten-Pipeline: Wikidata (Fakten) → OSM/Overpass (3D-Modelle) → Import-RPC. 1. Bundesliga 2026/27: 18 Stadien, 18 Vereine.
  - 16 Modelle aus OSM-Gebäudedaten, 2 Ersatzmodelle (WWK-Arena, RheinEnergieStadion – OSM-Daten dort zu grob).
- App: Login/Registrierung, Satellitenkarte mit 3D-Stadien (grau/Vereinsfarben, Flug + Aufbau-Animation), Stadion-Infos (Commons-Bilder, Wikipedia, Fakten),
  Spiel eintragen (OpenLigaDB ab 2002 + manuell), Meine Spiele + Statistik, Freunde (Code/Link, Anfragen, Freundeskarte, Rangliste), Profil + Lieblingsvereine. PWA-Manifest + Icons.
- Getestet: Build/Typecheck, Playwright-Durchlauf (Desktop + iPhone), RLS-Tests (Freund/Fremder/anon), Supabase-Advisor.

## Offen / nächste Schritte
- Feedback zur Optik einholen, dann 2. Bundesliga, 3. Liga, Regionalligen (4.), Oberligen (5.), 6. Liga; danach international.
  - Ab 4. Liga liefert OpenLigaDB kaum Daten → Spiele manuell oder andere Quelle; Stadionliste aus Wikidata/OSM.
- Modelle WWK-Arena und RheinEnergieStadion verbessern (OSM-Daten ergänzen oder eigenes Override-Modell).
- Mehrere Stadien je Verein über die Zeit (z. B. Bayern bis 2005 im Olympiastadion) – Spiel → Stadion nach Datum.
- Beschriftungen der Karte sind englisch (Esri); ggf. eigene deutsche Labels.
- Passwort vergessen (braucht Mailversand / SMTP), Profilbild, Statistiken (Länderpunkte, Groundhopper-Ranking).
- Capacitor-Projekt für iOS/Android anlegen, sobald das Konzept steht.
