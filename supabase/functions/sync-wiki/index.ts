// Edge Function: Wappen, Wikipedia-Artikel und Stadion-Infos (Wikipedia/Wikidata) für noch nicht geprüfte Vereine.
// Täglich per pg_cron (Migration club_wiki_cron); Header x-sync-key = Import-Secret.
// Logik: scripts/lib/wiki-enrich.mjs (wird beim Deploy hierher kopiert, npm run fn:copy).
import { runWikiEnrich } from "./wiki-enrich.mjs";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };

Deno.serve(async (req) => {
  const secret = req.headers.get("x-sync-key") || "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_ANON_KEY")!;
  const check = await fetch(`${url}/rest/v1/rpc/import_wiki`, {
    method: "POST",
    headers: { apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ secret, payload: {} }),
  });
  if (!check.ok) return new Response("forbidden", { status: 403 });
  EdgeRuntime.waitUntil(runWikiEnrich({ url, key, secret, timeBudgetMs: 120_000 }).catch((e) => console.error("wiki failed", e)));
  return new Response(JSON.stringify({ started: true }), { status: 202, headers: { "Content-Type": "application/json" } });
});
