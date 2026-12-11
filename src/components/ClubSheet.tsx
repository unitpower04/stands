import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { isAmateur, useStore } from "../lib/store";
import { supabase } from "../lib/supabase";
import type { ChangeRequest } from "../lib/types";
import { ClubLogo } from "./ClubLogo";
import { Icon } from "./Icon";
import { GroundPicker } from "./ManualForm";

export const KIND_LABEL: Record<ChangeRequest["kind"], string> = {
  logo: "Wappen",
  club: "Name/Ort",
  club_ground: "Heimplatz",
  ground: "Platz",
};

/** Bild verkleinern (max. 256 px) und als PNG zurückgeben */
async function toPng(file: File, max = 256): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("Bild konnte nicht gelesen werden"));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
    const w = Math.max(1, Math.round((img.naturalWidth || max) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || max) * scale));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    c.getContext("2d")!.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Bild konnte nicht umgewandelt werden"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Verein: Wappen, Ort, Heimplatz – und für untere Ligen "Änderung vorschlagen" */
export function ClubSheet({ clubId, onClose }: { clubId: string; onClose: () => void }) {
  const { catalog, session } = useStore();
  const navigate = useNavigate();
  const club = catalog?.clubById.get(clubId);
  const [mode, setMode] = useState<null | "logo" | "club_ground" | "club">(null);
  const [mine, setMine] = useState<ChangeRequest[]>([]);
  const [bump, setBump] = useState(0);
  const uid = session?.user.id;

  useEffect(() => {
    if (!uid) return;
    supabase
      .from("change_requests")
      .select("*")
      .eq("club_id", clubId)
      .eq("user_id", uid)
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data }) => setMine((data as ChangeRequest[]) || []));
  }, [clubId, uid, bump]);

  if (!club || !catalog) return null;
  const stadium = club.stadium_id ? catalog.stadiumById.get(club.stadium_id) : undefined;
  const editable = isAmateur(club) || club.source === "user";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 md:items-center" onClick={onClose}>
      <div className="animate-sheet max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-line bg-panel p-5 md:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-4">
          <ClubLogo name={club.name} url={club.logo_url} color={club.color_primary} size={72} />
          <div className="min-w-0 flex-1">
            <h2 className="text-xl leading-tight font-extrabold">{club.name}</h2>
            <p className="mt-1 text-sm text-muted">{[club.city, club.active === false ? "nicht mehr im Verzeichnis" : null].filter(Boolean).join(" · ") || "Ort unbekannt"}</p>
            {!club.logo_url && <p className="mt-1 text-[11px] text-muted">Platzhalter-Wappen – das echte Wappen fehlt noch.</p>}
          </div>
          <button onClick={onClose} className="rounded-full bg-panel-2 p-2 text-muted" aria-label="Schließen">
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex items-center gap-3 rounded-xl bg-panel-2 px-3 py-2.5">
          <Icon name="pin" className="h-4 w-4 shrink-0 text-accent" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="text-[11px] text-muted">Heimplatz</div>
            <div className="truncate font-semibold">{stadium ? stadium.name : "noch unbekannt"}</div>
          </div>
          {stadium && (
            <button
              className="text-xs font-semibold text-accent"
              onClick={() => {
                onClose();
                navigate(`/?stadion=${stadium.id}`);
              }}
            >
              Karte
            </button>
          )}
        </div>

        {editable ? (
          <div className="mt-5">
            <h3 className="label">Fehlt etwas oder stimmt nicht? Vorschlagen</h3>
            {!mode && (
              <div className="grid grid-cols-3 gap-2">
                <button className="btn-ghost flex-col gap-1 py-3 text-xs" onClick={() => setMode("logo")}>
                  <Icon name="star" className="h-5 w-5" /> Wappen
                </button>
                <button className="btn-ghost flex-col gap-1 py-3 text-xs" onClick={() => setMode("club_ground")}>
                  <Icon name="pin" className="h-5 w-5" /> Heimplatz
                </button>
                <button className="btn-ghost flex-col gap-1 py-3 text-xs" onClick={() => setMode("club")}>
                  <Icon name="doc" className="h-5 w-5" /> Name/Ort
                </button>
              </div>
            )}
            {mode && (
              <SuggestForm
                kind={mode}
                clubId={club.id}
                defaults={{ name: club.name, city: club.city || "" }}
                onDone={() => {
                  setMode(null);
                  setBump((b) => b + 1);
                }}
                onCancel={() => setMode(null)}
              />
            )}
            <p className="mt-2 text-[11px] text-muted">Vorschläge werden geprüft und dann für alle übernommen.</p>
          </div>
        ) : (
          <p className="mt-5 text-xs text-muted">Dieser Verein wird von Stands gepflegt (Bundesliga bis Oberliga).</p>
        )}

        {mine.length > 0 && (
          <div className="mt-4">
            <h3 className="label">Deine Vorschläge</h3>
            <ul className="space-y-1">
              {mine.map((r) => (
                <li key={r.id} className="flex justify-between rounded-lg bg-panel-2 px-3 py-1.5 text-xs">
                  <span>{KIND_LABEL[r.kind]}</span>
                  <span className={r.status === "approved" ? "text-accent" : r.status === "rejected" ? "text-danger" : "text-muted"}>
                    {r.status === "pending" ? "wird geprüft" : r.status === "approved" ? "übernommen" : "abgelehnt"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

function SuggestForm({
  kind,
  clubId,
  defaults,
  onDone,
  onCancel,
}: {
  kind: "logo" | "club_ground" | "club";
  clubId: string;
  defaults: { name: string; city: string };
  onDone: () => void;
  onCancel: () => void;
}) {
  const { session } = useStore();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [ground, setGround] = useState<string | null>(null);
  const [name, setName] = useState(defaults.name);
  const [city, setCity] = useState(defaults.city);
  const [note, setNote] = useState("");
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      let payload: Record<string, unknown> = {};
      if (kind === "logo") {
        if (!file) throw new Error("Bitte ein Bild wählen");
        const png = await toPng(file);
        const path = `requests/${session!.user.id}/${clubId}-${Date.now()}.png`;
        const up = await supabase.storage.from("club-logos").upload(path, png, { contentType: "image/png" });
        if (up.error) throw new Error(up.error.message);
        payload = { path };
      } else if (kind === "club_ground") {
        if (!ground) throw new Error("Bitte einen Platz wählen");
        payload = { stadium_id: ground };
      } else {
        payload = { name: name.trim(), city: city.trim() };
      }
      const { error } = await supabase.rpc("suggest_change", { p_kind: kind, p_club: clubId, p_stadium: null, p_payload: payload, p_note: note || null });
      if (error) throw new Error(error.message);
      setSent(true);
      setTimeout(onDone, 1200);
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }

  if (sent)
    return (
      <div className="rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm">
        <Icon name="check" className="mr-1 inline h-4 w-4 text-accent" /> Danke! Dein Vorschlag wird geprüft.
      </div>
    );

  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel-2 p-3">
      {kind === "logo" && (
        <>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-line px-3 py-3 text-sm">
            {preview ? <img src={preview} alt="" className="h-14 w-14 object-contain" /> : <Icon name="plus" className="h-6 w-6 text-muted" />}
            <span className="flex-1">{file ? file.name : "Wappen auswählen (Foto oder Bild)"}</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <label className="flex items-start gap-2 text-xs text-muted">
            <input type="checkbox" className="mt-0.5" checked={ok} onChange={(e) => setOk(e.target.checked)} />
            <span>Das ist das offizielle Wappen dieses Vereins, und ich darf das Bild hier teilen.</span>
          </label>
        </>
      )}
      {kind === "club_ground" && <GroundPicker value={ground} onChange={setGround} />}
      {kind === "club" && (
        <>
          <div>
            <label className="label">Vereinsname</label>
            <input className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Ort</label>
            <input className="input" maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} />
          </div>
        </>
      )}
      <textarea className="input min-h-14 text-sm" maxLength={500} placeholder="Hinweis für die Prüfung (optional), z. B. Quelle" value={note} onChange={(e) => setNote(e.target.value)} />
      {err && <p className="text-xs text-danger">{err}</p>}
      <div className="flex gap-2">
        <button className="btn-ghost flex-1 text-sm" onClick={onCancel}>
          Abbrechen
        </button>
        <button className="btn-primary flex-1 text-sm" disabled={busy || (kind === "logo" && (!file || !ok)) || (kind === "club_ground" && !ground)} onClick={submit}>
          {busy ? "Sende …" : "Vorschlagen"}
        </button>
      </div>
    </div>
  );
}

/** Platz korrigieren (Name, Ort, Lage per Standort) – nur Amateurplätze */
export function GroundSuggest({ stadiumId, defaults, onClose }: { stadiumId: string; defaults: { name: string; city: string }; onClose: () => void }) {
  const [name, setName] = useState(defaults.name);
  const [city, setCity] = useState(defaults.city);
  const [pos, setPos] = useState<{ lat: number; lng: number } | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  async function submit() {
    const payload: Record<string, unknown> = { name: name.trim(), city: city.trim(), ...(pos || {}) };
    const { error } = await supabase.rpc("suggest_change", { p_kind: "ground", p_club: null, p_stadium: stadiumId, p_payload: payload, p_note: note || null });
    if (error) return setMsg(error.message);
    setSent(true);
    setTimeout(onClose, 1200);
  }
  if (sent) return <p className="mt-2 rounded-xl bg-accent/10 px-3 py-2 text-sm">Danke! Dein Vorschlag wird geprüft.</p>;
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-line bg-panel-2 p-3">
      <input className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Name des Platzes" />
      <input className="input" maxLength={80} value={city} onChange={(e) => setCity(e.target.value)} placeholder="Ort" />
      <button
        type="button"
        className="btn-ghost w-full text-sm"
        onClick={() =>
          navigator.geolocation.getCurrentPosition(
            (p) => setPos({ lat: p.coords.latitude, lng: p.coords.longitude }),
            () => setMsg("Standort nicht verfügbar"),
            { enableHighAccuracy: true, timeout: 15000 },
          )
        }
      >
        <Icon name="pin" className="h-4 w-4" /> {pos ? "Lage: mein Standort" : "Lage falsch? Ich bin am Platz – Standort nehmen"}
      </button>
      <textarea className="input min-h-12 text-sm" maxLength={500} placeholder="Hinweis (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      {msg && <p className="text-xs text-danger">{msg}</p>}
      <div className="flex gap-2">
        <button className="btn-ghost flex-1 text-sm" onClick={onClose}>
          Abbrechen
        </button>
        <button className="btn-primary flex-1 text-sm" onClick={submit}>
          Vorschlagen
        </button>
      </div>
    </div>
  );
}
