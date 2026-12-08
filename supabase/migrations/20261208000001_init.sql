-- Stands – Grundschema
-- Stammdaten (Ligen, Vereine, Stadien) sind für alle lesbar und werden nur per Import (Service/SQL) geschrieben.
-- Nutzerdaten (Profile, Favoriten, Besuche, Freundschaften) sind per RLS geschützt.

-- ---------- Stammdaten ----------
create table public.leagues (
  id text primary key,                 -- z. B. 'de-bl1'
  name text not null,
  country text not null,               -- ISO-3166 Alpha-2
  level int not null,                  -- 1 = höchste Spielklasse
  openligadb text,                     -- Kürzel bei OpenLigaDB (bl1, bl2, bl3 …)
  sort int not null default 0,
  active boolean not null default true
);

create table public.stadiums (
  id text primary key,                 -- stabiler Slug, z. B. 'allianz-arena'
  name text not null,
  city text,
  country text not null,
  lat double precision not null,
  lng double precision not null,
  bearing int not null default 0,      -- Ausrichtung des Spielfelds (Kamera)
  capacity int,
  opened int,
  architect text,
  owner text,
  cost_eur bigint,
  address text,
  website text,
  wikidata text unique,
  wikipedia_de text,
  commons_category text,
  image text,                          -- Dateiname auf Wikimedia Commons
  model jsonb,                         -- GeoJSON FeatureCollection (k: stand|roof|pitch, h, b)
  model_source text,                   -- 'osm' | 'generated'
  updated_at timestamptz not null default now()
);

create table public.clubs (
  id text primary key,                 -- stabiler Slug
  name text not null,
  short_name text,
  city text,
  country text not null,
  league_id text references public.leagues(id),
  stadium_id text references public.stadiums(id),
  color_primary text,
  color_secondary text,
  logo_url text,
  openligadb_id int unique,
  wikidata text,
  active boolean not null default true
);
create index on public.clubs(league_id);
create index on public.clubs(stadium_id);

alter table public.leagues enable row level security;
alter table public.stadiums enable row level security;
alter table public.clubs enable row level security;
create policy "leagues lesbar" on public.leagues for select using (true);
create policy "stadiums lesbar" on public.stadiums for select using (true);
create policy "clubs lesbar" on public.clubs for select using (true);

-- ---------- Profile ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  friend_code text not null unique,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create or replace function public.gen_friend_code() returns text
language plpgsql set search_path = public as $$
declare c text;
begin
  loop
    -- ohne verwechselbare Zeichen (0/O, 1/I)
    c := (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 6));
    exit when not exists (select 1 from public.profiles where friend_code = c);
  end loop;
  return c;
end $$;

-- Registrierung: E-Mail direkt bestätigen (kein Mailversand nötig), Profil anlegen
create or replace function public.before_user_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end $$;
create trigger before_user_insert before insert on auth.users
  for each row execute function public.before_user_insert();

create or replace function public.after_user_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, friend_code)
  values (
    new.id,
    left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), split_part(new.email, '@', 1)), 40),
    public.gen_friend_code()
  );
  return new;
end $$;
create trigger after_user_insert after insert on auth.users
  for each row execute function public.after_user_insert();

-- ---------- Freundschaften ----------
create table public.friendships (
  requester uuid not null references public.profiles(id) on delete cascade,
  addressee uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);
create index on public.friendships(addressee);
alter table public.friendships enable row level security;
create policy "eigene Freundschaften sehen" on public.friendships for select
  using (auth.uid() in (requester, addressee));

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friendships
    where status = 'accepted'
      and ((requester = a and addressee = b) or (requester = b and addressee = a))
  );
$$;

-- Profile: eigenes + Freunde + offene Anfragen sichtbar
create policy "profile sichtbar" on public.profiles for select using (
  id = auth.uid()
  or public.are_friends(auth.uid(), id)
  or exists (select 1 from public.friendships f
             where (f.requester = auth.uid() and f.addressee = profiles.id)
                or (f.addressee = auth.uid() and f.requester = profiles.id))
);
create policy "eigenes profil ändern" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
-- friend_code darf nicht vom Client geändert werden
revoke update on public.profiles from authenticated, anon;
grant update (display_name) on public.profiles to authenticated;

-- ---------- Lieblingsvereine ----------
create table public.favorite_clubs (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  club_id text not null references public.clubs(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, club_id)
);
alter table public.favorite_clubs enable row level security;
create policy "favoriten lesen" on public.favorite_clubs for select
  using (user_id = auth.uid() or public.are_friends(auth.uid(), user_id));
create policy "favoriten anlegen" on public.favorite_clubs for insert with check (user_id = auth.uid());
create policy "favoriten löschen" on public.favorite_clubs for delete using (user_id = auth.uid());

-- ---------- Besuche (Spiele, bei denen man war) ----------
create table public.visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  stadium_id text references public.stadiums(id),
  match_date date not null,
  kickoff timestamptz,
  home_name text not null,
  away_name text not null,
  home_club_id text references public.clubs(id),
  away_club_id text references public.clubs(id),
  home_goals int check (home_goals between 0 and 99),
  away_goals int check (away_goals between 0 and 99),
  competition text,
  season int,
  round text,
  source text not null default 'manual',     -- 'openligadb' | 'manual'
  external_id text,                          -- z. B. 'openligadb:77262'
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  unique (user_id, external_id)
);
create index on public.visits(user_id, match_date desc);
create index on public.visits(stadium_id);
create index on public.visits(home_club_id);
create index on public.visits(away_club_id);
create index on public.favorite_clubs(club_id);
alter table public.visits enable row level security;
create policy "besuche lesen" on public.visits for select
  using (user_id = auth.uid() or public.are_friends(auth.uid(), user_id));
create policy "besuche anlegen" on public.visits for insert with check (user_id = auth.uid());
create policy "besuche ändern" on public.visits for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "besuche löschen" on public.visits for delete using (user_id = auth.uid());

-- ---------- RPCs Freunde ----------
create or replace function public.send_friend_request(code text) returns text
language plpgsql security definer set search_path = public as $$
declare other uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  select id into other from public.profiles where friend_code = upper(trim(code));
  if other is null then raise exception 'Kein Nutzer mit diesem Code gefunden'; end if;
  if other = auth.uid() then raise exception 'Das ist dein eigener Code'; end if;
  if public.are_friends(auth.uid(), other) then return 'already'; end if;
  -- Gegenanfrage vorhanden? Dann direkt annehmen
  if exists (select 1 from public.friendships where requester = other and addressee = auth.uid()) then
    update public.friendships set status = 'accepted' where requester = other and addressee = auth.uid();
    return 'accepted';
  end if;
  insert into public.friendships (requester, addressee) values (auth.uid(), other)
  on conflict do nothing;
  return 'sent';
end $$;

create or replace function public.respond_friend_request(other uuid, accept boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if accept then
    update public.friendships set status = 'accepted'
     where requester = other and addressee = auth.uid() and status = 'pending';
  else
    delete from public.friendships where requester = other and addressee = auth.uid() and status = 'pending';
  end if;
end $$;

create or replace function public.remove_friend(other uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.friendships
   where (requester = auth.uid() and addressee = other) or (requester = other and addressee = auth.uid());
end $$;

-- Freundesliste inkl. Statistik (Stadien, Spiele) und offener Anfragen
create or replace function public.friends_overview()
returns table (id uuid, display_name text, status text, direction text, stadiums bigint, games bigint, last_visit date)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, f.status,
         case when f.requester = auth.uid() then 'out' else 'in' end as direction,
         case when f.status = 'accepted' then (select count(distinct v.stadium_id) from public.visits v where v.user_id = p.id) else null end,
         case when f.status = 'accepted' then (select count(*) from public.visits v where v.user_id = p.id) else null end,
         case when f.status = 'accepted' then (select max(v.match_date) from public.visits v where v.user_id = p.id) else null end
  from public.friendships f
  join public.profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee)
  order by f.status desc, p.display_name;
$$;

-- Ausführungsrechte: nur angemeldete Nutzer
revoke execute on function public.send_friend_request(text) from public, anon;
revoke execute on function public.respond_friend_request(uuid, boolean) from public, anon;
revoke execute on function public.remove_friend(uuid) from public, anon;
revoke execute on function public.friends_overview() from public, anon;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.friends_overview() to authenticated;
revoke execute on function public.gen_friend_code() from public, anon, authenticated;
revoke execute on function public.before_user_insert() from public, anon, authenticated;
revoke execute on function public.after_user_insert() from public, anon, authenticated;
