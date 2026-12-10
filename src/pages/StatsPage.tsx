import { Link } from "react-router";
import { Badge } from "../components/Badge";
import { ClubLogo } from "../components/ClubLogo";
import { computeAchievements } from "../lib/achievements";
import { Icon } from "../components/Icon";
import { ProfileButton } from "../components/ProfileButton";
import { fmtDate, fmtInt, score } from "../lib/format";
import { computeStats } from "../lib/stats";
import { useStore } from "../lib/store";
import type { Visit } from "../lib/types";

// Ergebnis-Farben (Heim/Remis/Auswärts bzw. Sieg/Remis/Niederlage) – mit dem Farbsehschwäche-Validator geprüft (dunkler Hintergrund)
const C3 = ["#82a815", "#3d8fe0", "#d9703f"];
const num = (n: number | null | undefined, d = 1) => (n == null ? "–" : n.toLocaleString("de-DE", { maximumFractionDigits: d, minimumFractionDigits: d }));
const games = (n: number) => (n === 1 ? "1 Spiel" : `${n} Spiele`);

export default function StatsPage() {
  const { visits, catalog, favorites, visitsLoaded } = useStore();
  if (!catalog) return null;
  const s = computeStats(visits, catalog, favorites);
  const ach = computeAchievements(visits, catalog);
  const got = ach.filter((a) => a.unlocked).sort((a, b) => b.tier - a.tier || b.order - a.order);

  return (
    <div className="safe-top mx-auto max-w-xl space-y-6 px-4 pt-4 pb-10">
      <header className="flex items-center gap-3">
        <h1 className="flex-1 text-2xl font-extrabold">Statistik</h1>
        <ProfileButton />
      </header>

      <Link to="/erfolge" className="card flex items-center gap-3 px-4 py-3 hover:border-accent">
        <div className="flex -space-x-3">
          {got.slice(0, 4).map((a) => (
            <Badge key={a.key} icon={a.icon} tier={a.tier} size={40} label={a.title} />
          ))}
          {!got.length && <Badge icon="ball" tier={0} locked size={40} />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-bold">Erfolge</div>
          <div className="text-xs text-muted">
            {got.length} von {ach.length} erreicht
          </div>
        </div>
        <Icon name="chevron" className="h-4 w-4 text-muted" />
      </Link>

      {visitsLoaded && !s.games ? (
        <div className="card flex flex-col items-center px-6 py-10 text-center">
          <Icon name="ticket" className="mb-3 h-10 w-10 text-muted" />
          <p className="font-semibold">Noch keine Spiele – noch keine Zahlen</p>
          <Link to="/spiele/neu" className="btn-primary mt-5">
            <Icon name="plus" className="h-4 w-4" /> Spiel eintragen
          </Link>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Tile label="Spiele" value={fmtInt(s.games)} />
            <Tile label="Grounds" value={fmtInt(s.grounds)} />
            <Tile label="Tore" value={fmtInt(s.goals)} />
            <Tile label="Ø Tore/Spiel" value={num(s.avgGoals, 2)} />
            <Tile label="Vereine gesehen" value={fmtInt(s.clubsSeen)} />
            <Tile label="Städte" value={fmtInt(s.cities)} />
          </div>

          <Section title="Ligen komplett" hint="Besuchte Stadien der aktuellen Vereine je Liga">
            <ul className="space-y-2.5">
              {s.leagues.map((l) => (
                <li key={l.id}>
                  <div className="mb-1 flex text-sm">
                    <span className="flex-1 font-semibold">{l.name}</span>
                    <span className="tabular-nums text-muted">
                      {l.done}/{l.total}
                      {l.done === l.total && <span className="ml-1.5 text-accent">✓ komplett</span>}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-panel-2" title={`${l.done} von ${l.total} Stadien`}>
                    <div className="h-full rounded-full bg-accent" style={{ width: `${(l.done / l.total) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </Section>

          {s.results.total > 0 && (
            <Section title="Ergebnisse">
              <Split parts={[s.results.home, s.results.draw, s.results.away]} labels={["Heimsieg", "Remis", "Auswärtssieg"]} />
              <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <Fact k="Häufigstes Ergebnis" v={s.results.commonResult ? `${s.results.commonResult[0]} (${s.results.commonResult[1]}×)` : "–"} />
                <Fact k="0:0-Spiele" v={fmtInt(s.results.nilNil)} />
                <Fact k="Zu-null-Spiele" v={fmtInt(s.results.cleanSheets)} />
                <Fact k="Grounds pro Spiel" v={num(s.groundRatio, 2)} />
              </dl>
              <div className="mt-4 space-y-2">
                {s.results.mostGoals && <MatchFact label="Torreichstes Spiel" v={s.results.mostGoals} />}
                {s.results.biggestWin && <MatchFact label="Höchster Sieg" v={s.results.biggestWin} />}
              </div>
            </Section>
          )}

          {s.favRecords.length > 0 && (
            <Section title="Bilanz deiner Vereine" hint="Wenn du im Stadion warst – Glücksbringer oder Pechvogel?">
              <ul className="space-y-4">
                {s.favRecords.map(({ club, rec }) => {
                  const n = rec.w + rec.d + rec.l;
                  return (
                    <li key={club.id}>
                      <div className="mb-1.5 flex items-center gap-2 text-sm">
                        <ClubLogo name={club.name} url={club.logo_url} color={club.color_primary} size={22} />
                        <span className="flex-1 font-semibold">{club.short_name || club.name}</span>
                        <span className="text-muted tabular-nums">
                          {games(n)} · {rec.gf}:{rec.ga} · {Math.round((rec.w / n) * 100)} % Siege
                        </span>
                      </div>
                      <Split parts={[rec.w, rec.d, rec.l]} labels={["S", "U", "N"]} compact />
                    </li>
                  );
                })}
              </ul>
            </Section>
          )}

          <Section title="Spiele pro Jahr" hint="Darunter: neue Grounds im Jahr">
            <Bars data={s.years} sparseLabels />
          </Section>

          <div className="grid gap-6 sm:grid-cols-2">
            <Section title="Wochentag">
              <Bars data={s.weekday} />
            </Section>
            <Section title="Monat">
              <Bars data={s.month} />
            </Section>
          </div>

          <Section title="Rekorde & Serien">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <Fact k="Erstes Spiel" v={s.first ? fmtDate(s.first.match_date) : "–"} />
              <Fact k="Letztes Spiel" v={s.last ? fmtDate(s.last.match_date) : "–"} />
              <Fact k="Wochen in Folge" v={`${s.weekStreak}`} />
              <Fact k="Ø Tage zwischen Spielen" v={num(s.avgGap, 0)} />
              <Fact k="Längste Pause" v={s.longestGap ? `${fmtInt(s.longestGap.days)} Tage` : "–"} />
              <Fact k="Meiste Spiele an einem Tag" v={s.maxDay ? `${s.maxDay[1]} (${fmtDate(s.maxDay[0])})` : "–"} />
              <Fact k="Stärkster Monat" v={s.maxMonth ? `${s.maxMonth[1]} (${fmtDate(s.maxMonth[0] + "-01", { month: "short", year: "numeric" })})` : "–"} />
              <Fact k="Saisons" v={fmtInt(s.seasons)} />
            </dl>
          </Section>

          <Section title="Unterwegs">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              <Fact k="Strecke zwischen Grounds" v={`${fmtInt(s.km)} km`} hint="Luftlinie von Stadion zu Stadion, in Reihenfolge der Spiele" />
              <Fact k="Plätze aller Grounds" v={fmtInt(s.capacitySum)} />
              <Fact k="Nördlichster" v={s.north?.name ?? "–"} />
              <Fact k="Südlichster" v={s.south?.name ?? "–"} />
              <Fact k="Westlichster" v={s.west?.name ?? "–"} />
              <Fact k="Östlichster" v={s.east?.name ?? "–"} />
              <Fact k="Größter" v={s.biggest ? `${s.biggest.name} (${fmtInt(s.biggest.capacity)})` : "–"} />
              <Fact k="Kleinster" v={s.smallest ? `${s.smallest.name} (${fmtInt(s.smallest.capacity)})` : "–"} />
              <Fact k="Ältester" v={s.oldest ? `${s.oldest.name} (${s.oldest.opened})` : "–"} />
            </dl>
          </Section>

          <div className="grid gap-6 sm:grid-cols-2">
            <Section title="Meistgesehene Vereine">
              <Ranking rows={s.topClubs} />
            </Section>
            <Section title="Meistbesuchte Grounds">
              <Ranking rows={s.topStadiums} />
            </Section>
          </div>

          <Section title="Wettbewerbe">
            <Ranking rows={s.comps} />
          </Section>
        </>
      )}
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="card px-2 py-3 text-center">
      <div className="text-2xl font-extrabold text-accent tabular-nums">{value}</div>
      <div className="mt-0.5 text-[11px] leading-tight text-muted">{label}</div>
    </div>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="card p-4">
      <h2 className="font-bold">{title}</h2>
      {hint && <p className="mb-3 text-xs text-muted">{hint}</p>}
      <div className={hint ? "" : "mt-3"}>{children}</div>
    </section>
  );
}

function Fact({ k, v, hint }: { k: string; v: string; hint?: string }) {
  return (
    <div title={hint}>
      <dt className="text-xs text-muted">{k}</dt>
      <dd className="font-semibold">{v}</dd>
    </div>
  );
}

function MatchFact({ label, v }: { label: string; v: Visit }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-panel-2 px-3 py-2 text-sm">
      <span className="w-32 shrink-0 text-xs text-muted">{label}</span>
      <span className="min-w-0 flex-1 truncate">
        {v.home_name} – {v.away_name}
      </span>
      <span className="font-extrabold tabular-nums">{score(v.home_goals, v.away_goals)}</span>
    </div>
  );
}

/** Dreigeteilter Balken mit Legende und Werten (Farbe nie allein) */
function Split({ parts, labels, compact }: { parts: number[]; labels: string[]; compact?: boolean }) {
  const total = parts.reduce((a, b) => a + b, 0) || 1;
  return (
    <div>
      <div className={`flex gap-0.5 overflow-hidden rounded-md ${compact ? "h-2.5" : "h-4"}`}>
        {parts.map((p, i) =>
          p ? <div key={i} style={{ width: `${(p / total) * 100}%`, background: C3[i] }} title={`${labels[i]}: ${p} (${Math.round((p / total) * 100)} %)`} /> : null,
        )}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {parts.map((p, i) => (
          <span key={i} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: C3[i] }} />
            {labels[i]} <b className="text-text tabular-nums">{p}</b>
            {!compact && <span className="tabular-nums">({Math.round((p / total) * 100)} %)</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Einfaches Säulendiagramm (eine Reihe); Wert beim Antippen/Hovern, kleine Zahl darunter optional */
function Bars({ data, sparseLabels }: { data: { label: string; value: number; extra?: number }[]; sparseLabels?: boolean }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const step = sparseLabels ? Math.max(1, Math.ceil(data.length / 8)) : 1;
  return (
    <div>
      <div className="flex h-32 items-end gap-0.5 border-b border-line">
        {data.map((d) => (
          <div key={d.label} className="group relative flex h-full flex-1 items-end" title={`${d.label}: ${games(d.value)}${d.extra ? ` · ${d.extra} neue Grounds` : ""}`}>
            <div className="w-full rounded-t bg-accent transition group-hover:brightness-110" style={{ height: d.value ? `${Math.max((d.value / max) * 100, 3)}%` : 0 }} />
            <span className="pointer-events-none absolute -top-5 left-1/2 hidden -translate-x-1/2 rounded bg-panel-2 px-1 text-[10px] font-semibold whitespace-nowrap group-hover:block">
              {d.value}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-0.5">
        {data.map((d, i) => (
          <div key={d.label} className="flex-1 text-center text-[10px] text-muted">
            {i % step === 0 || i === data.length - 1 ? d.label : ""}
            {d.extra != null && !sparseLabels ? null : null}
          </div>
        ))}
      </div>
      {data.some((d) => d.extra) && (
        <div className="mt-0.5 flex gap-0.5">
          {data.map((d) => (
            <div key={d.label} className="flex-1 text-center text-[10px] text-accent tabular-nums">
              {d.extra ? `+${d.extra}` : ""}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Ranking({ rows }: { rows: [string, number][] }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <ol className="space-y-1.5 text-sm">
      {rows.map(([name, n], i) => (
        <li key={name} className="flex items-center gap-2">
          <span className="w-4 text-right text-xs text-muted">{i + 1}</span>
          <span className="relative min-w-0 flex-1">
            <span className="absolute inset-y-0 left-0 rounded bg-accent/15" style={{ width: `${(n / max) * 100}%` }} />
            <span className="relative block truncate px-1.5 py-0.5">{name}</span>
          </span>
          <span className="w-6 text-right font-semibold tabular-nums">{n}</span>
        </li>
      ))}
    </ol>
  );
}
