// Öffentliche Konfiguration. Der Publishable Key ist für den Browser gedacht (Schutz über RLS).
// Über Umgebungsvariablen (VITE_…) überschreibbar, z. B. für ein Test-Projekt.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "https://iwjyrsidqyjvxppxznet.supabase.co";
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_chwLtMPL-L1iC-PWXEP1Jw_2KdmPlQe";

// Satellitenbild (Esri World Imagery) + Beschriftungen
export const SAT_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}";
export const LABEL_TILES = "https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}";
export const GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

export const OPENLIGADB = "https://api.openligadb.de";

// Betreiber für Impressum und Datenschutzerklärung – BITTE AUSFÜLLEN, bevor die App öffentlich wird
// (Name und ladungsfähige Anschrift sind Pflicht, § 5 DDG; ein Postfach reicht nicht).
export const OPERATOR = {
  name: "", // z. B. "Max Mustermann"
  address: "", // z. B. "Musterstraße 1, 12345 Musterstadt"
  email: "", // Kontakt-E-Mail
};
