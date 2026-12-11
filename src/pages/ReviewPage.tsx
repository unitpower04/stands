import { useEffect, useState } from "react";
import { ClubLogo } from "../components/ClubLogo";
import { KIND_LABEL } from "../components/ClubSheet";
import { Icon } from "../components/Icon";
import { fmtDate } from "../lib/format";
import { useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { ChangeRequest } from "../lib/types";
import { LegalShell } from "./LegalPages";

const PUBLIC = "https://iwjyrsidqyjvxppxznet.supabase.co/storage/v1/object/public/club-logos/";

/** Vorschläge der Nutzer: Admin gibt frei/lehnt ab; alle sehen den Stand ihrer eigenen Vorschläge */
export default function ReviewPage() {
  const { catalog, profile, session, refreshAmateur } = useStore();
  const [list, setList] = useState<ChangeRequest[] | null>(null);
  const [tab, setTab] = useState<"pending" | "done">("pending");
  const [busy, setBusy] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const admin = !!profile?.is_admin;

  useEffect(() => {
    let q = supabase.from("change_requests").select("*").order("created_at", { ascending: tab === "pending" }).limit(200);
    q = tab === "pending" ? q.eq("status", "pending") : q.neq("status", "pending");
    if (!admin && session) q = q.eq("user_id", session.user.id);
    q.then(({ data }) => setList((data as ChangeRequest[]) || []));
  }, [tab, admin, session, bump]);

  async function review(r: ChangeRequest, approve: boolean) {
    setBusy(r.id);
    const { error } = await supabase.rpc("review_change", { p_id: r.id, p_approve: approve, p_note: null });
    setBusy(null);
    if (error) return alert(error.message);
    setBump((b) => b + 1);
    if (approve) refreshAmateur();
  }

  return (
    <LegalShell title={admin ? "Vorschläge prüfen" : "Meine Vorschläge"}>
      <p className="text-muted">
        {admin
          ? "Nutzer schlagen Wappen, Heimplätze und Korrekturen für Vereine und Plätze der unteren Ligen vor. Mit „Übernehmen“ gilt die Änderung sofort für alle."
          : "Hier siehst du, was aus deinen Vorschlägen geworden ist. Vorschlagen kannst du im Vereinsfenster (Verein antippen)."}
      </p>
      <div className="flex gap-2">
        {(["pending", "done"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`chip px-3 py-1 text-xs ${tab === t ? "chip-active" : ""}`}>
            {t === "pending" ? "Offen" : "Erledigt"}
          </button>
        ))}
      </div>
      {list === null && <p className="text-muted">Lade …</p>}
      {list?.length === 0 && <p className="text-muted">{tab === "pending" ? "Keine offenen Vorschläge." : "Noch nichts erledigt."}</p>}
      <ul className="m-0 list-none space-y-2 p-0">
        {list?.map((r) => {
          const club = r.club_id ? catalog?.clubById.get(r.club_id) : undefined;
          const st = r.stadium_id ? catalog?.stadiumById.get(r.stadium_id) : undefined;
          const target = r.payload.stadium_id ? catalog?.stadiumById.get(r.payload.stadium_id) : undefined;
          return (
            <li key={r.id} className="card p-3">
              <div className="flex items-center gap-3">
                {club && <ClubLogo name={club.name} url={club.logo_url} size={32} />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold">{club?.name || st?.name || r.club_id || r.stadium_id}</div>
                  <div className="text-[11px] text-muted">
                    {KIND_LABEL[r.kind]} · {fmtDate(r.created_at)}
                    {r.status !== "pending" && ` · ${r.status === "approved" ? "übernommen" : "abgelehnt"}`}
                  </div>
                </div>
              </div>
              <div className="mt-2 rounded-xl bg-panel-2 px-3 py-2 text-sm">
                {r.kind === "logo" && r.payload.path && (
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted">Neu:</span>
                    <img src={PUBLIC + r.payload.path} alt="" className="h-16 w-16 rounded bg-white/5 object-contain" />
                  </div>
                )}
                {r.kind === "club_ground" && <div>Heimplatz: <b>{target?.name ?? r.payload.stadium_id}</b>{target?.city ? ` (${target.city})` : ""}</div>}
                {(r.kind === "club" || r.kind === "ground") && (
                  <div>
                    {r.payload.name && <div>Name: <b>{r.payload.name}</b></div>}
                    {r.payload.city && <div>Ort: <b>{r.payload.city}</b></div>}
                    {r.payload.lat != null && (
                      <a className="text-accent underline" target="_blank" rel="noreferrer" href={`https://www.openstreetmap.org/?mlat=${r.payload.lat}&mlon=${r.payload.lng}#map=17/${r.payload.lat}/${r.payload.lng}`}>
                        Neue Lage ansehen
                      </a>
                    )}
                  </div>
                )}
                {r.note && <div className="mt-1 text-xs text-muted">„{r.note}“</div>}
              </div>
              {admin && r.status === "pending" && (
                <div className="mt-2 flex gap-2">
                  <button className="btn-ghost flex-1 text-sm" disabled={busy === r.id} onClick={() => review(r, false)}>
                    <Icon name="close" className="h-4 w-4" /> Ablehnen
                  </button>
                  <button className="btn-primary flex-1 text-sm" disabled={busy === r.id} onClick={() => review(r, true)}>
                    <Icon name="check" className="h-4 w-4" /> Übernehmen
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </LegalShell>
  );
}
