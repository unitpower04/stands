-- Alle deutschen Fußballvereine und Sportplätze aus freien Quellen (rechtlich unbedenklich):
--   Wikidata (CC0): Vereine mit Wikipedia-Artikel, Wappen, Heimspielstätte
--   OpenStreetMap (ODbL, Namensnennung "© OpenStreetMap-Mitwirkende"): Sportplätze/Stadien und Vereine
-- Läuft komplett in der Datenbank (pg_net + pg_cron), monatlich. Neue Einträge werden angelegt, verschwundene nur
-- ausgeblendet (active = false) – nie gelöscht, damit Stadionbesuche erhalten bleiben.

alter table public.stadiums add column if not exists osm_id text unique;
alter table public.stadiums add column if not exists active boolean not null default true;
alter table public.stadiums add column if not exists last_seen timestamptz;
alter table public.stadiums add column if not exists created_by uuid references auth.users(id) on delete set null;
create index if not exists stadiums_lat on public.stadiums(lat);
create index if not exists stadiums_wikidata on public.stadiums(wikidata);

alter table public.clubs add column if not exists source text;          -- null = gepflegt, fd, wd, osm, user
alter table public.clubs add column if not exists osm_id text unique;
alter table public.clubs add column if not exists last_seen timestamptz;
alter table public.clubs add column if not exists created_by uuid references auth.users(id) on delete set null;
create index if not exists clubs_wikidata on public.clubs(wikidata);

create schema if not exists private;

create or replace function private.km(lat1 float8, lng1 float8, lat2 float8, lng2 float8) returns float8
language sql immutable as $$
  select sqrt(power((lng2 - lng1) * cos(radians((lat1 + lat2) / 2)), 2) + power(lat2 - lat1, 2)) * 111.195
$$;

create or replace function private.urldecode(s text) returns text language plpgsql immutable as $$
declare r bytea := ''::bytea; i int := 1; c text;
begin
  if s is null then return null; end if;
  while i <= length(s) loop
    c := substr(s, i, 1);
    if c = '%' and i + 2 <= length(s) and substr(s, i + 1, 2) ~ '^[0-9A-Fa-f]{2}$' then
      r := r || decode(substr(s, i + 1, 2), 'hex'); i := i + 3;
    else
      r := r || convert_to(c, 'UTF8'); i := i + 1;
    end if;
  end loop;
  return convert_from(r, 'UTF8');
end $$;

-- Vereinsname vergleichbar machen ("1. FC Kaan-Marienborn 07 e.V." ~ "Kaan Marienborn")
create or replace function private.norm_club(n text) returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(regexp_replace(
    replace(translate(lower(coalesce(n, '')), 'äöüéèáà', 'aoueeaa'), 'ß', 'ss'),
    '\m(e\.?\s?v|ev|1[89]\d\d|20\d\d|\d+|fc|sv|sc|tsv|vfb|vfl|fsv|spvgg|spvg|tus|ssv|sg|bsv|fv|vfr|tsg|djk|sportverein|sportclub|fussballclub|fussballverein|turnverein|verein|e|von|der|und)\M', ' ', 'g'),
    '[^a-z0-9]+', ' ', 'g'), '\s+', ' ', 'g'))
$$;

-- OSM-Vereinsnamen säubern ("FSV Wehringen - Fußballplatz" → "FSV Wehringen")
create or replace function private.clean_club_name(n text) returns text language sql immutable as $$
  select trim(regexp_replace(regexp_replace(n, '\s*[-–(,]\s*[^-–(,]*(platz|stadion|sportanlage|gelände|sportgelände|vereinsheim|clubhaus)[^-–(,]*\)?\s*$', '', 'i'), '\s+e\.\s?V\.?\s*$', '', 'i'))
$$;

create table if not exists private.catalog_runs (
  id serial primary key,
  started timestamptz not null default now(),
  wd_req bigint, osm_clubs_req bigint, osm_grounds_req bigint,
  status text not null default 'fetching',  -- fetching | done | failed
  finished timestamptz,
  result jsonb
);

create or replace function private.catalog_start() returns int
language plpgsql security definer set search_path = public, private as $$
declare r int; ua jsonb := '{"User-Agent":"StandsApp/1.0 (groundhopping app; monthly catalog sync)"}';
  overpass text := 'https://maps.mail.ru/osm/tools/overpass/api/interpreter';
  area text := '[out:json][timeout:600];area["ISO3166-1"="DE"][admin_level=2]->.de;';
begin
  insert into private.catalog_runs (wd_req, osm_clubs_req, osm_grounds_req) values (
    net.http_get('https://query.wikidata.org/sparql', params := jsonb_build_object('format', 'json', 'query', $q$SELECT ?club (SAMPLE(?l) AS ?name) (SAMPLE(?art) AS ?article) (SAMPLE(?logo) AS ?logo) (SAMPLE(?venue) AS ?venue) (SAMPLE(?vl) AS ?venueName) (SAMPLE(?vart) AS ?venueArticle) (SAMPLE(?vc) AS ?venueCoord) (SAMPLE(?vimg) AS ?venueImage) (SAMPLE(?vcap) AS ?venueCap) (SAMPLE(?cc) AS ?coord) (SAMPLE(?city) AS ?cityName) (SAMPLE(?dis) AS ?dissolved) WHERE {
 ?club wdt:P31 wd:Q476028; wdt:P17 wd:Q183.
 OPTIONAL { ?club rdfs:label ?l FILTER(LANG(?l)="de") }
 OPTIONAL { ?a schema:about ?club; schema:isPartOf <https://de.wikipedia.org/>; schema:name ?art }
 OPTIONAL { ?club wdt:P154 ?logo }
 OPTIONAL { ?club wdt:P115 ?venue. OPTIONAL { ?venue rdfs:label ?vl FILTER(LANG(?vl)="de") } OPTIONAL { ?venue wdt:P625 ?vc } OPTIONAL { ?venue wdt:P18 ?vimg } OPTIONAL { ?venue wdt:P1083 ?vcap } OPTIONAL { ?va schema:about ?venue; schema:isPartOf <https://de.wikipedia.org/>; schema:name ?vart } }
 OPTIONAL { ?club wdt:P625 ?cc }
 OPTIONAL { ?club wdt:P159|wdt:P131 ?c. ?c rdfs:label ?city FILTER(LANG(?city)="de") }
 OPTIONAL { ?club wdt:P576 ?dis }
} GROUP BY ?club$q$), headers := ua || '{"Accept":"application/sparql-results+json"}', timeout_milliseconds := 180000),
    net.http_get(overpass, params := jsonb_build_object('data', area || 'nwr["club"="sport"]["sport"~"soccer"](area.de);out center tags;'), headers := ua, timeout_milliseconds := 900000),
    net.http_get(overpass, params := jsonb_build_object('data', area || '(nwr["leisure"~"^(stadium|sports_centre)$"]["sport"~"soccer"](area.de);nwr["leisure"="pitch"]["sport"~"soccer"]["name"](area.de););out center tags;'), headers := ua, timeout_milliseconds := 900000)
  ) returning id into r;
  return r;
end $$;

-- Antworten einer Abfrage verarbeiten (oder mit Daten aus beliebigen Antwort-IDs, z. B. für den ersten Import)
create or replace function private.catalog_process(p_wd bigint, p_clubs bigint, p_grounds bigint) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare
  v_start timestamptz := now();
  v_wd jsonb; v_cl jsonb; v_gr jsonb;
  n jsonb := '{}';
  rec record; v_sid text; v_cid text; k int;
begin
  select content::jsonb into v_wd from net._http_response where id = p_wd and status_code = 200;
  select content::jsonb into v_cl from net._http_response where id = p_clubs and status_code = 200;
  select content::jsonb into v_gr from net._http_response where id = p_grounds and status_code = 200;
  if v_wd is null or v_cl is null or v_gr is null or jsonb_array_length(coalesce(v_gr->'elements', '[]')) < 1000 then
    raise exception 'Antworten unvollständig (wd %, vereine %, plätze %)', v_wd is not null, v_cl is not null, v_gr is not null;
  end if;

  -- ---------- Sportplätze (OSM) ----------
  create temp table g on commit drop as
  select (case e->>'type' when 'node' then 'n' when 'way' then 'w' else 'r' end) || (e->>'id') osm,
         trim(e->'tags'->>'name') name,
         coalesce((e->>'lat')::float8, (e->'center'->>'lat')::float8) lat,
         coalesce((e->>'lon')::float8, (e->'center'->>'lon')::float8) lng,
         e->'tags'->>'addr:city' city, e->'tags'->>'leisure' kind, e->'tags'->>'wikidata' wd, e->'tags'->>'website' web,
         null::text existing
  from jsonb_array_elements(v_gr->'elements') e
  where e->'tags' ? 'name' and coalesce(e->>'lat', e->'center'->>'lat') is not null
    and length(trim(e->'tags'->>'name')) > 2;
  -- benannte Einzelplätze innerhalb einer Sportanlage weglassen; mehrere Plätze nebeneinander nur einmal
  delete from g p where p.kind = 'pitch' and exists (
    select 1 from g s where (s.kind <> 'pitch' or s.osm < p.osm) and abs(s.lat - p.lat) < 0.002 and abs(s.lng - p.lng) < 0.003
      and private.km(s.lat, s.lng, p.lat, p.lng) < 0.15);
  -- schon vorhandene (gepflegte/abgeglichene) Stadien nicht doppelt anlegen
  update g set existing = (select s.id from stadiums s where coalesce(s.source, '') <> 'osm' and abs(s.lat - g.lat) < 0.003 and abs(s.lng - g.lng) < 0.005
                           and private.km(s.lat, s.lng, g.lat, g.lng) < 0.2 order by private.km(s.lat, s.lng, g.lat, g.lng) limit 1);
  -- Wikidata-ID ist eindeutig: schon vorhandenes Stadion mit derselben ID übernehmen, Dubletten in OSM nur einmal
  update g set existing = (select s.id from stadiums s where s.wikidata = g.wd and coalesce(s.source, '') <> 'osm' limit 1) where existing is null and wd is not null;
  update g set wd = null where wd is not null and (existing is not null or exists (select 1 from g g2 where g2.wd = g.wd and g2.osm < g.osm)
    or exists (select 1 from stadiums s where s.wikidata = g.wd and s.id <> 'osm-' || g.osm));
  insert into stadiums (id, name, city, country, lat, lng, bearing, source, osm_id, wikidata, website, active, last_seen)
  select 'osm-' || osm, name, city, 'DE', lat, lng, 0, 'osm', osm, wd, web, true, v_start from g where existing is null
  on conflict (id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng, city = coalesce(excluded.city, stadiums.city),
    wikidata = coalesce(stadiums.wikidata, excluded.wikidata), website = coalesce(stadiums.website, excluded.website), active = true, last_seen = excluded.last_seen
  where stadiums.source = 'osm';
  get diagnostics k = row_count; n := n || jsonb_build_object('grounds', k);
  update stadiums s set last_seen = v_start from g where g.existing = s.id;
  update stadiums set active = false where source in ('osm', 'wd') and (last_seen is null or last_seen < v_start) and active;
  get diagnostics k = row_count; n := n || jsonb_build_object('grounds_gone', k);

  -- ---------- Vereine (Wikidata) ----------
  create temp table w on commit drop as
  select regexp_replace(b->'club'->>'value', '^.*/', '') qid,
         coalesce(b->'name'->>'value', b->'article'->>'value') name, b->'article'->>'value' article,
         replace(b->'logo'->>'value', 'http://', 'https://') || '?width=120' logo,
         regexp_replace(b->'venue'->>'value', '^.*/', '') vqid, b->'venueName'->>'value' vname, b->'venueArticle'->>'value' varticle,
         (regexp_match(b->'venueCoord'->>'value', 'Point\(([-0-9.eE]+) ([-0-9.eE]+)\)'))[2]::float8 vlat,
         (regexp_match(b->'venueCoord'->>'value', 'Point\(([-0-9.eE]+) ([-0-9.eE]+)\)'))[1]::float8 vlng,
         private.urldecode(regexp_replace(b->'venueImage'->>'value', '^.*/Special:FilePath/', '')) vimage,
         case when b->'venueCap'->>'value' ~ '^[0-9]+(\.[0-9]+)?$' then round((b->'venueCap'->>'value')::numeric)::int end vcap,
         (regexp_match(b->'coord'->>'value', 'Point\(([-0-9.eE]+) ([-0-9.eE]+)\)'))[2]::float8 lat,
         (regexp_match(b->'coord'->>'value', 'Point\(([-0-9.eE]+) ([-0-9.eE]+)\)'))[1]::float8 lng,
         b->'cityName'->>'value' city, b ? 'dissolved' dissolved, null::text sid
  from jsonb_array_elements(v_wd->'results'->'bindings') b;
  delete from w where name is null or name ~ '^Q[0-9]+$';

  -- Heimspielstätten: vorhandenes Stadion (Wikidata-ID oder ≤ 300 m) ergänzen, sonst anlegen
  for rec in select distinct on (vqid) * from w where vqid is not null and vqid <> '' and vlat is not null loop
    select id into v_sid from stadiums where wikidata = rec.vqid limit 1;
    if v_sid is null then
      select id into v_sid from stadiums where abs(lat - rec.vlat) < 0.004 and abs(lng - rec.vlng) < 0.006
        and private.km(lat, lng, rec.vlat, rec.vlng) < 0.3 order by private.km(lat, lng, rec.vlat, rec.vlng) limit 1;
    end if;
    if v_sid is null and rec.vname is not null and rec.vname !~ '^Q[0-9]+$' then
      v_sid := 'wd-' || lower(rec.vqid);
      insert into stadiums (id, name, city, country, lat, lng, bearing, source, wikidata, wikipedia_de, image, capacity, active, last_seen)
      values (v_sid, rec.vname, rec.city, 'DE', rec.vlat, rec.vlng, 0, 'wd', rec.vqid, rec.varticle, rec.vimage, rec.vcap, true, v_start)
      on conflict (id) do update set active = true, last_seen = v_start;
    elsif v_sid is not null then
      update stadiums set wikidata = coalesce(wikidata, rec.vqid), wikipedia_de = coalesce(wikipedia_de, rec.varticle),
        image = coalesce(image, rec.vimage), capacity = coalesce(capacity, rec.vcap),
        last_seen = case when source = 'wd' then v_start else last_seen end,
        active = case when source = 'wd' then true else active end
      where id = v_sid;
    end if;
    update w set sid = v_sid where vqid = rec.vqid;
    v_sid := null;
  end loop;

  -- Vereine: vorhandene ergänzen (Wikidata-ID, sonst gleicher Name), neue anlegen
  k := 0;
  for rec in select * from w loop
    v_cid := null;
    select id into v_cid from clubs where wikidata = rec.qid and name !~* '\s(II|2|U\s?2\d)$' limit 1;
    if v_cid is null then
      select id into v_cid from clubs c where c.wikidata is null and c.name !~* '\s(II|2|U\s?2\d)$'
        and private.norm_club(c.name) = private.norm_club(rec.name) and private.norm_club(rec.name) <> ''
        and (c.city is null or rec.city is null or lower(c.city) = lower(rec.city)) limit 1;
    end if;
    if rec.dissolved then
      update clubs set active = false where id = v_cid and source = 'wd';
      continue;
    end if;
    if v_cid is not null then
      update clubs set wikidata = coalesce(wikidata, rec.qid), wikipedia_de = coalesce(wikipedia_de, rec.article),
        logo_url = coalesce(logo_url, rec.logo), stadium_id = coalesce(stadium_id, rec.sid), city = coalesce(city, rec.city),
        last_seen = v_start, active = case when source = 'wd' then true else active end
      where id = v_cid;
    else
      insert into clubs (id, name, city, country, stadium_id, logo_url, wikidata, wikipedia_de, source, active, last_seen)
      values ('wd-' || lower(rec.qid), rec.name, rec.city, 'DE', rec.sid, rec.logo, rec.qid, rec.article, 'wd', true, v_start)
      on conflict (id) do update set name = excluded.name, stadium_id = coalesce(clubs.stadium_id, excluded.stadium_id),
        logo_url = coalesce(clubs.logo_url, excluded.logo_url), wikipedia_de = coalesce(clubs.wikipedia_de, excluded.wikipedia_de),
        city = coalesce(clubs.city, excluded.city), active = true, last_seen = v_start;
      k := k + 1;
    end if;
  end loop;
  n := n || jsonb_build_object('wd_clubs_new', k);

  -- ---------- Vereine (OSM) ----------
  create temp table cn on commit drop as
  select c.id, private.norm_club(c.name) norm, lower(c.city) city, s.lat, s.lng
  from clubs c left join stadiums s on s.id = c.stadium_id where c.country = 'DE';
  create index on cn(norm);
  k := 0;
  for rec in
    select (case e->>'type' when 'node' then 'n' when 'way' then 'w' else 'r' end) || (e->>'id') osm,
           private.clean_club_name(e->'tags'->>'name') name, e->'tags'->>'addr:city' city, e->'tags'->>'wikidata' wd,
           coalesce((e->>'lat')::float8, (e->'center'->>'lat')::float8) lat,
           coalesce((e->>'lon')::float8, (e->'center'->>'lon')::float8) lng
    from jsonb_array_elements(v_cl->'elements') e
    where e->'tags' ? 'name'
  loop
    continue when rec.name is null or length(rec.name) < 3 or private.norm_club(rec.name) = '';
    v_sid := null; v_cid := null;
    select id into v_sid from stadiums where active and abs(lat - rec.lat) < 0.006 and abs(lng - rec.lng) < 0.009
      and private.km(lat, lng, rec.lat, rec.lng) < 0.4 order by private.km(lat, lng, rec.lat, rec.lng) limit 1;
    select id into v_cid from clubs where osm_id = rec.osm;
    if v_cid is null and rec.wd is not null then select id into v_cid from clubs where wikidata = rec.wd limit 1; end if;
    if v_cid is null then
      select id into v_cid from cn where norm = private.norm_club(rec.name)
        and ((cn.lat is not null and private.km(cn.lat, cn.lng, rec.lat, rec.lng) < 15) or (cn.city is not null and cn.city = lower(rec.city)))
      limit 1;
    end if;
    if v_cid is not null then
      update clubs set osm_id = coalesce(osm_id, rec.osm), stadium_id = coalesce(stadium_id, v_sid), city = coalesce(city, rec.city),
        last_seen = v_start, active = case when source = 'osm' then true else active end
      where id = v_cid and (osm_id is null or osm_id = rec.osm);
    else
      insert into clubs (id, name, city, country, stadium_id, source, osm_id, active, last_seen)
      values ('osm-' || rec.osm, rec.name, rec.city, 'DE', v_sid, 'osm', rec.osm, true, v_start)
      on conflict (id) do update set name = excluded.name, stadium_id = coalesce(clubs.stadium_id, excluded.stadium_id),
        city = coalesce(clubs.city, excluded.city), active = true, last_seen = v_start;
      insert into cn values ('osm-' || rec.osm, private.norm_club(rec.name), lower(rec.city),
        (select lat from stadiums where id = v_sid), (select lng from stadiums where id = v_sid));
      k := k + 1;
    end if;
  end loop;
  n := n || jsonb_build_object('osm_clubs_new', k);
  update clubs set active = false where source in ('osm', 'wd') and (last_seen is null or last_seen < v_start) and active;
  get diagnostics k = row_count; n := n || jsonb_build_object('clubs_gone', k);
  return n;
end $$;

-- Alle 15 Minuten: laufende Abfrage auswerten, sonst höchstens alle 30 Tage eine neue starten (nach Fehler frühestens in 6 h)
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
revoke all on function private.catalog_start() from public, anon, authenticated;
revoke all on function private.catalog_process(bigint, bigint, bigint) from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'catalog-sync';
select cron.schedule('catalog-sync', '*/15 * * * *', 'select private.catalog_tick()');

-- Kompakter Katalog der Amateur-Vereine und -Sportplätze für die App (ein Abruf statt vieler Seiten)
create or replace function public.amateur_catalog() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'stadiums', (select coalesce(jsonb_agg(jsonb_build_array(id, name, city, round(lat::numeric, 5), round(lng::numeric, 5), active, wikipedia_de, image, capacity, source) order by id), '[]')
                 from stadiums where source in ('osm', 'wd', 'user')),
    'clubs', (select coalesce(jsonb_agg(jsonb_build_array(id, name, city, stadium_id, logo_url, wikipedia_de, active, source) order by id), '[]')
              from clubs where source in ('osm', 'wd', 'user')));
$$;
grant execute on function public.amateur_catalog() to anon, authenticated;
