import { NavLink, Outlet, useLocation } from "react-router";
import { Icon } from "./Icon";
import { useStore } from "../lib/store";
import { AchievementWatcher } from "./AchievementWatcher";

const tabs = [
  { to: "/", label: "Karte", icon: "map" as const, end: true },
  { to: "/spiele", label: "Spiele", icon: "ticket" as const, end: true },
  { to: "/spiele/neu", label: "Eintragen", icon: "plus" as const, end: true, primary: true },
  { to: "/statistik", label: "Statistik", icon: "chart" as const, end: true },
  { to: "/freunde", label: "Freunde", icon: "users" as const, end: false },
];

export default function Layout() {
  const { pathname } = useLocation();
  const isMap = pathname === "/";
  // vorgemerkte Spiele, die vorbei und noch nicht bestätigt sind
  const { plans, visits } = useStore();
  const today = new Date().toISOString().slice(0, 10);
  const loggedExt = new Set(visits.map((v) => v.external_id));
  const pending = plans.filter((p) => p.match_date < today && !loggedExt.has(p.external_id)).length;
  return (
    <div className="flex h-full flex-col">
      <main className={isMap ? "relative flex-1 overflow-hidden" : "flex-1 overflow-y-auto"}>
        <Outlet />
      </main>
      <AchievementWatcher />
      <nav className="safe-bottom z-30 border-t border-line bg-bg/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-stretch justify-around px-2">
          {tabs.map((t) => (
            <NavLink
              key={t.to}
              to={t.to === "/spiele" && pending > 0 ? "/spiele?tab=geplant" : t.to}
              end={t.end}
              className={({ isActive }) =>
                `flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${isActive ? "text-accent" : "text-muted"}`
              }
            >
              {t.primary ? (
                <span className="-mt-1 flex h-9 w-9 items-center justify-center rounded-full bg-accent text-accent-ink shadow-lg shadow-accent/20">
                  <Icon name={t.icon} className="h-5 w-5" />
                </span>
              ) : (
                <span className="relative">
                  <Icon name={t.icon} className="h-6 w-6" />
                  {t.to === "/spiele" && pending > 0 && (
                    <span className="absolute -top-1 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-ink" aria-label={`${pending} Spiele bestätigen`}>
                      {pending}
                    </span>
                  )}
                </span>
              )}
              {t.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
