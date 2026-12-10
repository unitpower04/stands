import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";

function germanError(msg: string) {
  if (/invalid login credentials/i.test(msg)) return "E-Mail oder Passwort ist falsch.";
  if (/already registered|already exists/i.test(msg)) return "Diese E-Mail ist schon registriert – melde dich an.";
  if (/password should be at least/i.test(msg)) return "Das Passwort muss mindestens 6 Zeichen haben.";
  if (/invalid.*email|email.*invalid/i.test(msg)) return "Bitte gib eine gültige E-Mail-Adresse ein.";
  if (/rate limit/i.test(msg)) return "Zu viele Versuche – bitte kurz warten.";
  return msg;
}

export default function AuthPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "register") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: name.trim() } },
        });
        if (error) throw error;
        if (!data.session) {
          const r = await supabase.auth.signInWithPassword({ email: email.trim(), password });
          if (r.error) throw r.error;
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
    } catch (err) {
      setError(germanError((err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-full flex-col items-center justify-center overflow-hidden px-5 py-10">
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{ background: "radial-gradient(60% 40% at 50% 0%, rgba(198,244,50,0.25), transparent 70%)" }}
      />
      <div className="relative w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/icon.svg" alt="" className="mb-4 h-20 w-20 rounded-3xl shadow-2xl shadow-accent/10" />
          <h1 className="text-3xl font-extrabold tracking-tight">Stands</h1>
          <p className="mt-2 text-sm text-muted">Sammle Stadien. Trag deine Spiele ein. Vergleich dich mit Freunden.</p>
        </div>

        <div className="card p-5">
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-panel-2 p-1 text-sm font-semibold">
            {(["login", "register"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={`rounded-lg py-2 ${mode === m ? "bg-accent text-accent-ink" : "text-muted"}`}
              >
                {m === "login" ? "Anmelden" : "Registrieren"}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="space-y-4">
            {mode === "register" && (
              <div>
                <label className="label" htmlFor="name">
                  Anzeigename
                </label>
                <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Hopper_Kalle" maxLength={40} required />
              </div>
            )}
            <div>
              <label className="label" htmlFor="email">
                E-Mail
              </label>
              <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div>
              <label className="label" htmlFor="pw">
                Passwort
              </label>
              <input
                id="pw"
                className="input"
                type="password"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
            <button className="btn-primary w-full py-3" disabled={busy}>
              {busy ? "Moment …" : mode === "login" ? "Anmelden" : "Konto erstellen"}
            </button>
            {mode === "register" && (
              <p className="text-center text-xs text-muted">
                Mit der Registrierung gilt die{" "}
                <a href="/datenschutz" className="underline">
                  Datenschutzerklärung
                </a>
                .
              </p>
            )}
          </form>
        </div>
        <p className="mt-6 text-center text-xs text-muted">Satellitenbilder © Esri · Stadiondaten © OpenStreetMap, Wikidata · Spieldaten OpenLigaDB</p>
        <p className="mt-2 text-center text-xs text-muted">
          <a href="/datenschutz" className="underline">
            Datenschutz
          </a>
          {" · "}
          <a href="/impressum" className="underline">
            Impressum
          </a>
        </p>
      </div>
    </div>
  );
}
