import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { Icon } from "../components/Icon";
import { ProfileButton } from "../components/ProfileButton";
import { fmtDate } from "../lib/format";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { FriendRow } from "../lib/types";

export default function FriendsPage() {
  const { profile, catalog, friendPlans } = useStore();
  const [params, setParams] = useSearchParams();
  const [rows, setRows] = useState<FriendRow[] | null>(null);
  const [code, setCode] = useState(params.get("code") || "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("friends_overview");
    setRows((data as FriendRow[]) || []);
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const link = profile ? `${window.location.origin}/freunde?code=${profile.friend_code}` : "";

  async function share() {
    if (!profile) return;
    const text = `Lass uns auf Stands unsere Stadien vergleichen! Mein Code: ${profile.friend_code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Stands", text, url: link });
        return;
      } catch {
        /* abgebrochen */
      }
    }
    await navigator.clipboard.writeText(`${text}\n${link}`);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    setMsg(null);
    const { data, error } = await supabase.rpc("send_friend_request", { code: code.trim() });
    if (error) return setMsg({ ok: false, text: error.message });
    const text =
      data === "accepted" ? "Ihr seid jetzt befreundet!" : data === "already" ? "Ihr seid schon befreundet." : "Anfrage verschickt – sobald sie angenommen ist, seht ihr eure Karten.";
    setMsg({ ok: true, text });
    setCode("");
    setParams({});
    load();
  }

  async function respond(id: string, accept: boolean) {
    await supabase.rpc("respond_friend_request", { other: id, accept });
    load();
  }

  const incoming = rows?.filter((r) => r.status === "pending" && r.direction === "in") || [];
  const outgoing = rows?.filter((r) => r.status === "pending" && r.direction === "out") || [];
  const friends = (rows?.filter((r) => r.status === "accepted") || []).sort((a, b) => (b.stadiums ?? 0) - (a.stadiums ?? 0));
  const total = catalog?.stadiums.length ?? 0;

  return (
    <div className="safe-top mx-auto max-w-xl space-y-6 px-4 pt-4 pb-10">
      <header className="flex items-center gap-3">
        <h1 className="flex-1 text-2xl font-extrabold">Freunde</h1>
        <ProfileButton />
      </header>

      {friendPlans.length > 0 && (
        <Link to="/spiele?tab=geplant" className="card flex items-center gap-3 border-accent/40 px-4 py-3">
          <Icon name="calendar" className="h-5 w-5 text-accent" />
          <span className="flex-1 text-sm">
            <b>{new Set(friendPlans.map((p) => p.user_id)).size === 1 ? "Ein Freund plant" : `${new Set(friendPlans.map((p) => p.user_id)).size} Freunde planen`}</b>{" "}
            {friendPlans.length === 1 ? "ein Spiel" : `${friendPlans.length} Spiele`} – schließ dich an
          </span>
          <Icon name="chevron" className="h-4 w-4 text-muted" />
        </Link>
      )}

      <section className="card p-4">
        <div className="label">Dein Freundes-Code</div>
        <div className="flex items-center gap-3">
          <span className="flex-1 font-mono text-3xl font-extrabold tracking-[0.2em] text-accent">{profile?.friend_code ?? "······"}</span>
          <button className="btn-primary" onClick={share}>
            <Icon name={copied ? "check" : "share"} className="h-4 w-4" /> {copied ? "Kopiert" : "Teilen"}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">Freunde geben deinen Code ein (oder öffnen deinen Link) und sehen nach deiner Bestätigung, wo du schon warst.</p>
      </section>

      <form onSubmit={add} className="card p-4">
        <label className="label" htmlFor="code">
          Freund hinzufügen
        </label>
        <div className="flex gap-2">
          <input
            id="code"
            className="input font-mono tracking-widest uppercase"
            placeholder="CODE"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            required
          />
          <button className="btn-primary">Anfragen</button>
        </div>
        {msg && <p className={`mt-2 text-sm ${msg.ok ? "text-accent" : "text-danger"}`}>{msg.text}</p>}
      </form>

      {incoming.length > 0 && (
        <section>
          <h2 className="label">Anfragen an dich</h2>
          <ul className="space-y-2">
            {incoming.map((r) => (
              <li key={r.id} className="card flex items-center gap-3 px-4 py-3">
                <Avatar name={r.display_name} />
                <span className="flex-1 font-semibold">{r.display_name}</span>
                <button className="btn-ghost px-3" onClick={() => respond(r.id, false)} aria-label="Ablehnen">
                  <Icon name="close" className="h-4 w-4" />
                </button>
                <button className="btn-primary px-3" onClick={() => respond(r.id, true)}>
                  Annehmen
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="label">Deine Freunde</h2>
        {rows === null ? (
          <div className="h-20 animate-pulse rounded-2xl bg-panel" />
        ) : friends.length === 0 ? (
          <p className="text-sm text-muted">Noch keine Freunde – teile deinen Code!</p>
        ) : (
          <ul className="space-y-2">
            {friends.map((r, i) => (
              <li key={r.id}>
                <Link to={`/freunde/${r.id}`} className="card flex items-center gap-3 px-4 py-3 hover:border-muted">
                  <span className="w-5 text-center text-sm font-bold text-muted">{i + 1}</span>
                  <Avatar name={r.display_name} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{r.display_name}</div>
                    <div className="text-xs text-muted">
                      {r.games === 1 ? "1 Spiel" : `${r.games ?? 0} Spiele`}{r.last_visit ? ` · zuletzt ${fmtDate(r.last_visit)}` : ""}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-extrabold text-accent">
                      {r.stadiums ?? 0}
                      <span className="text-xs text-muted">/{total}</span>
                    </div>
                    <div className="text-[10px] text-muted uppercase">Stadien</div>
                  </div>
                  <Icon name="chevron" className="h-4 w-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {outgoing.length > 0 && (
        <section>
          <h2 className="label">Gesendete Anfragen</h2>
          <ul className="space-y-2">
            {outgoing.map((r) => (
              <li key={r.id} className="card flex items-center gap-3 px-4 py-3 text-sm">
                <Avatar name={r.display_name} />
                <span className="flex-1">{r.display_name}</span>
                <span className="text-xs text-muted">wartet</span>
                <button className="text-muted hover:text-danger" onClick={() => supabase.rpc("remove_friend", { other: r.id }).then(load)} aria-label="Zurückziehen">
                  <Icon name="close" className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{ width: size, height: size, background: `hsl(${h} 45% 38%)`, fontSize: size * 0.4 }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
