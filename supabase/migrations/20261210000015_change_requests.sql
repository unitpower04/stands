-- Änderungsvorschläge von Nutzern für Vereine/Plätze der unteren Ligen (Wappen, Name, Ort, Heimplatz, Lage).
-- Gepflegte Vereine/Stadien (source null) sind ausgenommen. Ein Admin (profiles.is_admin) gibt frei oder lehnt ab.

alter table public.profiles add column if not exists is_admin boolean not null default false;
-- is_admin ist bewusst NICHT per Client änderbar (kein grant update)

-- erstes Konto (Betreiber) wird Admin
update public.profiles set is_admin = true where id = 'd338cb21-a1c4-429a-acf6-30737f4c76c9';

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from profiles where id = auth.uid()), false)
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Wappen-Uploads (öffentlich lesbar, Upload nur in den eigenen Ordner requests/<uid>/)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('club-logos', 'club-logos', true, 600000, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 600000, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "wappen hochladen" on storage.objects;
create policy "wappen hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'club-logos' and (storage.foldername(name))[1] = 'requests' and (storage.foldername(name))[2] = auth.uid()::text);
drop policy if exists "wappen löschen" on storage.objects;
create policy "wappen löschen" on storage.objects for delete to authenticated
  using (bucket_id = 'club-logos' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin()));

create table if not exists public.change_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  kind text not null check (kind in ('logo', 'club', 'club_ground', 'ground')),
  club_id text references public.clubs(id) on delete cascade,
  stadium_id text references public.stadiums(id) on delete cascade,
  payload jsonb not null default '{}',
  note text check (char_length(note) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  review_note text
);
create index if not exists change_requests_status_idx on public.change_requests (status, created_at);
alter table public.change_requests enable row level security;
drop policy if exists "vorschläge lesen" on public.change_requests;
create policy "vorschläge lesen" on public.change_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.change_requests from anon, authenticated;
grant select on public.change_requests to authenticated;

-- Vorschlag einreichen
create or replace function public.suggest_change(p_kind text, p_club text, p_stadium text, p_payload jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_src text; v_path text;
begin
  if auth.uid() is null then raise exception 'nicht angemeldet'; end if;
  if (select count(*) from change_requests where user_id = auth.uid() and status = 'pending') >= 30 then
    raise exception 'Du hast schon 30 offene Vorschläge – bitte warte auf die Prüfung.';
  end if;
  if p_kind in ('logo', 'club', 'club_ground') then
    select source into v_src from clubs where id = p_club;
    if not found then raise exception 'Verein unbekannt'; end if;
    if v_src is null then raise exception 'Dieser Verein wird von Stands gepflegt – Vorschläge sind nur für untere Ligen möglich.'; end if;
  elsif p_kind = 'ground' then
    select source into v_src from stadiums where id = p_stadium;
    if not found then raise exception 'Platz unbekannt'; end if;
    if v_src is null then raise exception 'Dieses Stadion wird von Stands gepflegt.'; end if;
  else
    raise exception 'Unbekannte Art';
  end if;
  if p_kind = 'logo' then
    v_path := p_payload->>'path';
    if v_path is null or v_path not like 'requests/' || auth.uid() || '/%' then raise exception 'Bild fehlt'; end if;
  elsif p_kind = 'club_ground' then
    if not exists (select 1 from stadiums where id = p_payload->>'stadium_id') then raise exception 'Platz unbekannt'; end if;
  elsif p_kind = 'club' then
    if char_length(coalesce(p_payload->>'name', '')) > 80 or char_length(coalesce(p_payload->>'city', '')) > 80 then raise exception 'zu lang'; end if;
  elsif p_kind = 'ground' then
    if char_length(coalesce(p_payload->>'name', '')) > 80 then raise exception 'zu lang'; end if;
    if p_payload ? 'lat' and ((p_payload->>'lat')::float8 not between 47 and 55.2 or (p_payload->>'lng')::float8 not between 5.5 and 15.5) then
      raise exception 'Ort liegt nicht in Deutschland';
    end if;
  end if;
  insert into change_requests (kind, club_id, stadium_id, payload, note)
  values (p_kind, case when p_kind <> 'ground' then p_club end, case when p_kind = 'ground' then p_stadium end,
          p_payload, nullif(trim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.suggest_change(text, text, text, jsonb, text) from public, anon;
grant execute on function public.suggest_change(text, text, text, jsonb, text) to authenticated;

-- Admin: freigeben (wird sofort übernommen) oder ablehnen
create or replace function public.review_change(p_id uuid, p_approve boolean, p_note text default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare r change_requests;
begin
  if not public.is_admin() then raise exception 'nur für Admins'; end if;
  select * into r from change_requests where id = p_id and status = 'pending' for update;
  if not found then return false; end if;
  if p_approve then
    if r.kind = 'logo' then
      update clubs set logo_url = 'https://iwjyrsidqyjvxppxznet.supabase.co/storage/v1/object/public/club-logos/' || (r.payload->>'path')
       where id = r.club_id;
    elsif r.kind = 'club' then
      update clubs set name = coalesce(nullif(trim(r.payload->>'name'), ''), name),
                       city = coalesce(nullif(trim(r.payload->>'city'), ''), city)
       where id = r.club_id;
    elsif r.kind = 'club_ground' then
      update clubs set stadium_id = r.payload->>'stadium_id' where id = r.club_id;
    elsif r.kind = 'ground' then
      update stadiums set name = coalesce(nullif(trim(r.payload->>'name'), ''), name),
                          city = coalesce(nullif(trim(r.payload->>'city'), ''), city),
                          lat = coalesce((r.payload->>'lat')::float8, lat),
                          lng = coalesce((r.payload->>'lng')::float8, lng)
       where id = r.stadium_id;
    end if;
    -- vom Nutzer geänderte Werte nicht beim Monatsabgleich überschreiben
    if r.kind <> 'ground' then update clubs set source = 'user' where id = r.club_id and source in ('osm', 'wd');
    else update stadiums set source = 'user' where id = r.stadium_id and source in ('osm', 'wd'); end if;
  end if;
  update change_requests set status = case when p_approve then 'approved' else 'rejected' end,
         reviewed_at = now(), review_note = nullif(trim(coalesce(p_note, '')), '')
   where id = p_id;
  -- weitere offene Wappen-Vorschläge desselben Vereins erledigen sich mit der Freigabe
  if p_approve and r.kind = 'logo' then
    update change_requests set status = 'rejected', reviewed_at = now(), review_note = 'anderes Wappen übernommen'
     where club_id = r.club_id and kind = 'logo' and status = 'pending';
  end if;
  return true;
end $$;
revoke all on function public.review_change(uuid, boolean, text) from public, anon;
grant execute on function public.review_change(uuid, boolean, text) to authenticated;

-- Übernommene Wappen darf nur noch der Admin löschen (sonst verschwände das Bild für alle).
drop policy if exists "wappen löschen" on storage.objects;
create policy "wappen löschen" on storage.objects for delete to authenticated using (
  bucket_id = 'club-logos' and (
    public.is_admin()
    or ((storage.foldername(name))[2] = auth.uid()::text
        and not exists (select 1 from public.clubs c where c.logo_url like '%/club-logos/' || name))
  )
);
-- Lesen der Objektzeilen (nötig, damit die Storage-API löschen kann); Bilder selbst sind öffentlich.
drop policy if exists "wappen lesen" on storage.objects;
create policy "wappen lesen" on storage.objects for select to authenticated using (
  bucket_id = 'club-logos' and ((storage.foldername(name))[2] = auth.uid()::text or public.is_admin())
);
