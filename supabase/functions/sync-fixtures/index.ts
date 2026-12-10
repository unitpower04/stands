// Edge Function: nächtlicher Abgleich fussball.de → Supabase (per pg_cron, siehe Migration amateur_sync_cron).
// Der Aufrufer schickt das Import-Secret im Header x-sync-key; es wird vor dem Abruf an der Datenbank geprüft.
// Die Logik liegt in scripts/lib (fd-sync.mjs, fd-discover.mjs, fussballde.mjs) und wird beim Deploy hierher kopiert.
import { runSync } from "./fd-sync.mjs";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

Deno.serve(async (req) => {
  const secret = req.headers.get("x-sync-key") || "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_ANON_KEY")!;
  const check = await fetch(`${url}/rest/v1/rpc/import_fixtures`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ secret, payload: {} }),
  });
  if (!check.ok) return new Response("forbidden", { status: 403 });

  const params = new URL(req.url).searchParams;
  const maxLevel = Number(params.get("level") || 5);
  const fromDb = params.get("discover") !== "1"; // täglich: bekannte Staffeln aus der DB; montags: alles neu suchen
  EdgeRuntime.waitUntil(
    runSync({ url, key, secret, maxLevel, fromDb, maxVenues: 30, timeBudgetMs: 90_000 }).catch((e) => console.error("sync failed", e)),
  );
  return new Response(JSON.stringify({ started: true, maxLevel, fromDb }), { status: 202, headers: { "Content-Type": "application/json" } });
});
