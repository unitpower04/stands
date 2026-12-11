-- OSM-Platzbetreiber (Vereine bis Kreisliga) je Bundesland nachladen: Overpass ist oft überlastet,
-- daher kleine Abfragen nacheinander, mit Wiederholung und Serverwechsel. Alle 30 Tage erneut.

alter table public.clubs add column if not exists origin text;     -- 'ops' = aus OSM-Platzbetreibern
alter table public.stadiums add column if not exists origin text;

create table if not exists private.ops_jobs (
  state text primary key,
  req bigint,
  status text not null default 'todo',   -- todo | fetching | done
  tries int not null default 0,
  done_at timestamptz,
  result jsonb
);
insert into private.ops_jobs (state)
select unnest(array['DE-BW','DE-BY','DE-BE','DE-BB','DE-HB','DE-HH','DE-HE','DE-MV','DE-NI','DE-NW','DE-RP','DE-SL','DE-SN','DE-ST','DE-SH','DE-TH'])
on conflict do nothing;

-- Platzbetreiber-Teil des Abgleichs (aus catalog_extra), markiert neue Zeilen mit origin = 'ops'
create or replace function private.process_ops(v_ops jsonb) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare v_start timestamptz := now(); rec record; v_cid text; v_sid text; k int := 0; kg int := 0; km int := 0;
begin
  create temp table if not exists cn3 (id text, norm text, city text, lat float8, lng float8) on commit drop;
  truncate cn3;
  insert into cn3 select c.id, private.norm_club(c.name), lower(c.city), s.lat, s.lng
    from clubs c left join stadiums s on s.id = c.stadium_id where c.country = 'DE';
  create index if not exists cn3_norm on cn3(norm);
  for rec in
    select distinct on (private.norm_club(private.clean_operator(e->'tags'->>'operator')), round(coalesce((e->>'lat')::numeric, (e->'center'->>'lat')::numeric), 2))
           (case e->>'type' when 'node' then 'n' when 'way' then 'w' else 'r' end) || (e->>'id') osm,
           private.clean_operator(e->'tags'->>'operator') name,
           nullif(trim(e->'tags'->>'name'), '') gname,
           coalesce(e->'tags'->>'addr:city', e->'tags'->>'addr:suburb') city,
           coalesce((e->>'lat')::float8, (e->'center'->>'lat')::float8) lat,
           coalesce((e->>'lon')::float8, (e->'center'->>'lon')::float8) lng
    from jsonb_array_elements(v_ops->'elements') e
    where private.club_like(e->'tags'->>'operator')
    order by private.norm_club(private.clean_operator(e->'tags'->>'operator')), round(coalesce((e->>'lat')::numeric, (e->'center'->>'lat')::numeric), 2),
             case e->'tags'->>'leisure' when 'stadium' then 0 when 'sports_centre' then 1 else 2 end
  loop
    continue when rec.name is null or length(rec.name) < 4 or private.norm_club(rec.name) = '' or rec.lat is null;
    continue when rec.gname is not null and private.junk_ground(rec.gname);
    v_sid := null;
    select id into v_sid from stadiums where osm_id = rec.osm limit 1;
    if v_sid is null then
      select id into v_sid from stadiums where active and abs(lat - rec.lat) < 0.004 and abs(lng - rec.lng) < 0.006
        and private.km(lat, lng, rec.lat, rec.lng) < 0.25 order by private.km(lat, lng, rec.lat, rec.lng) limit 1;
    end if;
    if v_sid is null then
      v_sid := 'osm-' || rec.osm;
      insert into stadiums (id, name, city, country, lat, lng, bearing, source, origin, osm_id, active, last_seen)
      values (v_sid, coalesce(private.clean_ground_name(rec.gname), 'Sportplatz ' || rec.name), rec.city, 'DE', rec.lat, rec.lng, 0, 'osm', 'ops', rec.osm, true, v_start)
      on conflict (id) do update set active = true, last_seen = v_start;
      kg := kg + 1;
    else
      update stadiums set active = true, last_seen = v_start where id = v_sid and origin = 'ops';
    end if;
    v_cid := null;
    select id into v_cid from cn3 where norm = private.norm_club(rec.name)
      and ((cn3.lat is not null and private.km(cn3.lat, cn3.lng, rec.lat, rec.lng) < 15) or (cn3.city is not null and cn3.city = lower(rec.city)) or (cn3.lat is null and cn3.city is null))
      limit 1;
    if v_cid is not null then
      update clubs set stadium_id = coalesce(stadium_id, v_sid), city = coalesce(city, rec.city),
        last_seen = case when origin = 'ops' then v_start else last_seen end,
        active = case when origin = 'ops' then true else active end
      where id = v_cid;
      update cn3 set lat = coalesce(cn3.lat, rec.lat), lng = coalesce(cn3.lng, rec.lng) where id = v_cid;
      km := km + 1;
    else
      insert into clubs (id, name, city, country, stadium_id, source, origin, active, last_seen)
      values ('osm-op-' || rec.osm, rec.name, rec.city, 'DE', v_sid, 'osm', 'ops', true, v_start)
      on conflict (id) do update set stadium_id = coalesce(clubs.stadium_id, excluded.stadium_id),
        city = coalesce(clubs.city, excluded.city), active = true, last_seen = v_start;
      insert into cn3 values ('osm-op-' || rec.osm, private.norm_club(rec.name), lower(rec.city), rec.lat, rec.lng);
      k := k + 1;
    end if;
  end loop;
  return jsonb_build_object('clubs_new', k, 'clubs_matched', km, 'grounds_new', kg);
end $$;

-- alle 5 Minuten: höchstens eine Abfrage gleichzeitig
create or replace function private.ops_tick() returns text
language plpgsql security definer set search_path = public, private as $$
declare j private.ops_jobs; resp record; v jsonb; res jsonb;
  servers text[] := array['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass-api.de/api/interpreter'];
begin
  -- alle erledigt und älter als 30 Tage → neue Runde
  if not exists (select 1 from private.ops_jobs where status <> 'done' or done_at > now() - interval '30 days') then
    update private.ops_jobs set status = 'todo', tries = 0, req = null;
  end if;
  select * into j from private.ops_jobs where status = 'fetching' limit 1;
  if found then
    select status_code, content into resp from net._http_response where id = j.req;
    if not found then
      return 'waiting ' || j.state;
    end if;
    begin
      v := case when resp.status_code = 200 and left(resp.content, 1) = '{' then resp.content::jsonb end;
    exception when others then v := null;
    end;
    if v is null or v ? 'remark' and jsonb_array_length(coalesce(v->'elements', '[]')) = 0 then
      update private.ops_jobs set status = 'todo', tries = tries + 1, req = null where state = j.state;
      return 'retry ' || j.state || ' (' || coalesce(resp.status_code, 0) || ')';
    end if;
    res := private.process_ops(v) || jsonb_build_object('elements', jsonb_array_length(v->'elements'));
    -- Abgleich-Zeilen dieses Laufs nicht vom Monatsabgleich der Hauptquellen ausblenden lassen
    update private.ops_jobs set status = 'done', done_at = now(), result = res, req = null where state = j.state;
    return 'done ' || j.state || ' ' || res::text;
  end if;
  select * into j from private.ops_jobs where status = 'todo' and tries < 12 order by tries, state limit 1;
  if not found then return 'idle'; end if;
  update private.ops_jobs set status = 'fetching', req = net.http_get(servers[1 + (j.tries % 3)],
      params := jsonb_build_object('data', '[out:json][timeout:300];area["ISO3166-2"="' || j.state || '"]->.a;nwr["leisure"~"^(pitch|sports_centre|stadium)$"]["sport"~"soccer"]["operator"](area.a);out center tags qt;'),
      headers := '{"User-Agent":"StandsApp/1.0 (groundhopping app; monthly catalog sync)"}'::jsonb, timeout_milliseconds := 400000)
   where state = j.state;
  return 'fetch ' || j.state;
end $$;
revoke all on function private.ops_tick() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'ops-sync';
select cron.schedule('ops-sync', '*/5 * * * *', 'select private.ops_tick()');

-- Monatsabgleich: nur noch Wikidata-Zusatzabfrage; ops-Zeilen (≤ 45 Tage gesehen) bleiben sichtbar
create or replace function private.catalog_start_extra(p_run int) returns void
language plpgsql security definer set search_path = public, private as $$
declare ua jsonb := '{"User-Agent":"StandsApp/1.0 (groundhopping app; monthly catalog sync)"}';
begin
  update private.catalog_runs set
    wd2_req = net.http_get('https://query.wikidata.org/sparql', params := jsonb_build_object('format', 'json', 'query', $q$SELECT ?club (SAMPLE(?l) AS ?name) (SAMPLE(?art) AS ?article) (SAMPLE(?logo) AS ?logo) (SAMPLE(?cc) AS ?coord) (SAMPLE(?city) AS ?cityName) (SAMPLE(?dis) AS ?dissolved) (SAMPLE(?venue) AS ?venue) WHERE {
 ?club wdt:P17 wd:Q183; wdt:P641 wd:Q2736; wdt:P31/wdt:P279* wd:Q847017 .
 FILTER NOT EXISTS { ?club wdt:P31 wd:Q476028 }
 ?club rdfs:label ?l FILTER(lang(?l)="de")
 OPTIONAL { ?art schema:about ?club; schema:isPartOf <https://de.wikipedia.org/> }
 OPTIONAL { ?club wdt:P154 ?logo } OPTIONAL { ?club wdt:P625 ?cc } OPTIONAL { ?club wdt:P115 ?venue }
 OPTIONAL { ?club wdt:P159|wdt:P131 ?c . ?c rdfs:label ?city FILTER(lang(?city)="de") }
 OPTIONAL { ?club wdt:P576 ?dis }
} GROUP BY ?club$q$), headers := ua || '{"Accept":"application/sparql-results+json"}', timeout_milliseconds := 180000),
    osm_ops_req = null
  where id = p_run;
end $$;

create or replace function private.catalog_tick() returns text
language plpgsql security definer set search_path = public, private as $$
declare r private.catalog_runs; ready int; ok int; expected int; res jsonb; v_id int;
begin
  select * into r from private.catalog_runs where status = 'fetching' order by id desc limit 1;
  if found then
    expected := 3 + (case when r.wd2_req is not null then 1 else 0 end);
    select count(*), count(*) filter (where status_code = 200) into ready, ok from net._http_response
     where id in (r.wd_req, r.osm_clubs_req, r.osm_grounds_req, r.wd2_req);
    if ready = expected then
      if ok < ready then
        update private.catalog_runs set status = 'failed', finished = now(), result = jsonb_build_object('error', 'http', 'ok', ok) where id = r.id;
        return 'failed http';
      end if;
      begin
        res := private.catalog_process(r.wd_req, r.osm_clubs_req, r.osm_grounds_req);
        if r.wd2_req is not null then res := res || private.catalog_extra(r.wd2_req, null); end if;
        -- Zeilen aus den Platzbetreibern (eigener Abgleich) wieder einblenden, wenn kürzlich gesehen
        update clubs set active = true where origin = 'ops' and not active and last_seen > now() - interval '45 days';
        update stadiums set active = true where origin = 'ops' and not active and last_seen > now() - interval '45 days';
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
  v_id := private.catalog_start();
  perform private.catalog_start_extra(v_id);
  return 'started';
end $$;
