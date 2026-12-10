-- Community: Spiele, die Nutzer selbst eintragen (alles unterhalb der Ligen mit Spielplan),
-- "Ich war auch da", Besucherzahlen, Top-Besucher/Serie (nur öffentliche Profile), Erfolge,
-- von Nutzern ergänzte Vereine/Sportplätze.

-- öffentliches Profil: Name darf in Stadion-Bestenlisten erscheinen
alter table public.profiles add column if not exists public_profile boolean not null default false;
grant update (public_profile) on public.profiles to authenticated;

-- Spielzeit (Saison beginnt im Juli)
create or replace function public.season_of(d date) returns int language sql immutable as $$
  select (extract(year from d) - case when extract(month from d) < 7 then 1 else 0 end)::int
$$;

create table if not exists public.community_matches (
  id uuid primary key default gen_random_uuid(),
  match_date date not null,
  kickoff time,
  home_club_id text references public.clubs(id),
  away_club_id text references public.clubs(id),
  home_name text not null check (char_length(home_name) between 1 and 80),
  away_name text not null check (char_length(away_name) between 1 and 80),
  home_goals smallint check (home_goals between 0 and 99),
  away_goals smallint check (away_goals between 0 and 99),
  stadium_id text references public.stadiums(id),
  competition text check (char_length(competition) <= 80),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_matches_date_idx on public.community_matches (match_date);
create index if not exists community_matches_stadium_idx on public.community_matches (stadium_id, match_date);
create index if not exists community_matches_home_idx on public.community_matches (home_club_id, match_date);
create unique index if not exists community_matches_dedupe on public.community_matches
  (match_date, lower(home_name), lower(away_name));

alter table public.community_matches enable row level security;
drop policy if exists "spiele lesen" on public.community_matches;
create policy "spiele lesen" on public.community_matches for select to authenticated using (true);
drop policy if exists "spiele ändern" on public.community_matches;
create policy "spiele ändern" on public.community_matches for update to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid());
-- Anlegen nur über create_match (Dubletten-Abgleich), Löschen nur über delete_match
revoke insert, delete on public.community_matches from anon, authenticated;
grant select on public.community_matches to authenticated;
grant update (match_date, kickoff, home_goals, away_goals, stadium_id, competition) on public.community_matches to authenticated;

-- Korrekturen des Erstellers an alle Besuche dieses Spiels weitergeben
create or replace function private.community_match_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  update public.visits v set match_date = new.match_date, kickoff = new.kickoff, home_goals = new.home_goals,
         away_goals = new.away_goals, stadium_id = new.stadium_id, competition = new.competition,
         season = public.season_of(new.match_date)
   where v.external_id = 'um:' || new.id;
  return new;
end $$;
drop trigger if exists community_match_changed on public.community_matches;
create trigger community_match_changed before update on public.community_matches
  for each row execute function private.community_match_changed();

-- Spiel anlegen oder vorhandenes (gleicher Tag, gleiche Paarung bzw. gleicher Heimverein + Platz) zurückgeben
create or replace function public.create_match(
  p_date date, p_home text, p_away text, p_home_id text default null, p_away_id text default null,
  p_stadium text default null, p_hg int default null, p_ag int default null, p_competition text default null,
  p_kickoff time default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_new boolean := false;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if p_date > current_date + 1 then raise exception 'Spiel liegt in der Zukunft'; end if;
  if (select count(*) from community_matches where created_by = auth.uid() and created_at > now() - interval '1 day') >= 50 then
    raise exception 'Zu viele neue Spiele heute';
  end if;
  select id into v_id from community_matches m
   where m.match_date = p_date
     and ((lower(m.home_name) = lower(trim(p_home)) and lower(m.away_name) = lower(trim(p_away)))
       or (p_home_id is not null and m.home_club_id = p_home_id and p_away_id is not null and m.away_club_id = p_away_id))
   limit 1;
  if v_id is null then
    insert into community_matches (match_date, kickoff, home_club_id, away_club_id, home_name, away_name,
                                   home_goals, away_goals, stadium_id, competition)
    values (p_date, p_kickoff, p_home_id, p_away_id, trim(p_home), trim(p_away), p_hg, p_ag,
            p_stadium, nullif(trim(coalesce(p_competition, '')), ''))
    returning id into v_id;
    v_new := true;
    -- Heimverein ohne Platz: den Platz dieses Spiels übernehmen
    if p_home_id is not null and p_stadium is not null then
      update clubs set stadium_id = p_stadium where id = p_home_id and stadium_id is null;
    end if;
  end if;
  return jsonb_build_object('id', v_id, 'created', v_new);
end $$;
revoke all on function public.create_match(date, text, text, text, text, text, int, int, text, time) from public, anon;
grant execute on function public.create_match(date, text, text, text, text, text, int, int, text, time) to authenticated;

-- Ersteller darf sein Spiel löschen, solange niemand sonst dabei war
create or replace function public.delete_match(p_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from visits where external_id = 'um:' || p_id and user_id <> auth.uid()) then return false; end if;
  delete from visits where external_id = 'um:' || p_id and user_id = auth.uid();
  delete from community_matches where id = p_id and created_by = auth.uid();
  return found;
end $$;
revoke all on function public.delete_match(uuid) from public, anon;
grant execute on function public.delete_match(uuid) to authenticated;

-- Wie viele waren bei diesen Spielen? (nur Zahlen, keine Namen)
create or replace function public.attendance(p_ext text[]) returns table (external_id text, n int)
language sql stable security definer set search_path = public as $$
  select v.external_id, count(distinct v.user_id)::int from visits v
   where v.external_id = any(p_ext[1:500]) group by v.external_id
$$;
revoke all on function public.attendance(text[]) from public, anon;
grant execute on function public.attendance(text[]) to authenticated;

-- Statistik zu einem Spiel/Stadion: Besucherzahl, Top-Besucher und längste Saison-Serie (nur öffentliche Profile)
create or replace function public.ground_stats(p_stadium text, p_ext text default null) returns jsonb
language sql stable security definer set search_path = public as $$
  with vis as (
    select v.user_id, v.match_date from visits v where p_stadium is not null and v.stadium_id = p_stadium
  ), pub as (
    select vis.* from vis join profiles p on p.id = vis.user_id where p.public_profile
  ), top as (
    select user_id, count(*)::int n from pub group by user_id order by n desc, min(match_date) limit 1
  ), s as (
    select distinct user_id, public.season_of(match_date) season from pub
  ), g as (
    select user_id, season, season - row_number() over (partition by user_id order by season) grp from s
  ), streak as (
    select user_id, count(*)::int n, min(season) von, max(season) bis from g group by user_id, grp
     order by n desc, bis desc limit 1
  )
  select jsonb_build_object(
    'match', (select count(distinct user_id) from visits where p_ext is not null and external_id = p_ext),
    'visitors', (select count(distinct user_id) from vis),
    'visits', (select count(*) from vis),
    'me', (select count(*) from vis where user_id = auth.uid()),
    'top', (select jsonb_build_object('name', p.display_name, 'n', t.n, 'me', t.user_id = auth.uid())
              from top t join profiles p on p.id = t.user_id),
    'streak', (select jsonb_build_object('name', p.display_name, 'n', st.n, 'von', st.von, 'bis', st.bis, 'me', st.user_id = auth.uid())
                 from streak st join profiles p on p.id = st.user_id where st.n >= 2)
  )
$$;
revoke all on function public.ground_stats(text, text) from public, anon;
grant execute on function public.ground_stats(text, text) to authenticated;

-- Von Nutzern ergänzte Vereine und Sportplätze (bleiben erhalten, auch wenn der Monatsabgleich sie nicht kennt)
create or replace function public.add_ground(p_name text, p_city text, p_lat float8, p_lng float8) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if char_length(trim(p_name)) not between 3 and 80 then raise exception 'Name zu kurz/lang'; end if;
  if p_lat not between 47 and 55.2 or p_lng not between 5.5 and 15.5 then raise exception 'Ort liegt nicht in Deutschland'; end if;
  if (select count(*) from stadiums where created_by = auth.uid() and last_seen > now() - interval '1 day') >= 20 then
    raise exception 'Zu viele neue Plätze heute';
  end if;
  -- gleicher Name in 300 m → vorhandenen nehmen
  select id into v_id from stadiums
   where lower(name) = lower(trim(p_name)) and private.km(lat, lng, p_lat, p_lng) < 0.3 limit 1;
  if v_id is not null then return v_id; end if;
  v_id := 'u-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  insert into stadiums (id, name, city, country, lat, lng, bearing, source, active, created_by, last_seen)
  values (v_id, trim(p_name), nullif(trim(coalesce(p_city, '')), ''), 'DE', p_lat, p_lng, 0, 'user', true, auth.uid(), now());
  return v_id;
end $$;
revoke all on function public.add_ground(text, text, float8, float8) from public, anon;
grant execute on function public.add_ground(text, text, float8, float8) to authenticated;

create or replace function public.add_club(p_name text, p_city text, p_stadium text default null) returns text
language plpgsql security definer set search_path = public as $$
declare v_id text;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if char_length(trim(p_name)) not between 2 and 80 then raise exception 'Name zu kurz/lang'; end if;
  if (select count(*) from clubs where created_by = auth.uid() and last_seen > now() - interval '1 day') >= 30 then
    raise exception 'Zu viele neue Vereine heute';
  end if;
  select id into v_id from clubs where lower(name) = lower(trim(p_name))
     and (p_city is null or city is null or lower(city) = lower(trim(p_city))) limit 1;
  if v_id is not null then return v_id; end if;
  v_id := 'u-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  insert into clubs (id, name, city, country, stadium_id, source, active, created_by, last_seen)
  values (v_id, trim(p_name), nullif(trim(coalesce(p_city, '')), ''), 'DE', p_stadium, 'user', true, auth.uid(), now());
  return v_id;
end $$;
revoke all on function public.add_club(text, text, text) from public, anon;
grant execute on function public.add_club(text, text, text) to authenticated;

-- Erfolge (Definition in der App, hier nur wann freigeschaltet)
create table if not exists public.achievements (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  key text not null check (char_length(key) <= 60),
  unlocked_at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.achievements enable row level security;
drop policy if exists "erfolge lesen" on public.achievements;
create policy "erfolge lesen" on public.achievements for select to authenticated
  using (user_id = auth.uid() or public.can_see(user_id, 'visits'));
drop policy if exists "erfolge anlegen" on public.achievements;
create policy "erfolge anlegen" on public.achievements for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "erfolge löschen" on public.achievements;
create policy "erfolge löschen" on public.achievements for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.achievements to authenticated;
