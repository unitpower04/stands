-- Wappen aus dem Artikelbild der deutschen Wikipedia (für Vereine mit Artikel, aber ohne Wappen bei Wikidata).
-- Läuft in der Datenbank (pg_net), je Durchgang bis zu 5 Abfragen à 50 Artikel; jeder Verein wird einmal geprüft (wiki_checked).
create table if not exists private.logo_requests (req bigint primary key, titles text[] not null, created timestamptz not null default now());

create or replace function private.logo_tick() returns text
language plpgsql security definer set search_path = public, private as $$
declare r record; j jsonb; p jsonb; k int := 0; sent int := 0; t text[];
begin
  -- fertige Antworten auswerten
  for r in select lr.req, lr.titles, h.status_code, h.content from private.logo_requests lr join net._http_response h on h.id = lr.req loop
    if r.status_code = 200 then
      j := r.content::jsonb;
      for p in select * from jsonb_array_elements(coalesce(j->'query'->'pages', '[]')) loop
        if p->>'pageimage' ~* '(logo|wappen|emblem|signet|vereinslogo|\.svg)' and p->'thumbnail'->>'source' is not null then
          update clubs set logo_url = p->'thumbnail'->>'source'
          where logo_url is null and wikipedia_de in (p->>'title', coalesce((select x->>'from' from jsonb_array_elements(coalesce(j->'query'->'redirects', '[]')) x where x->>'to' = p->>'title' limit 1), ''));
          k := k + 1;
        end if;
      end loop;
      update clubs set wiki_checked = now() where wikipedia_de = any(r.titles) and wiki_checked is null;
    end if;
    delete from private.logo_requests where req = r.req;
  end loop;
  delete from private.logo_requests where created < now() - interval '2 hours';
  if exists (select 1 from private.logo_requests) then return 'waiting'; end if;
  -- neue Abfragen
  for t in
    select array_agg(distinct title) from (
      select wikipedia_de title, row_number() over (order by wikipedia_de) rn
      from (select distinct wikipedia_de from clubs where logo_url is null and wikipedia_de is not null and wiki_checked is null and active) x
      limit 250) y group by (rn - 1) / 50
  loop
    insert into private.logo_requests (req, titles) values (
      net.http_get('https://de.wikipedia.org/w/api.php', params := jsonb_build_object(
        'action', 'query', 'format', 'json', 'formatversion', '2', 'prop', 'pageimages', 'piprop', 'thumbnail|name',
        'pithumbsize', '120', 'redirects', '1', 'titles', array_to_string(t, '|')),
        headers := '{"User-Agent":"StandsApp/1.0 (groundhopping app; club crest sync)"}'::jsonb, timeout_milliseconds := 60000),
      t);
    sent := sent + 1;
  end loop;
  return format('logos %s, neue Abfragen %s', k, sent);
end $$;
revoke all on function private.logo_tick() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'logo-sync';
select cron.schedule('logo-sync', '*/10 * * * *', 'select private.logo_tick()');

-- bei Einführung: Vereine ohne Wappen erneut prüfen
update public.clubs set wiki_checked = null where logo_url is null and wikipedia_de is not null;
