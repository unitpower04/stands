import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Splash } from "../App";
import { Badge } from "../components/Badge";
import { Icon } from "../components/Icon";
import { UnlockOverlay } from "../components/AchievementWatcher";
import { CATEGORIES, computeAchievements, TIER_NAMES, type Achievement } from "../lib/achievements";
import { fmtDate } from "../lib/format";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";

export default function AchievementsPage() {
  const { catalog, visits, visitsLoaded, session } = useStore();
  const [stored, setStored] = useState<Map<string, string>>(new Map());
  const [show, setShow] = useState<Achievement | null>(null);
  const [filter, setFilter] = useState<"alle" | "offen" | "erreicht">("alle");
  const uid = session?.user.id;

  useEffect(() => {
    if (!uid) return;
    supabase
      .from("achievements")
      .select("key,unlocked_at")
      .eq("user_id", uid)
      .then(({ data }) => setStored(new Map((data || []).map((r) => [r.key as string, r.unlocked_at as string]))));
  }, [uid, visits.length]);

  const list = useMemo(() => (catalog && visitsLoaded ? computeAchievements(visits, catalog, new Set(stored.keys())) : null), [catalog, visits, visitsLoaded, stored]);
  if (!list) return <Splash />;

  const done = list.filter((a) => a.unlocked).length;
  // nächste Ziele: offen, am weitesten fortgeschritten
  const next = list
    .filter((a) => !a.unlocked && a.value > 0)
    .sort((a, b) => b.value / b.goal - a.value / a.goal)
    .slice(0, 3);
  const shown = list.filter((a) => (filter === "offen" ? !a.unlocked : filter === "erreicht" ? a.unlocked : true));

  return (
    <div className="safe-top mx-auto max-w-xl px-4 pt-4 pb-10">
      <header className="mb-4 flex items-center gap-3">
        <Link to="/statistik" className="rounded-full bg-panel-2 p-2" aria-label="Zurück">
          <Icon name="back" className="h-5 w-5" />
        </Link>
        <h1 className="flex-1 text-2xl font-extrabold">Erfolge</h1>
        <span className="text-sm font-semibold text-muted">
          <b className="text-accent">{done}</b>/{list.length}
        </span>
      </header>
      <div className="mb-5 h-2 overflow-hidden rounded-full bg-panel-2">
        <div className="h-full rounded-full bg-accent" style={{ width: `${(done / list.length) * 100}%` }} />
      </div>

      {next.length > 0 && (
        <section className="card mb-5 p-4">
          <h2 className="label">Fast geschafft</h2>
          <ul className="space-y-3">
            {next.map((a) => (
              <li key={a.key} className="flex items-center gap-3">
                <Badge icon={a.icon} tier={a.tier} locked size={40} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{a.title}</div>
                  <Progress a={a} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-4 flex gap-2">
        {(["alle", "erreicht", "offen"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1.5 text-sm font-semibold capitalize ${filter === f ? "bg-accent text-accent-ink" : "bg-panel-2 text-muted"}`}>
            {f}
          </button>
        ))}
      </div>

      {CATEGORIES.map((c) => {
        const items = shown.filter((a) => a.cat === c.id);
        if (!items.length) return null;
        const got = list.filter((a) => a.cat === c.id && a.unlocked).length;
        const total = list.filter((a) => a.cat === c.id).length;
        return (
          <section key={c.id} className="mb-6">
            <h2 className="label flex justify-between">
              <span>{c.name}</span>
              <span>
                {got}/{total}
              </span>
            </h2>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {items.map((a) => (
                <li key={a.key}>
                  <button onClick={() => setShow(a)} className={`flex w-full flex-col items-center gap-1 rounded-2xl p-2 text-center ${a.unlocked ? "bg-panel-2" : "bg-panel"}`}>
                    <Badge icon={a.icon} tier={a.tier} locked={!a.unlocked} size={56} label={a.title} />
                    <span className={`line-clamp-2 text-[11px] leading-tight font-semibold ${a.unlocked ? "" : "text-muted"}`}>{a.title}</span>
                    {!a.unlocked && a.goal > 1 && (
                      <span className="text-[10px] text-muted tabular-nums">
                        {Math.min(a.value, a.goal).toLocaleString("de-DE")}/{a.goal.toLocaleString("de-DE")}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {show && <Detail a={show} at={stored.get(show.key)} onClose={() => setShow(null)} />}
    </div>
  );
}

function Progress({ a }: { a: Achievement }) {
  const pct = Math.min(100, (a.value / a.goal) * 100);
  return (
    <div className="mt-1 flex items-center gap-2">
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-panel-2">
        <div className="h-full rounded-full bg-accent/80" style={{ width: `${pct}%` }} />
      </div>
      <span className="text-[11px] text-muted tabular-nums">
        {Math.min(a.value, a.goal).toLocaleString("de-DE")}/{a.goal.toLocaleString("de-DE")}
      </span>
    </div>
  );
}

function Detail({ a, at, onClose }: { a: Achievement; at?: string; onClose: () => void }) {
  const [celebrate, setCelebrate] = useState(false);
  if (celebrate) return <UnlockOverlay items={[a]} onClose={onClose} />;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center" onClick={onClose}>
      <div className="animate-sheet w-full max-w-sm rounded-t-3xl border border-line bg-panel p-6 text-center md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto w-fit">
          <Badge icon={a.icon} tier={a.tier} locked={!a.unlocked} size={110} label={a.title} />
        </div>
        <h2 className="mt-2 text-xl font-extrabold">{a.title}</h2>
        <p className="mt-1 text-sm text-muted">{a.desc}</p>
        <p className="mt-2 text-[11px] font-semibold tracking-wide text-muted uppercase">{TIER_NAMES[a.tier]}</p>
        {a.unlocked ? (
          <p className="mt-3 text-sm text-accent">Erreicht{at ? ` am ${fmtDate(at)}` : ""}</p>
        ) : (
          <div className="mt-3 text-left">
            <Progress a={a} />
          </div>
        )}
        <div className="mt-5 flex gap-2">
          <button className="btn-ghost flex-1" onClick={onClose}>
            Schließen
          </button>
          {a.unlocked && (
            <button className="btn-primary flex-1" onClick={() => setCelebrate(true)}>
              Nochmal feiern
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
