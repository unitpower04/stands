-- Aufräumen nach dem Katalog-Abgleich: Vereinsheim-Namen, Bolzplätze, Vereine ohne Platz per Namensgleichheit verknüpfen

create or replace function private.clean_club_name(n text) returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(n,
    '^\s*(vereinsheim|clubhaus|sportheim|vereinsgaststätte|vereinslokal)\s+(des\s+|der\s+)?', '', 'i'),
    '\s*[-–(,]\s*[^-–(,]*(platz|stadion|sportanlage|gelände|sportgelände|vereinsheim|clubhaus)[^-–(,]*\)?\s*$', '', 'i'),
    '\s+e\.\s?V\.?\s*$', '', 'i'))
$$;

-- Kein Vereinsplatz: Bolzplätze, Schulhöfe, Soccer-Käfige, Mini-Spielfelder …
create or replace function private.junk_ground(n text) returns boolean language sql immutable as $$
  select n ~* '(bolzplatz|bolzer|spielplatz|schulhof|schule|kita|kindergarten|soccer|käfig|funcourt|minispielfeld|mini-spielfeld|kleinspielfeld|beach|streetsoccer|bolz|jugendzentrum|kleinfeld|wilden kerle)'
$$;

-- Platznamen säubern ("SV Blau-Weiss Emden-Borssum e.V. (Platz 2)" → "SV Blau-Weiss Emden-Borssum")
create or replace function private.clean_ground_name(n text) returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(n, '\s*\((platz|feld|kunstrasen|rasen|nebenplatz|hauptplatz)[^)]*\)\s*$', '', 'i'), '\s+e\.\s?V\.?', '', 'i'))
$$;

-- Vereine ohne Platz: Sportplatz in der Nähe (oder eindeutig per Name) verknüpfen
create or replace function private.link_clubs_to_grounds() returns int
language plpgsql security definer set search_path = public, private as $$
declare k int := 0; rec record; v_sid text; cnt int;
begin
  create temp table sn on commit drop as
    select id, ' ' || private.norm_club(name) || ' ' n from stadiums where active and source = 'osm';
  for rec in select id, name, private.norm_club(name) norm from clubs
             where stadium_id is null and country = 'DE' and active and source in ('wd', 'osm', 'user') loop
    continue when length(rec.norm) < 4;
    select count(*), min(id) into cnt, v_sid from sn where n like ('% ' || rec.norm || ' %');
    if cnt = 1 then
      update clubs set stadium_id = v_sid where id = rec.id;
      k := k + 1;
    end if;
  end loop;
  return k;
end $$;
revoke all on function private.link_clubs_to_grounds() from public, anon, authenticated;

-- nach jedem Abgleich: Namen säubern, Bolzplätze ausblenden, Vereine mit Plätzen verknüpfen
create or replace function private.catalog_cleanup() returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare a int; b int; c int;
begin
  update clubs set name = private.clean_club_name(name) where source = 'osm' and name <> private.clean_club_name(name);
  update clubs set active = false where source = 'osm' and active and (length(private.norm_club(name)) < 3 or name ~* '^(vereinsheim|clubhaus|sportheim|sportplatz)$');
  get diagnostics a = row_count;
  update stadiums set active = false where source = 'osm' and active and private.junk_ground(name);
  get diagnostics b = row_count;
  update stadiums set name = private.clean_ground_name(name) where source = 'osm' and name <> private.clean_ground_name(name);
  c := private.link_clubs_to_grounds();
  return jsonb_build_object('clubs_hidden', a, 'grounds_hidden', b, 'clubs_linked', c);
end $$;
revoke all on function private.catalog_cleanup() from public, anon, authenticated;

create or replace function private.catalog_tick() returns text
language plpgsql security definer set search_path = public, private as $$
declare r private.catalog_runs; ready int; res jsonb;
begin
  select * into r from private.catalog_runs where status = 'fetching' order by id desc limit 1;
  if found then
    select count(*) into ready from net._http_response where id in (r.wd_req, r.osm_clubs_req, r.osm_grounds_req);
    if ready = 3 then
      begin
        res := private.catalog_process(r.wd_req, r.osm_clubs_req, r.osm_grounds_req);
        res := res || private.catalog_cleanup();
        update private.catalog_runs set status = 'done', finished = now(), result = res where id = r.id;
        return 'done ' || res::text;
      exception when others then
        update private.catalog_runs set status = 'failed', finished = now(), result = jsonb_build_object('error', sqlerrm) where id = r.id;
        return 'failed ' || sqlerrm;
      end;
    elsif r.started < now() - interval '1 hour' then
      update private.catalog_runs set status = 'failed', finished = now(), result = '{"error":"timeout"}' where id = r.id;
      return 'timeout';
    end if;
    return 'waiting';
  end if;
  if exists (select 1 from private.catalog_runs where status = 'done' and started > now() - interval '30 days')
     or exists (select 1 from private.catalog_runs where status = 'failed' and started > now() - interval '6 hours') then
    return 'idle';
  end if;
  perform private.catalog_start();
  return 'started';
end $$;
revoke all on function private.catalog_tick() from public, anon, authenticated;

-- Bestand bereinigen
select private.catalog_cleanup();
