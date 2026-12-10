import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { computeAchievements, TIER_NAMES, type Achievement } from "../lib/achievements";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import { Badge } from "./Badge";

/**
 * Beobachtet die eigenen Besuche: neu erreichte Erfolge werden gespeichert und mit einer kleinen Animation gefeiert.
 * Mehr als drei auf einmal (z. B. beim ersten Start mit vielen alten Spielen) → eine Zusammenfassung.
 */
export function AchievementWatcher() {
  const { session, catalog, visits, visitsLoaded } = useStore();
  const uid = session?.user.id;
  const [stored, setStored] = useState<Set<string> | null>(null);
  const [queue, setQueue] = useState<Achievement[]>([]);
  const [summary, setSummary] = useState<Achievement[] | null>(null);
  const saving = useRef(new Set<string>());

  useEffect(() => {
    setStored(null);
    if (!uid) return;
    supabase
      .from("achievements")
      .select("key")
      .eq("user_id", uid)
      .then(({ data, error }) => !error && setStored(new Set((data || []).map((r) => r.key as string))));
  }, [uid]);

  // erst mit vollständigem Katalog (inkl. Amateurplätzen) rechnen, sonst würden Amateur-Erfolge falsch gezählt
  const list = useMemo(() => (catalog?.amateur && visitsLoaded ? computeAchievements(visits, catalog) : null), [catalog, visits, visitsLoaded]);

  useEffect(() => {
    if (!list || !stored || !uid) return;
    const fresh = list.filter((a) => a.unlocked && !stored.has(a.key) && !saving.current.has(a.key));
    if (!fresh.length) return;
    fresh.forEach((a) => saving.current.add(a.key));
    const first = stored.size === 0;
    supabase
      .from("achievements")
      .insert(fresh.map((a) => ({ key: a.key })))
      .then(() => {
        setStored((s) => new Set([...(s || []), ...fresh.map((a) => a.key)]));
        const best = [...fresh].sort((a, b) => b.tier - a.tier || a.order - b.order);
        if (first || fresh.length > 3) setSummary(best);
        else setQueue((q) => [...q, ...best]);
      });
  }, [list, stored, uid]);

  if (summary) return <UnlockOverlay items={summary} onClose={() => setSummary(null)} />;
  if (queue.length) return <UnlockOverlay items={[queue[0]]} onClose={() => setQueue((q) => q.slice(1))} />;
  return null;
}

const CONFETTI = ["#c6f432", "#ffd23f", "#ff6b6b", "#4ecdc4", "#a78bfa", "#ffffff"];

export function UnlockOverlay({ items, onClose }: { items: Achievement[]; onClose: () => void }) {
  const navigate = useNavigate();
  const main = items[0];
  const many = items.length > 1;
  const pieces = useMemo(
    () =>
      Array.from({ length: 42 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 0.6,
        dur: 1.8 + Math.random() * 1.4,
        rot: Math.random() * 360,
        color: CONFETTI[i % CONFETTI.length],
        w: 6 + Math.random() * 6,
      })),
    [],
  );
  useEffect(() => {
    navigator.vibrate?.([30, 40, 60]);
  }, []);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-6 backdrop-blur-sm" onClick={onClose} role="dialog" aria-label="Erfolg freigeschaltet">
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {pieces.map((p, i) => (
          <span
            key={i}
            className="confetti"
            style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, background: p.color, width: p.w, height: p.w * 0.45, rotate: `${p.rot}deg` }}
          />
        ))}
      </div>
      <div className="unlock-card relative w-full max-w-sm rounded-3xl border border-line bg-panel p-6 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="unlock-badge mx-auto mb-3 flex w-fit items-center justify-center">
          <span className="unlock-rays" />
          <Badge icon={main.icon} tier={main.tier} size={132} label={main.title} />
        </div>
        <p className="text-xs font-bold tracking-widest text-accent uppercase">Glückwunsch!</p>
        {many ? (
          <>
            <h2 className="mt-1 text-2xl font-extrabold">Du hast {items.length} Erfolge erreicht</h2>
            <p className="mt-1 text-sm text-muted">Darunter „{main.title}“ ({TIER_NAMES[main.tier]}).</p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {items.slice(0, 12).map((a) => (
                <Badge key={a.key} icon={a.icon} tier={a.tier} size={40} label={a.title} />
              ))}
              {items.length > 12 && <span className="self-center text-xs text-muted">+{items.length - 12}</span>}
            </div>
          </>
        ) : (
          <>
            <h2 className="mt-1 text-2xl font-extrabold">Du hast „{main.title}“ erreicht</h2>
            <p className="mt-1 text-sm text-muted">{main.desc}</p>
            <p className="mt-2 text-[11px] font-semibold tracking-wide text-muted uppercase">Abzeichen · {TIER_NAMES[main.tier]}</p>
          </>
        )}
        <div className="mt-5 flex gap-2">
          <button className="btn-ghost flex-1" onClick={onClose}>
            Weiter
          </button>
          <button
            className="btn-primary flex-1"
            onClick={() => {
              onClose();
              navigate("/erfolge");
            }}
          >
            Alle Erfolge
          </button>
        </div>
      </div>
    </div>
  );
}
