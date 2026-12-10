-- Täglicher Abgleich fussball.de → fixtures: pg_cron ruft die Edge Function "sync-fixtures" auf.
-- Das Import-Secret liegt nur in private.settings und wird im Header mitgeschickt (die Funktion prüft es zuerst).
-- Zeiten in UTC: täglich 03:17 und 21:17 (Ergebnisse, Verlegungen), montags 04:47 kompletter Suchlauf.
-- import_fixtures: zusätzlich league_links (fussball.de-Staffel an vorhandene Regionalligen hängen)
create or replace function public.import_fixtures(secret text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_l int := 0; n_s int := 0; n_c int := 0; n_f int := 0; n_d int := 0;
begin
  if secret is null or length(secret) < 24
     or secret is distinct from (select value from private.settings where key = 'import_secret') then
    raise exception 'Import nicht erlaubt';
  end if;

  insert into public.leagues (id, name, country, level, sort, active, region, fd_staffel)
  select x.id, x.name, 'DE', x.level, coalesce(x.sort, x.level * 1000), true, x.region, x.fd_staffel
  from jsonb_to_recordset(coalesce(payload->'leagues', '[]')) as x(id text, name text, level int, sort int, region text, fd_staffel text)
  on conflict (id) do update set name = excluded.name, level = excluded.level, sort = excluded.sort,
    region = excluded.region, fd_staffel = excluded.fd_staffel, active = true;
  get diagnostics n_l = row_count;

  -- nur Abgleich-Stadien überschreiben, kuratierte (source is null) bleiben unangetastet
  insert into public.stadiums (id, name, city, country, lat, lng, address, source, updated_at)
  select x.id, x.name, x.city, 'DE', x.lat, x.lng, x.address, 'fd', now()
  from jsonb_to_recordset(coalesce(payload->'stadiums', '[]')) as x(id text, name text, city text, lat float8, lng float8, address text)
  on conflict (id) do update set name = excluded.name, city = excluded.city, lat = excluded.lat, lng = excluded.lng,
    address = excluded.address, updated_at = now()
  where public.stadiums.source = 'fd';
  get diagnostics n_s = row_count;

  insert into public.clubs (id, name, short_name, city, country, league_id, stadium_id, logo_url, fd_team, active)
  select x.id, x.name, x.short_name, x.city, 'DE', x.league_id, x.stadium_id, x.logo_url, x.fd_team, true
  from jsonb_to_recordset(coalesce(payload->'clubs', '[]'))
    as x(id text, name text, short_name text, city text, league_id text, stadium_id text, logo_url text, fd_team text)
  on conflict (id) do update set name = excluded.name, league_id = excluded.league_id,
    stadium_id = coalesce(excluded.stadium_id, public.clubs.stadium_id),
    city = coalesce(excluded.city, public.clubs.city), logo_url = excluded.logo_url, fd_team = excluded.fd_team, active = true;
  get diagnostics n_c = row_count;

  update public.leagues l set fd_staffel = x.fd_staffel
  from jsonb_to_recordset(coalesce(payload->'league_links', '[]')) as x(id text, fd_staffel text)
  where l.id = x.id and l.fd_staffel is distinct from x.fd_staffel;

  update public.clubs c set fd_team = x.fd_team
  from jsonb_to_recordset(coalesce(payload->'club_links', '[]')) as x(id text, fd_team text)
  where c.id = x.id and c.fd_team is distinct from x.fd_team;

  insert into public.fixtures (id, league_id, season, match_date, kickoff, round, home_club_id, away_club_id,
    home_name, away_name, home_goals, away_goals, stadium_id, status, updated_at)
  select x.id, x.league_id, x.season, x.date,
    case when x.time is null then null else ((x.date || ' ' || x.time)::timestamp at time zone 'Europe/Berlin') end,
    x.round, x.home_club_id, x.away_club_id, x.home_name, x.away_name, x.home_goals, x.away_goals, x.stadium_id, x.status, now()
  from jsonb_to_recordset(coalesce(payload->'fixtures', '[]'))
    as x(id text, league_id text, season int, date date, time text, round text, home_club_id text, away_club_id text,
         home_name text, away_name text, home_goals int, away_goals int, stadium_id text, status text)
  on conflict (id) do update set league_id = excluded.league_id, season = excluded.season, match_date = excluded.match_date,
    kickoff = excluded.kickoff, round = excluded.round, home_club_id = excluded.home_club_id, away_club_id = excluded.away_club_id,
    home_name = excluded.home_name, away_name = excluded.away_name, home_goals = excluded.home_goals,
    away_goals = excluded.away_goals, stadium_id = coalesce(excluded.stadium_id, public.fixtures.stadium_id),
    status = excluded.status, updated_at = now();
  get diagnostics n_f = row_count;

  delete from public.fixtures f
  using jsonb_to_recordset(coalesce(payload->'replace', '[]')) as r(league_id text, season int)
  where f.league_id = r.league_id and f.season = r.season
    and not exists (select 1 from jsonb_array_elements(payload->'fixtures') e where e->>'id' = f.id);
  get diagnostics n_d = row_count;

  return jsonb_build_object('leagues', n_l, 'stadiums', n_s, 'clubs', n_c, 'fixtures', n_f, 'deleted', n_d);
end $$;
revoke execute on function public.import_fixtures(text, jsonb) from public;
grant execute on function public.import_fixtures(text, jsonb) to anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function private.trigger_fixture_sync(discover boolean default false) returns bigint
language sql security definer set search_path = public, private as $$
  select net.http_post(
    url := 'https://iwjyrsidqyjvxppxznet.supabase.co/functions/v1/sync-fixtures' || case when discover then '?discover=1' else '' end,
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-sync-key', (select value from private.settings where key = 'import_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
$$;
revoke all on function private.trigger_fixture_sync(boolean) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname in ('sync-fixtures', 'sync-fixtures-discover');
-- täglich: bekannte Staffeln (schnell); montags früh zusätzlich alle Staffeln neu suchen (Saisonwechsel, neue Ligen)
select cron.schedule('sync-fixtures', '17 3,21 * * *', 'select private.trigger_fixture_sync(false)');
select cron.schedule('sync-fixtures-discover', '47 4 * * 1', 'select private.trigger_fixture_sync(true)');
