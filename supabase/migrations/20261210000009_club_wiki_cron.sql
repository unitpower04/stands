-- Täglich Wappen/Wikipedia/Stadion-Infos für neue Vereine nachschlagen (Edge Function sync-wiki, ~2 min pro Lauf).
create or replace function private.trigger_wiki_sync() returns bigint
language sql security definer set search_path = public, private as $$
  select net.http_post(
    url := 'https://iwjyrsidqyjvxppxznet.supabase.co/functions/v1/sync-wiki',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-sync-key', (select value from private.settings where key = 'import_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
$$;
revoke all on function private.trigger_wiki_sync() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'sync-wiki';
select cron.schedule('sync-wiki', '37 5 * * *', 'select private.trigger_wiki_sync()');
