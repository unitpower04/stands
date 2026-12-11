import type { ReactNode } from "react";
import { Link } from "react-router";
import { Icon } from "../components/Icon";
import { OPERATOR } from "../config";

// Rechtstexte. Hinweis: Vorlage nach bestem Wissen, keine Rechtsberatung. Betreiberangaben in src/config.ts (OPERATOR).

const operatorMissing = !OPERATOR.name || !OPERATOR.address;

function Operator() {
  if (operatorMissing) return <p className="rounded-lg bg-danger/10 px-3 py-2 text-danger">Betreiberangaben folgen (Name, Anschrift, E-Mail).</p>;
  return (
    <p>
      {OPERATOR.name}
      <br />
      {OPERATOR.address}
      {OPERATOR.email && (
        <>
          <br />
          E-Mail: <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>
        </>
      )}
    </p>
  );
}

export function LegalShell({ title, back = "/einstellungen", children }: { title: string; back?: string; children: ReactNode }) {
  return (
    <div className="safe-top mx-auto max-w-xl px-4 pt-4 pb-16">
      <header className="mb-5 flex items-center gap-3">
        <Link to={back} className="rounded-full bg-panel-2 p-2" aria-label="Zurück">
          <Icon name="back" className="h-5 w-5" />
        </Link>
        <h1 className="text-2xl font-extrabold">{title}</h1>
      </header>
      <div className="legal space-y-4 text-sm leading-relaxed text-text/90">{children}</div>
    </div>
  );
}

export function Impressum({ back }: { back?: string }) {
  return (
    <LegalShell title="Impressum" back={back}>
      <h2>Angaben gemäß § 5 DDG</h2>
      <Operator />
      <h2>Verantwortlich für den Inhalt</h2>
      <p>{operatorMissing ? "siehe oben" : OPERATOR.name}</p>
      <h2>Hinweis</h2>
      <p>
        Stands ist ein privates, nicht kommerzielles Hobbyprojekt. Vereinsnamen und -logos gehören den jeweiligen Vereinen; Spieldaten stammen aus den unter
        „Datenquellen“ genannten offenen Quellen. Für die Richtigkeit von Spielterminen wird keine Gewähr übernommen – bitte vor der Anreise beim Verein prüfen.
      </p>
    </LegalShell>
  );
}

export function Datenschutz({ back }: { back?: string }) {
  return (
    <LegalShell title="Datenschutz" back={back}>
      <p className="text-muted">Stand: Dezember 2026</p>
      <h2>1. Verantwortlicher</h2>
      <Operator />

      <h2>2. Was wir speichern</h2>
      <ul>
        <li>
          <b>Konto:</b> E-Mail-Adresse, Passwort (nur verschlüsselt als Hash), Anzeigename, Freundes-Code.
        </li>
        <li>
          <b>Deine Inhalte:</b> eingetragene Spiele (inkl. Notizen), geplante Spiele, Lieblingsvereine, Freundschaften, Vorschläge für Wappen und Plätze (inkl. hochgeladener Bilder). Übernommene Wappen bleiben auch nach Löschen deines Kontos sichtbar, ohne Bezug zu dir.
        </li>
        <li>
          <b>Technisch:</b> Anmelde-Sitzung, App-Einstellungen und zwischengespeicherte Spielpläne liegen nur lokal auf deinem Gerät (Local Storage). Es gibt keine
          Werbung, kein Tracking und keine Analyse-Tools.
        </li>
      </ul>
      <p>Rechtsgrundlage ist die Erfüllung des Nutzungsvertrags (Art. 6 Abs. 1 lit. b DSGVO). Die Daten werden gespeichert, bis du dein Konto löschst.</p>

      <h2>3. Wer deine Daten sieht</h2>
      <p>
        Nur Freunde, die du bestätigt hast, sehen deinen Anzeigenamen, deine Spiele/Karte und deine geplanten Spiele. Beides kannst du unter Einstellungen →
        Privatsphäre einzeln abschalten. Andere Nutzer sehen nichts von dir, nur wer deinen Code kennt, kann dir eine Anfrage schicken. Ausnahmen: Bei
        einem Spiel bzw. Stadion wird angezeigt, <i>wie viele</i> Nutzer dort waren (nur als Zahl). Selbst eingetragene Spiele (Datum, Paarung, Ergebnis, Platz)
        sind für alle Nutzer sichtbar, ohne deinen Namen. Nur wenn du „Öffentliches Profil“ einschaltest, kann dein Anzeigename bei „Meiste Besuche“ oder
        „Längste Serie“ eines Stadions erscheinen.
      </p>

      <h2>4. Standort</h2>
      <p>
        Bei „Spiele finden“ kannst du deinen Standort freigeben. Er wird nur auf deinem Gerät zur Entfernungsberechnung genutzt und nicht gespeichert oder
        übertragen. Gibst du eine Adresse ein, wird der Suchtext an den Adressdienst Photon (komoot GmbH, Deutschland) gesendet.
      </p>

      <h2>5. Dienstleister und externe Inhalte</h2>
      <ul>
        <li>
          <b>Supabase</b> (Datenbank und Anmeldung, Server in Frankfurt am Main, EU) – Auftragsverarbeitung.
        </li>
        <li>
          <b>Vercel</b> (Auslieferung der Web-App, USA; EU-Standardvertragsklauseln / Data Privacy Framework) – verarbeitet beim Aufruf die IP-Adresse.
        </li>
        <li>
          Beim Anzeigen werden Inhalte direkt von diesen Anbietern geladen, die dabei deine IP-Adresse erhalten: <b>Esri</b> (Satellitenbilder, USA),{" "}
          <b>OpenFreeMap</b> (Schriften der Karte), <b>OpenLigaDB</b> (Spielpläne, Deutschland), <b>Wikimedia</b> (Bilder und Texte, USA), <b>Photon/komoot</b>{" "}
          (Adresssuche, Deutschland).
        </li>
      </ul>
      <p>Rechtsgrundlage für das Laden dieser Inhalte ist unser berechtigtes Interesse an einer funktionierenden Karte und aktuellen Spielplänen (Art. 6 Abs. 1 lit. f DSGVO).</p>

      <h2>6. Deine Rechte</h2>
      <p>
        Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Widerspruch (Art. 15–21 DSGVO). Vieles geht
        direkt in der App: Einstellungen → Konto → <b>Daten exportieren</b> bzw. <b>Konto löschen</b> (löscht alle deine Daten sofort und endgültig). Außerdem kannst
        du dich bei einer Datenschutz-Aufsichtsbehörde beschweren.
      </p>
    </LegalShell>
  );
}

export function Quellen({ back }: { back?: string }) {
  return (
    <LegalShell title="Datenquellen" back={back}>
      <ul>
        <li>Satellitenbilder: Esri World Imagery (Esri, Maxar, Earthstar Geographics).</li>
        <li>Stadionlagen: OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL).</li>
        <li>Stadion-Fakten: Wikidata (CC0). Texte: Wikipedia (CC BY-SA). Bilder: Wikimedia Commons (Lizenz und Urheber am Bild). Vereinswappen kleinerer Vereine: Wikidata/Wikimedia Commons bzw. Wikipedia.</li>
        <li>Vereinswappen kleinerer Vereine von Nutzern: hochgeladen von Nutzern der App, die bestätigen, dass sie das Bild teilen dürfen; Prüfung vor der Übernahme. Rechteinhaber können die Entfernung verlangen (Kontakt im Impressum). Ohne Wappen zeigt die App ein selbst erzeugtes Platzhalter-Wappen.</li>
        <li>Spielpläne und Ergebnisse: OpenLigaDB (Community-Projekt). Alle übrigen Spiele tragen Nutzerinnen und Nutzer selbst ein.</li>
        <li>Verzeichnis der Vereine und Sportplätze: Wikidata (CC0) und OpenStreetMap (© OpenStreetMap-Mitwirkende, Open Database License ODbL 1.0, openstreetmap.org/copyright). Die abgeleitete Datenbank steht ebenfalls unter der ODbL.</li>
        <li>Lage der Amateur-Sportplätze: © OpenStreetMap-Mitwirkende (Nominatim, ODbL).</li>
        <li>Bundesliga 1990–2001: footballcsv/openfootball (CC0). 2. Bundesliga 1993–2005: football-data.co.uk.</li>
        <li>Adresssuche: Photon (komoot) auf Basis von OpenStreetMap.</li>
      </ul>
    </LegalShell>
  );
}
