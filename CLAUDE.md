# Stands – Projektregeln

Groundhopping-App: Spiele eintragen, Stadien auf einer Satellitenkarte sammeln (3D, grau → Vereinsfarben), Freunde. Sprache von UI und Doku: Deutsch.
Vite + React 19 + TypeScript + Tailwind 4 + MapLibre GL 6, Supabase (Projekt `stands`, ref `iwjyrsidqyjvxppxznet`). Reine SPA, später Capacitor (iOS/Android) – **keine Server-Features** (kein SSR, keine API-Routen) einbauen.

## Befehle
siehe README (`dev`, `build`, `typecheck`, `lint`, `data:wikidata`, `data:build`, `data:import`, `sync:fd`, `fn:copy`).
Daten-Skripte in der Sandbox mit `NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=/root/.ccr/ca-bundle.crt` ausführen.

## Architektur
- `src/lib/store.tsx` – Session, Katalog (Ligen/Stadien/Vereine), Profil, Favoriten, eigene Besuche.
- `src/components/StadiumMap.tsx` – Karte: Esri-Satellit + Punkte. Punktgröße nach Liga-Ebene (`catalog.stadiumTier`), Regionalliga erst ab Zoom ~6,5, Oberliga (Tier 5, auch frühere Stadien) ab ~8; grau = unbesucht, Vereinsfarbe = besucht, grüner Ring = geplant. **3D-Modelle vorerst ausgeblendet** (Pipeline/`stadiums.model` bleiben, werden nicht mehr geladen).
- `src/lib/fixtures.ts` – alle Wettbewerbe (`COMPS`) zusammen: OpenLigaDB (bl1–3, rln, rlno, dfb) + Datenbank-Tabelle `fixtures` (Codes `rl` = Regionalliga West/Südwest/Bayern, `ol` = Oberligen; Spiel-ID `fd:<id>` als `ext`, Vereine ohne OpenLigaDB-ID bekommen per `clubNum()` eine negative Zahlen-ID), `fixturesBetween` (Zeitraum), `enrich` (Verein/Stadion/Wichtigkeit), `planRow`, `distanceKm`.
- Geplante Spiele: Tabelle `plans`, `components/PlanButton.tsx` („Hinfahren“, „Ich auch“, `FriendsGoing`, `PlanCard`), `components/NextGames.tsx` (Stadion-Sheet). Store: `plans`, `friendPlans`, `settings` (localStorage).
- `src/components/StadiumSheet.tsx` – Stadion-Infos (Commons-Bilder, Wikipedia, Fakten, Besuche).
- `src/lib/openligadb.ts` – Spiele je Liga/Saison, Cache; vor OpenLigaDB-Beginn (`HISTORY_UNTIL`: bl1 ≤ 2001, bl2 ≤ 2005) aus statischen Dateien `public/history/<liga>-<saison>.json` (erzeugt von `scripts/build-history.mjs` aus footballcsv/football-data.co.uk, Namens-Zuordnung `data/history-teams.json`, Kunst-IDs 9000xx für Vereine ohne OpenLigaDB-ID). `src/lib/stats.ts` – alle Statistiken (Seite `StatsPage`, Tab „Statistik“). `src/components/ClubPicker.tsx` – Lieblingsvereine per Suche + Land › Liga › Verein. `src/lib/wiki.ts` – Wikipedia/Commons.
- Seiten: `FinderPage` (`/finden`: Ort per Standort oder Photon-Adresssuche, Zeitraum, Umkreis, Sortierung Liga/Entfernung/Datum – Zustand in der URL), `SettingsPage` (`/einstellungen/:section`: Profil, Vereine, Privatsphäre, App, Konto inkl. Export/Löschen, Datenschutz/Impressum/Quellen aus `LegalPages.tsx`; Betreiberangaben in `src/config.ts` → `OPERATOR`), `MapPage`, `AddVisitPage` (Verein → alle Wettbewerbe der Saison: bl1, bl2, bl3, Regionalliga Nord/Nordost, DFB-Pokal; „+“ speichert sofort, Toast mit Rückgängig/Zur Karte; manuell), `VisitsPage`, `StatsPage`, `FriendsPage`, `FriendPage`, `AuthPage`. `/datenschutz` und `/impressum` sind ohne Login erreichbar.

## Amateur-Spielpläne (fussball.de-Abgleich)
- **Läuft nur auf dem Server**, nie in der App: Edge Function `sync-fixtures` (Supabase), gestartet von pg_cron (`03:17` und `21:17` UTC, Migration `amateur_sync_cron`, Schlüssel aus `private.settings` im Header `x-sync-key`). Die App liest nur `fixtures`.
- Logik in `scripts/lib/`: `fussballde.mjs` (Abruf, Font-Entschlüsselung der verschleierten Zahlen per opentype.js, Spielplan, Spielort), `fd-discover.mjs` (alle Herren-Staffeln je Landesverband, Ebene 4–9, `maxLevel` Standard 5 = bis Oberliga), `fd-sync.mjs` (Vereine zuordnen/anlegen `fd-<slug>`, Spielort einmalig je Verein, Geocoding über Nominatim, Import per `import_fixtures`).
- Änderungen an `scripts/lib/*` → `npm run fn:copy` und Edge Function neu deployen (Supabase-MCP `deploy_edge_function`, `verify_jwt: false`, Dateien aus `supabase/functions/sync-fixtures/` bzw. `sync-wiki/`).
- Manuell: `npm run sync:fd` (`-- --dry` zum Testen, `FD_MAX_LEVEL=7` für tiefere Ligen). Regionalliga Nord/Nordost kommen weiter von OpenLigaDB. Keine Logos von fussball.de übernehmen.
- **Wappen/Beschreibung/Bilder** für Vereine ohne Logo oder Artikel: Edge Function `sync-wiki` (pg_cron täglich `05:37` UTC, Migration `club_wiki_cron`), Logik `scripts/lib/wiki-enrich.mjs`: Wikipedia-Suche → Artikel muss in einer Fußball-/Sportvereins-Kategorie stehen und zum Namen passen; Wappen aus Wikidata P154 (sonst Artikelbild, wenn Logo/Wappen), Heimspielstätte P115 → Stadion-Artikel/Bild/Kapazität (nur ≤ 2 km vom Spielort). Speichern per `import_wiki(secret, payload)` (überschreibt nie), `clubs.wiki_checked` = nur einmal prüfen (zum Wiederholen auf `null` setzen). Reserveteams übernehmen den Hauptverein. Aus der Sandbox sperrt Wikimedia (429) – nur auf dem Server laufen lassen.
- App: Stadion ohne eigenen Artikel zeigt den Artikel des Heimvereins (`clubs.wikipedia_de`) und Commons-Fotos im Umkreis von 250 m (`nearbyImages`). `ClubLogo` lädt Wikimedia-Logos als 120px-Vorschau (`logoThumb`), Fallback Original → Kürzel.
- Eintragen: Ligen-Auswahl nach Ebene (Bundesliga … Oberliga) und darunter je Staffel (`leagueGroup`, Reihenfolge Nord → Süd in `NS_ORDER`, `src/lib/fixtures.ts`).
- **Abgleich ist abgeschaltet** (Cron-Jobs `sync-fixtures`, `sync-fixtures-discover`, `sync-wiki` entfernt): fussball.de-Nutzungsbedingungen verbieten Scraping. Vorhandene RL/OL-Spiele der Saison 2026/27 bleiben stehen (eingefroren). Wieder einschalten nur mit Lizenz (DFB-Medien) oder legaler Quelle (z. B. API-Football) – dann neue Edge Function statt Scraper.

## Katalog aller deutschen Vereine und Sportplätze (Wikidata + OpenStreetMap)
- Läuft komplett in der Datenbank (pg_net + pg_cron; Wikimedia/Overpass drosseln Sandbox und Edge Functions, die DB nicht): `private.catalog_tick()` alle 15 min (Cron `catalog-sync`) startet höchstens alle 30 Tage einen Lauf (`private.catalog_runs`): Wikidata-SPARQL (Vereine P31 Q476028 in DE mit Logo/Artikel/Spielstätte), Overpass (maps.mail.ru) OSM-Vereine (`club=sport` + soccer) und Plätze (Stadien/Sportanlagen/benannte Fußballplätze). `private.catalog_process` legt `osm-…`/`wd-…` an bzw. ordnet zu (Wikidata-ID, Name + Nähe), `private.catalog_cleanup` blendet Bolzplätze/Schulhöfe aus und verknüpft Vereine mit Plätzen.
- **Nie löschen**: Was ein Lauf nicht mehr findet, bekommt `active = false` (Besuche bleiben, Karte zeigt es nur, wenn man dort war). Spalten `source` (null = gepflegt, `fd`, `osm`, `wd`, `user`), `osm_id`, `last_seen`, `created_by`.
- Wappen: `private.logo_tick()` alle 10 min (Cron `logo-sync`) fragt Wikipedia-Seitenbilder in 50er-Paketen ab (nur Logo/Wappen/SVG).
- App: Kern-Katalog (source null/fd) sofort, dann `amateur_catalog()` (kompakt, im localStorage 12 h gecacht) → `catalog.amateur`; Stufe 6 = Amateurplatz (Karte ab Zoom ~10, Suche, Platzwahl).

## Wappen, Heimplätze und Nutzer-Vorschläge (Migrationen 15–19)
- Alle Vereine bis Kreisliga C: Wikidata-Fußballvereine (alle Unterklassen, `private.catalog_extra`, `wd-<qid>`) und OSM-Betreiber von Sportplätzen (`private.ops_jobs`, Cron `ops-sync` alle 5 min, ein Bundesland je Lauf, Server rotieren; `origin = 'ops'`).
- Heimplätze: `catalog_cleanup` (Name/Nähe) + `private.link_by_geo()` (Cron `link-geo` täglich; Koordinaten aus `private.club_geo`, einmalig per SPARQL gefüllt; zweite Mannschaften erben den Platz).
- Wappen: Wikipedia (`logo_tick`) und Wikimedia Commons (`private.commons_logo_tick`, Cron alle 2 min, 3 Abfragen – Commons drosselt parallele Abfragen; Treffer nur mit Vereinskürzel + Ort im Dateinamen). Sonst zeigt `ClubLogo` ein erzeugtes Platzhalter-Wappen (`CrestPlaceholder`).
- Vorschläge: Vereine/Plätze ohne Pflege (source ≠ null) → `ClubSheet`/`GroundSuggest` → `suggest_change(kind, club, stadium, payload, note)` (Wappen-Upload nach Storage `club-logos/requests/<uid>/…`, Rechte-Häkchen). Admin (`profiles.is_admin`, nur per SQL) prüft unter Einstellungen → Vorschläge (`ReviewPage`, `review_change`); übernommene Daten bekommen `source = 'user'` und werden vom Abgleich nicht überschrieben. Übernommene Wappen kann nur der Admin löschen.
- Eintragen: großer Umschalter `EntryTabs` „Aus Spielplan“ / „Selbst eintragen (bis Kreisliga C)“. Amateur-Katalog-Cache in der App: 12 h.

## Community: selbst eingetragene Spiele, Statistik, Erfolge (Migration `community`)
- Alles ohne Spielplan trägt man selbst ein (`components/ManualForm.tsx`): `create_match(...)` legt `community_matches` an oder gibt die vorhandene Paarung des Tages zurück (Dubletten-Index Datum + Namen); Besuch mit `external_id = 'um:<id>'`, `source = 'community'`. Andere: „Ich war auch da“ (gleicher Besuch). Korrekturen des Erstellers wandern per Trigger in alle Besuche. Unbekannte Vereine/Plätze: `add_club`, `add_ground` (Standort nötig, Limits je Tag), `source = 'user'`. Heimverein ohne Platz übernimmt den Platz des Spiels.
- Zahlen: `attendance(ext[])` (wie viele waren bei Spielen, anonym), `ground_stats(stadium, ext)` (Besucher, meiste Besuche, längste Serie = Spielzeiten in Folge; Namen nur bei `profiles.public_profile`). Anzeige in `GroundCommunity.tsx` im Stadion-Blatt (`?stadion=…&spiel=…`).
- Erfolge: Definitionen in `src/lib/achievements.ts` (Familien mit Stufen Bronze…Diamant + „Liga komplett“ je Liga), Abzeichen `components/Badge.tsx` (SVG), Seite `/erfolge`, `AchievementWatcher` (in `Layout`) speichert neue Schlüssel in `achievements` und zeigt die Glückwunsch-Animation (mehr als 3 → Zusammenfassung). Einmal erreicht bleibt erreicht.

## Daten-Pipeline (neue Liga/Stadien)
1. `data/<liga>.json` anlegen (vorhanden: `bundesliga`, `2bundesliga`, `3liga`, `rl-nord`, `rl-nordost`, `rl-west`, `rl-suedwest`, `rl-bayern`) (Format wie `data/bundesliga.json`: Liga + Vereine mit `openligadb_id`, Farben, Stadion-`id` + deutschem Wikipedia-Titel `dewiki`).
2. `npm run data:wikidata -- data/<liga>.json` (WDQS drosselt zeitweise auf 1 Anfrage/min – Skript wartet).
3. `npm run data:build -- data/<liga>.json` → stilisierte Modelle ("Lego-Prinzip", `scripts/lib/designer.mjs`): OSM (Overpass, Cache `data/raw/osm/`) liefert nur Lage, Ausrichtung, Umriss, Höhe; Grundstruktur je Stadion in `data/stadium-designs.json`: meist `shape: "box"` = vier Tribünen mit [Tiefe, Höhe, Dach, Länge], Ecken offen/zu, Flutlichtmasten (`lights`); die größere Tribüne legt der Build per OSM-Tiefe auf die richtige Seite. Runde Schüsseln ohne `shape` (Form `n`, Kuppeldach, Videowürfel, Wall …). Stadien ohne Eintrag bekommen `autoDesign(Kapazität)` (Box, Größe/Flutlicht nach Kapazität). Overpass ist langsam (504): bei Ausfall wird ohne OSM gebaut; OSM-Cache vorab füllen spart Zeit. Hilfe: `node scripts/analyze-stands.mjs data/stadiums/<liga>.json <id>` zeigt OSM-Gebäude je Seite. Fehlende Fakten per `data/stadium-overrides.json` (lat/lng, name, capacity, opened …).
4. Modelle prüfen (Screenshots: Karte mit `?stadion=<id>` öffnen). `model_source: generated` = Ersatzmodell.
5. `npm run data:import -- data/<liga>.json`.
Modell-Features: `{k: pitch|pitch2|stand|roof|facade|tower|pylon|cube|bank|mast|lamp, h, b}` – Farben (grau / Vereinsfarben) in `StadiumMap.tsx` (Höhe/Basis in m). Frühere Stadien eines Vereins: `stadium_history: [{stadium_id, until}]` am Verein + Stadion in `extra_stadiums` (Flag `historic`); `stadiumIdFor(club, datum)` wählt das Stadion. Stadion-IDs und Vereins-IDs sind stabile Slugs – nie ändern (Besuche verweisen darauf).

## Datenbank (`supabase/migrations`, per Supabase-MCP eingespielt)
- Stammdaten: `leagues`, `stadiums` (inkl. `model` jsonb), `clubs` – öffentlich lesbar, Schreiben nur über `import_catalog(secret, payload)` (Schlüssel in `private.settings`, lokal `.env.local` → `IMPORT_SECRET`).
- Nutzer: `profiles` (friend_code), `favorite_clubs`, `visits`, `friendships`; RLS: eigene Daten + angenommene Freunde lesen (`are_friends`).
- `fixtures` (Amateur-Spielpläne aus dem Abgleich, öffentlich lesbar; `import_fixtures(secret, payload)`, `fixtures_near(p_lat, p_lng, p_km, d_from, d_to)`), Zusatzspalten `leagues.region/fd_staffel`, `clubs.fd_team`, `stadiums.source` (`fd` = aus dem Abgleich, wird überschrieben; kuratierte Stadien nie).
- `plans` (geplante Spiele, Notiz für Freunde). Privatsphäre: `profiles.share_visits` / `share_plans`, geprüft in `can_see(owner, kind)` (RLS von visits/plans).
- RPCs: `send_friend_request(code)`, `respond_friend_request(other, accept)`, `remove_friend(other)`, `friends_overview()`, `delete_my_account()`.
- Registrierung offen; Trigger bestätigt E-Mail automatisch (kein Mailversand) und legt Profil an.

## Konventionen
- Keine Secrets committen (`.env*` ignoriert). Publishable Key in `src/config.ts` ist öffentlich (RLS schützt).
- Mobile first, dunkles Design, Utilities `card btn-primary btn-ghost input label` in `src/index.css`.
- Nach Phasen `PROGRESS.md` aktualisieren, committen, pushen.
