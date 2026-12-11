import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router";
import { ClubPicker } from "../components/ClubPicker";
import { Icon, type IconName } from "../components/Icon";
import { useStore, type Settings } from "../lib/store";
import { supabase } from "../lib/supabase";
import { Datenschutz, Impressum, LegalShell, Quellen } from "./LegalPages";
import { Avatar } from "./FriendsPage";
import ReviewPage from "./ReviewPage";

const SECTIONS: { id: string; label: string; icon: IconName; group: string }[] = [
  { id: "profil", label: "Profil", icon: "user", group: "Du" },
  { id: "vereine", label: "Lieblingsvereine", icon: "star", group: "Du" },
  { id: "privatsphaere", label: "Privatsphäre", icon: "lock", group: "Du" },
  { id: "vorschlaege", label: "Vorschläge (Wappen & Plätze)", icon: "star", group: "Du" },
  { id: "app", label: "App", icon: "sliders", group: "Einstellungen" },
  { id: "konto", label: "Konto", icon: "gear", group: "Einstellungen" },
  { id: "datenschutz", label: "Datenschutz", icon: "doc", group: "Rechtliches" },
  { id: "impressum", label: "Impressum", icon: "doc", group: "Rechtliches" },
  { id: "quellen", label: "Datenquellen", icon: "doc", group: "Rechtliches" },
];

export default function SettingsPage() {
  const { section } = useParams();
  const { profile, session, favorites } = useStore();
  const [pendingCount, setPendingCount] = useState(0);
  useEffect(() => {
    if (!profile?.is_admin) return;
    supabase
      .from("change_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .then(({ count }) => setPendingCount(count || 0));
  }, [profile?.is_admin]);

  if (section) {
    switch (section) {
      case "profil":
        return <ProfileSection />;
      case "vereine":
        return <ClubsSection />;
      case "privatsphaere":
        return <PrivacySection />;
      case "app":
        return <AppSection />;
      case "vorschlaege":
        return <ReviewPage />;
      case "konto":
        return <AccountSection />;
      case "datenschutz":
        return <Datenschutz />;
      case "impressum":
        return <Impressum />;
      case "quellen":
        return <Quellen />;
      default:
        return <Navigate to="/einstellungen" replace />;
    }
  }

  const groups = [...new Set(SECTIONS.map((s) => s.group))];
  const hint: Record<string, string | undefined> = {
    profil: profile?.display_name,
    vereine: favorites.length ? String(favorites.length) : undefined,
    vorschlaege: profile?.is_admin ? (pendingCount ? `${pendingCount} offen` : "Admin") : undefined,
    privatsphaere: profile ? (profile.public_profile ? "öffentlich" : profile.share_visits && profile.share_plans ? "Freunde" : "eingeschränkt") : undefined,
  };

  return (
    <div className="safe-top mx-auto max-w-xl px-4 pt-4 pb-10">
      <h1 className="mb-5 text-2xl font-extrabold">Einstellungen</h1>
      <div className="card mb-6 flex items-center gap-3 px-4 py-3">
        <Avatar name={profile?.display_name || "?"} size={44} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">{profile?.display_name}</div>
          <div className="truncate text-xs text-muted">{session?.user.email}</div>
        </div>
      </div>
      {groups.map((g) => (
        <section key={g} className="mb-5">
          <h2 className="label">{g}</h2>
          <ul className="card divide-y divide-line overflow-hidden">
            {SECTIONS.filter((s) => s.group === g).map((s) => (
              <li key={s.id}>
                <Link to={`/einstellungen/${s.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-panel-2">
                  <Icon name={s.icon} className="h-5 w-5 text-muted" />
                  <span className="flex-1 text-sm font-semibold">{s.label}</span>
                  {hint[s.id] && <span className="max-w-[40%] truncate text-xs text-muted">{hint[s.id]}</span>}
                  <Icon name="chevron" className="h-4 w-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <button className="btn-ghost w-full" onClick={() => supabase.auth.signOut()}>
        <Icon name="logout" className="h-4 w-4" /> Abmelden
      </button>
      <p className="mt-6 text-center text-[11px] text-muted">Stands · Groundhopping</p>
    </div>
  );
}

function Toggle({ checked, onChange, label, desc }: { checked: boolean; onChange: (v: boolean) => void; label: string; desc?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        {desc && <span className="mt-0.5 block text-xs text-muted">{desc}</span>}
      </span>
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="relative mt-0.5 h-6 w-10 shrink-0 rounded-full bg-line transition peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent after:absolute after:top-0.5 after:left-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-4" />
    </label>
  );
}

function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="px-4 py-3">
      <div className="mb-2 text-sm font-semibold">{label}</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([v, l]) => (
          <button key={String(v)} onClick={() => onChange(v)} className={`chip px-3 py-1 text-xs ${v === value ? "chip-active" : ""}`}>
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}

function ProfileSection() {
  const { profile, refreshProfile } = useStore();
  const [name, setName] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => setName(profile?.display_name || ""), [profile?.display_name]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!profile || !name.trim()) return;
    await supabase.from("profiles").update({ display_name: name.trim().slice(0, 40) }).eq("id", profile.id);
    await refreshProfile();
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  }

  return (
    <LegalShell title="Profil">
      <form onSubmit={save} className="card space-y-3 p-4">
        <label className="label" htmlFor="dn">
          Anzeigename
        </label>
        <div className="flex gap-2">
          <input id="dn" className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <button className="btn-primary" disabled={!name.trim() || name === profile?.display_name}>
            {saved ? <Icon name="check" className="h-4 w-4" /> : "Speichern"}
          </button>
        </div>
        <p className="text-xs text-muted">So sehen dich deine Freunde.</p>
      </form>
      <div className="card p-4">
        <div className="label">Dein Freundes-Code</div>
        <div className="font-mono text-2xl font-extrabold tracking-[0.2em] text-accent">{profile?.friend_code}</div>
        <Link to="/freunde" className="mt-2 inline-block text-xs font-semibold text-accent">
          Teilen unter Freunde →
        </Link>
      </div>
    </LegalShell>
  );
}

function ClubsSection() {
  const { catalog, favorites, toggleFavorite } = useStore();
  return (
    <LegalShell title="Lieblingsvereine">
      <p className="text-muted">Stehen beim Eintragen ganz oben und zählen in der Statistik. Suche nach Name oder Stadt – oder klappe Land → Liga auf.</p>
      {catalog && <ClubPicker clubs={catalog.clubs} leagues={catalog.leagues} selected={favorites} onToggle={toggleFavorite} />}
    </LegalShell>
  );
}

function PrivacySection() {
  const { profile, refreshProfile } = useStore();
  async function set(patch: Partial<{ share_visits: boolean; share_plans: boolean; public_profile: boolean }>) {
    if (!profile) return;
    await supabase.from("profiles").update(patch).eq("id", profile.id);
    await refreshProfile();
  }
  if (!profile) return null;
  return (
    <LegalShell title="Privatsphäre">
      <p className="text-muted">Deine Spiele sehen nur bestätigte Freunde – niemand sonst. Hier legst du fest, was.</p>
      <div className="card divide-y divide-line">
        <Toggle
          label="Meine Spiele & Karte"
          desc="Freunde sehen, wo du warst, und vergleichen Stadien mit dir (Rangliste)."
          checked={profile.share_visits}
          onChange={(v) => set({ share_visits: v })}
        />
        <Toggle
          label="Geplante Spiele"
          desc="Freunde sehen, wohin du fährst, und können sich anschließen."
          checked={profile.share_plans}
          onChange={(v) => set({ share_plans: v })}
        />
        <Toggle
          label="Öffentliches Profil"
          desc="Dein Anzeigename darf bei Stadien und Plätzen als „Meiste Besuche“ oder „Längste Serie“ erscheinen. Ohne Freigabe zählst du dort nur anonym mit."
          checked={profile.public_profile}
          onChange={(v) => set({ public_profile: v })}
        />
      </div>
      <p className="text-xs text-muted">Dein Anzeigename und deine Lieblingsvereine sind für Freunde immer sichtbar. Wie viele Nutzer bei einem Spiel waren, wird nur als Zahl angezeigt.</p>
    </LegalShell>
  );
}

function AppSection() {
  const { settings, setSettings } = useStore();
  const [cleared, setCleared] = useState(false);
  function clearCache() {
    for (const k of Object.keys(localStorage)) if (k.startsWith("old:")) localStorage.removeItem(k);
    setCleared(true);
  }
  return (
    <LegalShell title="App">
      <h2 className="label">Spiele finden</h2>
      <div className="card divide-y divide-line">
        <Choice<number>
          label="Standard-Umkreis"
          value={settings.radius}
          options={[
            [25, "25 km"],
            [50, "50 km"],
            [100, "100 km"],
            [200, "200 km"],
          ]}
          onChange={(v) => setSettings({ radius: v })}
        />
        <Choice<number>
          label="Standard-Zeitraum"
          value={settings.days}
          options={[
            [7, "1 Woche"],
            [14, "2 Wochen"],
            [30, "1 Monat"],
          ]}
          onChange={(v) => setSettings({ days: v })}
        />
        <Choice<Settings["sort"]>
          label="Sortierung"
          value={settings.sort}
          options={[
            ["liga", "Nach Liga"],
            ["entfernung", "Nach Entfernung"],
            ["datum", "Nach Datum"],
          ]}
          onChange={(v) => setSettings({ sort: v })}
        />
      </div>
      <h2 className="label">Speicher</h2>
      <div className="card flex items-center gap-3 px-4 py-3">
        <span className="flex-1 text-sm">
          <b>Gespeicherte Spielpläne löschen</b>
          <span className="block text-xs text-muted">Alte Saisons werden für schnelles Laden auf dem Gerät gespeichert.</span>
        </span>
        <button className="btn-ghost px-3 py-1.5 text-xs" onClick={clearCache} disabled={cleared}>
          {cleared ? "Gelöscht" : "Löschen"}
        </button>
      </div>
    </LegalShell>
  );
}

function AccountSection() {
  const { session, profile, visits, plans, favorites } = useStore();
  const [pw, setPw] = useState("");
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);

  async function changePw(e: FormEvent) {
    e.preventDefault();
    setPwMsg(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setPwMsg(error ? { ok: false, text: error.message } : { ok: true, text: "Passwort geändert." });
    if (!error) setPw("");
  }

  function exportData() {
    const data = { exportiert: new Date().toISOString(), email: session?.user.email, profil: profile, lieblingsvereine: favorites, spiele: visits, geplant: plans };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `stands-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function deleteAccount() {
    setDeleting(true);
    setDelError(null);
    const { error } = await supabase.rpc("delete_my_account");
    if (error) {
      setDeleting(false);
      return setDelError(error.message);
    }
    await supabase.auth.signOut({ scope: "local" });
  }

  return (
    <LegalShell title="Konto">
      <div className="card px-4 py-3">
        <div className="label">E-Mail</div>
        <div className="text-sm font-semibold">{session?.user.email}</div>
      </div>

      <form onSubmit={changePw} className="card space-y-2 p-4">
        <label className="label" htmlFor="npw">
          Neues Passwort
        </label>
        <div className="flex gap-2">
          <input id="npw" type="password" autoComplete="new-password" minLength={6} className="input" value={pw} onChange={(e) => setPw(e.target.value)} required />
          <button className="btn-primary">Ändern</button>
        </div>
        {pwMsg && <p className={`text-xs ${pwMsg.ok ? "text-accent" : "text-danger"}`}>{pwMsg.text}</p>}
      </form>

      <Row title="Daten exportieren" desc="Alle deine Spiele, Pläne und Vereine als JSON-Datei.">
        <button className="btn-ghost px-3 py-1.5 text-xs" onClick={exportData}>
          Export
        </button>
      </Row>

      <div className="card space-y-3 border-danger/40 p-4">
        <div>
          <div className="text-sm font-bold text-danger">Konto löschen</div>
          <p className="mt-1 text-xs text-muted">Löscht dein Konto mit allen Spielen, Plänen, Freundschaften und Einstellungen – sofort und endgültig.</p>
        </div>
        <input className="input" placeholder="Zum Bestätigen LÖSCHEN eingeben" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} aria-label="Bestätigung" />
        <button className="btn-danger w-full" disabled={confirmText.trim().toUpperCase() !== "LÖSCHEN" || deleting} onClick={deleteAccount}>
          {deleting ? "Lösche …" : "Konto endgültig löschen"}
        </button>
        {delError && <p className="text-xs text-danger">{delError}</p>}
      </div>
    </LegalShell>
  );
}

function Row({ title, desc, children }: { title: string; desc: string; children: ReactNode }) {
  return (
    <div className="card flex items-center gap-3 px-4 py-3">
      <span className="flex-1 text-sm">
        <b>{title}</b>
        <span className="block text-xs text-muted">{desc}</span>
      </span>
      {children}
    </div>
  );
}
