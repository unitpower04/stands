# Fortschritt

## Phase 1 – Grundlage (08.12.2026) ✅
- Projekt aufgesetzt (Vite/React/TS/Tailwind/MapLibre), eigenes Supabase-Projekt `stands`, Schema + RLS + RPCs.
- Daten-Pipeline: Wikidata (Fakten) → OSM/Overpass (3D-Modelle) → Import-RPC. 1. Bundesliga 2026/27: 18 Stadien, 18 Vereine.
  - 16 Modelle aus OSM-Gebäudedaten, 2 Ersatzmodelle (WWK-Arena, RheinEnergieStadion – OSM-Daten dort zu grob).
- App: Login/Registrierung, Satellitenkarte mit 3D-Stadien (grau/Vereinsfarben, Flug + Aufbau-Animation), Stadion-Infos (Commons-Bilder, Wikipedia, Fakten),
  Spiel eintragen (OpenLigaDB ab 2002 + manuell), Meine Spiele + Statistik, Freunde (Code/Link, Anfragen, Freundeskarte, Rangliste), Profil + Lieblingsvereine. PWA-Manifest + Icons.
- Getestet: Build/Typecheck, Playwright-Durchlauf (Desktop + iPhone), RLS-Tests (Freund/Fremder/anon), Supabase-Advisor.

## Phase 2 – Feedback-Runde 1 (08.12.2026) ✅
- 3D-Modelle neu: stilisiert nach dem Lego-Prinzip (wenige Bausteine: gestreifter Rasen, Ränge, Fassadenband, Dach) + Erkennungsmerkmale je Stadion
  (`data/stadium-designs.json`: Veltins-Kuppeldach, Allianz-Hülle, gelbe SIP-Pylonen, RES-Ecktürme, Frankfurter Videowürfel, Leipziger Wall, Alte Försterei mit 4 Tribünen …).
  Unbesucht grau, besucht: Vereinsfarbe + weißes Dach.
- Spiel eintragen fürs Nachtragen optimiert: Verein → alle Wettbewerbe (BL, 2. BL, 3. Liga, DFB-Pokal) einer Saison, „+“ speichert sofort ohne Weiterleitung,
  ✓ entfernt wieder, Toast mit „Rückgängig“/„Zur Karte“, Saison per Pfeil wechseln (Verein bleibt).
- 2. Bundesliga 2026/27: 18 Vereine + Stadien.

## Phase 3 – Grundstruktur der Stadien (08.12.2026) ✅
- Modelle zeigen jetzt die echte Grundstruktur statt Einheitsoval: eckig mit vier einzelnen Tribünen (eigene Tiefe/Höhe/Dach), Ecken offen oder geschlossen,
  Flutlichtmasten (z. B. Darmstadt, Millerntor, Bremen, Bremer Brücke, Alte Försterei). Runde Schüsseln nur, wo das Stadion rund ist (Olympiastadion, Allianz, Veltins …).

## Phase 4 – Ligen, Historie, Statistik (09.12.2026) ✅
- Neue Ligen: 3. Liga + alle fünf Regionalligen (Nord, Nordost, West, Südwest, Bayern) mit Vereinen, Farben, Stadien und Modellen (`autoDesign` nach Kapazität).
  Spielpläne: 3. Liga ab 2008, RL Nord/Nordost aktuelle Saison (OpenLigaDB); RL West/Südwest/Bayern nur manuell (keine freie Quelle).
- Historie ab 1990: Bundesliga 1990–2001 (footballcsv, CC0) und 2. Bundesliga 1993–2005 (football-data.co.uk) als statische Dateien; Stadion nach Datum (Parkstadion, Olympiastadion München, Bruchweg, Dreisam, Rosenau …).
- Lieblingsvereine: Suche + Land › Liga › Verein.
- Eigener Statistik-Tab: Ergebnisse, Zeit (Jahr/Wochentag/Monat), Rekorde & Serien, Wege/Extrempunkte, Ligen komplett, Bilanz der Lieblingsvereine, Tops.
- Weserstadion und BayArena als runde Schüsseln mit richtiger Dachform; Weserstadion mit Flutlichtmasten.

## Phase 5 – Planen, Finden, Einstellungen (10.12.2026) ✅
- Karte ohne 3D: Punkte nach Liga (Bundesliga groß … Regionalliga klein, erst beim Reinzoomen), geplante Stadien mit grünem Ring.
- Kommende Spiele: „Vormerken“ beim Eintragen (je Verein oben, vergangene Vormerkungen gestrichelt mit Bestätigen/✕, Zähler am Spiele-Tab), im Stadion-Sheet und in der Suche; Spiele-Tab „Besucht | Geplant“ mit Notiz für Freunde,
  „Freunde unterwegs“ + „Ich auch“, nach dem Spiel „Warst du da?“ → Besuch mit Ergebnis.
- Spiele finden: Standort/Adresse, Zeitraum, Umkreis; Sortierung nach Liga (Standard), Entfernung oder Datum.
- Einstellungen: Profil, Lieblingsvereine, Privatsphäre (Spiele/Pläne für Freunde), App (Umkreis, Zeitraum, Sortierung), Konto (Passwort, Export, Löschen),
  Datenschutz, Impressum (Betreiberangaben fehlen noch → `src/config.ts`), Datenquellen.

## Phase 6 – Amateurligen aus fussball.de (10.12.2026) ✅
- Nächtlicher Abgleich (Supabase Edge Function + pg_cron, zweimal täglich) für Regionalliga West/Südwest/Bayern und alle 14 Oberligen: Spielpläne, Ergebnisse, Vereine, Spielorte (Geocoding OSM).
- App: Eintragen (Chips „RL“/„Oberliga“), Vormerken, Spiele finden, nächste Spiele im Stadion, Karte (Oberliga-Punkte ab mittlerem Zoom) nutzen die neuen Daten.
- Vorbereitet bis Bezirksliga (211 Staffeln): `FD_MAX_LEVEL` anheben, sobald gewünscht/lizenziert.

- Eintragen: Ligen nach Ebene und einzelner Staffel sortiert (Regionalliga Nord … Bayern, Oberligen Nord → Süd).
- Wappen, Vereinsbeschreibung (Wikipedia) und Bilder für kleinere Vereine: täglicher Server-Abgleich `sync-wiki` (Wikipedia/Wikidata), Fotos rund um Sportplätze von Wikimedia Commons.

## Phase 7 – Ganz Deutschland + Community (10.12.2026) ✅
- Recherche: keine kostenlose legale Quelle für Oberliga-Spielpläne; fussball.de-Abgleich abgeschaltet, Bestand eingefroren. Empfehlung: API-Football (Pro ca. 19 $/Monat) oder Lizenz DFB-Medien.
- Katalog aller deutschen Vereine (~2.500 aus Wikidata/OSM) und Sportplätze (~8.700 aktiv), monatlicher Abgleich in der Datenbank; Verschwundenes wird nur ausgeblendet, Besuche bleiben.
- Wappen-Abgleich über Wikipedia (laufend, 10-min-Takt).
- Spiele selbst eintragen, „Ich war auch da“, Vereine/Plätze ergänzen; Besucherzahl je Spiel, Top-Besucher und längste Serie je Stadion (öffentliches Profil).
- Erfolge: ~140 Abzeichen in 8 Kategorien + Liga komplett, Glückwunsch-Animation mit Konfetti, Seite `/erfolge`.

## Phase 8 – Wappen und Plätze für alle Vereine, Nutzer-Vorschläge (11.12.2026) ✅
- Vereinskatalog bis in die Kreisligen: alle Fußballvereine aus Wikidata (+3.900) und Sportplatz-Betreiber aus OSM (laufender Abgleich je Bundesland).
- Heimplätze per Koordinaten verknüpft; Wappen aus Wikipedia und Wikimedia Commons (laufend), sonst Platzhalter-Wappen.
- Nutzer schlagen Wappen, Heimplatz, Name/Ort und Platzkorrekturen vor; Admin übernimmt unter Einstellungen → Vorschläge.
- „Selbst eintragen“ als großer Umschalter auf der Eintragen-Seite; Vereinssuche auf der Karte mit Vereinsseite.

## Offen / nächste Schritte
- Lizenz von DFB-Medien/FuPa klären (Mails vorbereitet); App-Store-Richtlinie 5.2.2 (Inhalte Dritter) vor Store-Release beachten.
- Feedback zur Optik einholen, dann 2. Bundesliga, 3. Liga, Regionalligen (4.), Oberligen (5.), 6. Liga; danach international.
  - Ab 4. Liga liefert OpenLigaDB kaum Daten → Spiele manuell oder andere Quelle; Stadionliste aus Wikidata/OSM.
- 3D-Modelle ggf. später wieder einblenden (Daten liegen in `stadiums.model`).
- Internationale Ligen/Europapokal/Nationalteams: API-Football (Edge Function + Cache) oder football-data.org; Kreisligen bisher nicht abgeglichen.
- 2. Bundesliga 1990–1992 und 3. Liga/DFB-Pokal vor 2008/2015 fehlen noch (Quelle suchen); Amateurspiele erst ab Saison 2026/27.
- Stadien ohne Koordinaten: elm-stadion, manfred-werner-stadion, sportanlage-bandsbusch, sportzentrum-haarwasen-haiger, xaver-bertsch-sportpark.
- Beschriftungen der Karte sind englisch (Esri); ggf. eigene deutsche Labels.
- Passwort vergessen (braucht Mailversand / SMTP), Profilbild, Statistiken (Länderpunkte, Groundhopper-Ranking).
- Capacitor-Projekt für iOS/Android anlegen, sobald das Konzept steht.
