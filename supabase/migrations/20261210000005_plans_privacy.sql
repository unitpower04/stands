-- Geplante Spiele ("Ich fahre hin"), Privatsphäre-Einstellungen, Konto löschen

-- ---------- Privatsphäre ----------
alter table public.profiles
  add column share_visits boolean not null default true,  -- Freunde sehen meine Spiele/Karte
  add column share_plans boolean not null default true;   -- Freunde sehen, wohin ich fahre
grant update (share_visits, share_plans) on public.profiles to authenticated;

-- Darf der aktuelle Nutzer Daten von `owner` sehen? kind = 'visits' | 'plans'
create or replace function public.can_see(owner uuid, kind text) returns boolean
language sql stable security definer set search_path = public as $$
  select owner = auth.uid()
      or (public.are_friends(auth.uid(), owner)
          and exists (select 1 from public.profiles p where p.id = owner
                      and case kind when 'plans' then p.share_plans else p.share_visits end));
$$;
revoke execute on function public.can_see(uuid, text) from public, anon;
grant execute on function public.can_see(uuid, text) to authenticated;

drop policy "besuche lesen" on public.visits;
create policy "besuche lesen" on public.visits for select using (public.can_see(user_id, 'visits'));

-- Freundesliste: Zahlen nur, wenn der Freund seine Spiele teilt
create or replace function public.friends_overview()
returns table (id uuid, display_name text, status text, direction text, stadiums bigint, games bigint, last_visit date)
language sql stable security definer set search_path = public as $$
  select p.id, p.display_name, f.status,
         case when f.requester = auth.uid() then 'out' else 'in' end as direction,
         case when f.status = 'accepted' and p.share_visits then (select count(distinct v.stadium_id) from public.visits v where v.user_id = p.id) end,
         case when f.status = 'accepted' and p.share_visits then (select count(*) from public.visits v where v.user_id = p.id) end,
         case when f.status = 'accepted' and p.share_visits then (select max(v.match_date) from public.visits v where v.user_id = p.id) end
  from public.friendships f
  join public.profiles p on p.id = case when f.requester = auth.uid() then f.addressee else f.requester end
  where auth.uid() in (f.requester, f.addressee)
  order by f.status desc, p.display_name;
$$;

-- ---------- Geplante Spiele ----------
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  external_id text not null,                 -- wie visits.external_id, z. B. 'openligadb:77262'
  league text,                               -- OpenLigaDB-Kürzel (für Ergebnis beim Umwandeln)
  stadium_id text references public.stadiums(id),
  match_date date not null,
  kickoff timestamptz,
  home_name text not null,
  away_name text not null,
  home_club_id text references public.clubs(id),
  away_club_id text references public.clubs(id),
  competition text,
  season int,
  round text,
  note text check (char_length(note) <= 300), -- z. B. "Fahre ab Hamburg, 2 Plätze frei"
  created_at timestamptz not null default now(),
  unique (user_id, external_id)
);
create index on public.plans(match_date);
create index on public.plans(external_id);
create index on public.plans(stadium_id);
create index on public.plans(home_club_id);
create index on public.plans(away_club_id);
alter table public.plans enable row level security;
create policy "plaene lesen" on public.plans for select using (public.can_see(user_id, 'plans'));
create policy "plaene anlegen" on public.plans for insert with check (user_id = auth.uid());
create policy "plaene ändern" on public.plans for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "plaene löschen" on public.plans for delete using (user_id = auth.uid());

-- ---------- Konto löschen (App-Store-Pflicht) ----------
-- Löscht den Auth-Nutzer; Profil, Besuche, Pläne, Favoriten, Freundschaften folgen per ON DELETE CASCADE.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  delete from auth.users where id = auth.uid();
end $$;
revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
