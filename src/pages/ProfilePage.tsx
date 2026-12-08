import { useEffect, useState } from "react";
import { ClubLogo } from "../components/ClubLogo";
import { Icon } from "../components/Icon";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { Club } from "../lib/types";

export default function ProfilePage() {
  const { profile, catalog, favorites, toggleFavorite, refreshProfile, session } = useStore();
  const [name, setName] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => setName(profile?.display_name || ""), [profile?.display_name]);

  async function saveName() {
    if (!profile || !name.trim()) return;
    await supabase.from("profiles").update({ display_name: name.trim().slice(0, 40) }).eq("id", profile.id);
    await refreshProfile();
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  const byLeague = new Map<string, Club[]>();
  for (const c of catalog?.clubs || []) {
    const k = c.league_id || "andere";
    byLeague.set(k, [...(byLeague.get(k) || []), c]);
  }

  return (
    <div className="safe-top mx-auto max-w-xl space-y-6 px-4 pt-4 pb-10">
      <h1 className="text-2xl font-extrabold">Profil</h1>

      <section className="card space-y-3 p-4">
        <div>
          <label className="label" htmlFor="dn">
            Anzeigename
          </label>
          <div className="flex gap-2">
            <input id="dn" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            <button className="btn-ghost" onClick={saveName} disabled={!name.trim() || name === profile?.display_name}>
              {saved ? <Icon name="check" className="h-4 w-4 text-accent" /> : "Speichern"}
            </button>
          </div>
        </div>
        <p className="text-xs text-muted">Angemeldet als {session?.user.email}</p>
      </section>

      <section>
        <h2 className="label flex items-center gap-1.5">
          <Icon name="star" className="h-3.5 w-3.5 text-accent" filled /> Lieblingsvereine
        </h2>
        <p className="mb-3 text-sm text-muted">Stehen beim Eintragen ganz oben – du musst nicht lange suchen.</p>
        {[...byLeague.entries()].map(([lid, clubs]) => (
          <div key={lid} className="mb-4">
            <div className="mb-2 text-xs font-semibold text-muted">{catalog?.leagues.find((l) => l.id === lid)?.name ?? "Weitere"}</div>
            <div className="grid grid-cols-2 gap-2">
              {clubs.map((c) => {
                const on = favorites.includes(c.id);
                return (
                  <button
                    key={c.id}
                    onClick={() => toggleFavorite(c.id)}
                    className={`card flex items-center gap-2.5 px-3 py-2.5 text-left text-sm font-semibold transition ${on ? "border-accent bg-accent/10" : "hover:border-muted"}`}
                  >
                    <ClubLogo name={c.name} url={c.logo_url} color={c.color_primary} size={26} />
                    <span className="min-w-0 flex-1 truncate">{c.short_name || c.name}</span>
                    <Icon name="star" className={`h-4 w-4 shrink-0 ${on ? "text-accent" : "text-line"}`} filled={on} />
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="card p-4 text-xs leading-relaxed text-muted">
        <p className="mb-1 font-semibold text-text">Datenquellen</p>
        Satellitenbilder: Esri World Imagery (Esri, Maxar, Earthstar Geographics). 3D-Stadien aus OpenStreetMap-Gebäudedaten (© OpenStreetMap-Mitwirkende, ODbL).
        Fakten: Wikidata (CC0). Texte: Wikipedia (CC BY-SA). Bilder: Wikimedia Commons (Lizenz und Urheber am Bild). Spieldaten: OpenLigaDB.
      </section>

      <button className="btn-danger w-full" onClick={() => supabase.auth.signOut()}>
        Abmelden
      </button>
    </div>
  );
}
