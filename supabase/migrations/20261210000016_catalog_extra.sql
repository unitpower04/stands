-- Mehr Vereine bis in die Kreisliga (rechtlich unbedenklich):
--  1. Wikidata: Sportvereine mit Fußball (P641 Q2736), die nicht als "Fußballverein" (Q476028) geführt sind
--  2. OpenStreetMap: Betreiber (operator) von Fußballplätzen/Sportanlagen, die wie ein Verein heißen
--     ("TSV Musterdorf e.V." betreibt einen unbenannten Ascheplatz) → Verein + Platz
-- Läuft im Monatsabgleich mit (catalog_tick), alles nur ausblenden, nie löschen.

alter table private.catalog_runs add column if not exists wd2_req bigint, add column if not exists osm_ops_req bigint;

-- Vereinsname? (Vereinskürzel/-wörter) – Gemeinden, Schulen, Firmen ausgeschlossen
create or replace function private.club_like(n text) returns boolean language sql immutable set search_path = public as $$
  select n ~* '(^|[\s.(/-])(1\.\s?)?(TSV|SV|FC|SC|VfB|VfL|VfR|TuS|TSG|FSV|SpVgg|SpVg|SG|SSV|TuRa|SuS|DJK|BSC|FV|ESV|PSV|MTV|TV|TSC|SSC|SF|Spfr|SpG|FFC|KSV|ASV|BSV|RSV|TB|TuSpo|TuWa|SpfrG|SKG|FSG|VfJ|SGM|TSF|BV|BW|RW|GW|SW|VfR|FTSV|ATSV|MSV|TSB|CfB|FSC|SuSV)([\s.)/-]|$)'
      or n ~* '(Eintracht|Borussia|Germania|Fortuna|Viktoria|Victoria|Alemannia|Concordia|Union|Rot-Wei(ß|ss)|Blau-Wei(ß|ss)|Grün-Wei(ß|ss)|Schwarz-Wei(ß|ss)|Sportfreunde|Turnverein|Sportverein|Sportclub|Fu(ß|ss)ballverein|Fu(ß|ss)ballclub|Spielvereinigung|Sportgemeinschaft|Turn- und Sport|Arminia|Teutonia|Preu(ß|ss)en|Hertha|Kickers|Olympia|Phönix|Rapid|Wacker|Sparta|Vorwärts|Dynamo|Lokomotive|Motor|Stahl|Empor|Traktor|Aufbau|Rotation)'
  and n !~* '(Gemeinde|Stadt |Stadtverwaltung|Landkreis|Kreisverwaltung|Verbandsgemeinde|Samtgemeinde|Amt |Schule|Gymnasium|Universit|Hochschule|GmbH|AG$|Bundeswehr|Kirche|Pfarr|Kita|Kindergarten|Jugendhilfe|Bezirksamt|Sportamt|Eigenbetrieb|Zweckverband|Klinik|Hotel|Camping|Landesamt|Polizei|Justiz)'
$$;

-- "TSV Musterdorf 1896 e.V. – Abt. Fußball" → "TSV Musterdorf 1896"
create or replace function private.clean_operator(n text) returns text language sql immutable set search_path = public as $$
  select nullif(trim(regexp_replace(regexp_replace(regexp_replace(private.clean_club_name(n),
    '\s*[,;/(]?\s*(e\.\s?V\.?|eV)\s*\)?\s*', ' ', 'gi'),
    '\s*[-–,]\s*(Abt(\.|eilung)|Fu(ß|ss)ball(abteilung)?|Sportanlage|Sportplatz|Platz).*$', '', 'i'),
    '\s{2,}', ' ', 'g')), '')
$$;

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
    osm_ops_req = net.http_get('https://maps.mail.ru/osm/tools/overpass/api/interpreter', params := jsonb_build_object('data',
      '[out:json][timeout:600];area["ISO3166-1"="DE"][admin_level=2]->.de;nwr["leisure"~"^(pitch|sports_centre|stadium)$"]["sport"~"soccer"]["operator"](area.de);out center tags qt;'),
      headers := ua, timeout_milliseconds := 900000)
  where id = p_run;
end $$;

create or replace function private.catalog_extra(p_wd2 bigint, p_ops bigint) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare
  v_start timestamptz := now();
  v_wd jsonb; v_ops jsonb; rec record; v_cid text; v_sid text; k int := 0; kg int := 0; n jsonb := '{}';
begin
  select content::jsonb into v_wd from net._http_response where id = p_wd2 and status_code = 200;
  select content::jsonb into v_ops from net._http_response where id = p_ops and status_code = 200;

  create temp table cn2 on commit drop as
  select c.id, private.norm_club(c.name) norm, lower(c.city) city, s.lat, s.lng
  from clubs c left join stadiums s on s.id = c.stadium_id where c.country = 'DE';
  create index on cn2(norm);

  -- ---------- 1. Wikidata: Sportvereine mit Fußball ----------
  if v_wd is not null then
    for rec in
      select regexp_replace(b->'club'->>'value', '^.*/', '') qid, b->'name'->>'value' name,
             replace(private.urldecode(regexp_replace(b->'article'->>'value', '^https://de.wikipedia.org/wiki/', '')), '_', ' ') article,
             replace(b->'logo'->>'value', 'http://', 'https://') || '?width=120' logo,
             regexp_replace(b->'venue'->>'value', '^.*/', '') vqid, b->'cityName'->>'value' city, b ? 'dissolved' dissolved
      from jsonb_array_elements(v_wd->'results'->'bindings') b
    loop
      continue when rec.name is null or rec.name ~ '^Q[0-9]+$';
      v_cid := null;
      select id into v_cid from clubs where wikidata = rec.qid limit 1;
      if v_cid is null then
        select id into v_cid from cn2 where norm = private.norm_club(rec.name) and norm <> ''
          and (cn2.city is null or rec.city is null or cn2.city = lower(rec.city)) limit 1;
      end if;
      if rec.dissolved then
        update clubs set active = false where id = v_cid and source = 'wd';
        continue;
      end if;
      v_sid := (select id from stadiums where wikidata = rec.vqid and rec.vqid <> '' limit 1);
      if v_cid is not null then
        update clubs set wikidata = coalesce(wikidata, rec.qid), wikipedia_de = coalesce(wikipedia_de, rec.article),
          logo_url = coalesce(logo_url, rec.logo), stadium_id = coalesce(stadium_id, v_sid), city = coalesce(city, rec.city),
          last_seen = v_start, active = case when source = 'wd' then true else active end
        where id = v_cid;
      else
        insert into clubs (id, name, city, country, stadium_id, logo_url, wikidata, wikipedia_de, source, active, last_seen)
        values ('wd-' || lower(rec.qid), rec.name, rec.city, 'DE', v_sid, rec.logo, rec.qid, rec.article, 'wd', true, v_start)
        on conflict (id) do update set stadium_id = coalesce(clubs.stadium_id, excluded.stadium_id),
          logo_url = coalesce(clubs.logo_url, excluded.logo_url), wikipedia_de = coalesce(clubs.wikipedia_de, excluded.wikipedia_de),
          city = coalesce(clubs.city, excluded.city), active = true, last_seen = v_start;
        insert into cn2 values ('wd-' || lower(rec.qid), private.norm_club(rec.name), lower(rec.city), null, null);
        k := k + 1;
      end if;
    end loop;
  end if;
  n := n || jsonb_build_object('wd2_clubs_new', k);

  -- ---------- 2. OSM: Platzbetreiber, die Vereine sind ----------
  k := 0;
  if v_ops is not null then
    for rec in
      select distinct on (private.norm_club(private.clean_operator(e->'tags'->>'operator')), round(coalesce((e->>'lat')::numeric, (e->'center'->>'lat')::numeric), 2))
             (case e->>'type' when 'node' then 'n' when 'way' then 'w' else 'r' end) || (e->>'id') osm,
             private.clean_operator(e->'tags'->>'operator') name,
             nullif(trim(e->'tags'->>'name'), '') gname,
             coalesce(e->'tags'->>'addr:city', e->'tags'->>'addr:suburb') city,
             coalesce((e->>'lat')::float8, (e->'center'->>'lat')::float8) lat,
             coalesce((e->>'lon')::float8, (e->'center'->>'lon')::float8) lng,
             e->'tags'->>'leisure' kind
      from jsonb_array_elements(v_ops->'elements') e
      where private.club_like(e->'tags'->>'operator')
      order by private.norm_club(private.clean_operator(e->'tags'->>'operator')), round(coalesce((e->>'lat')::numeric, (e->'center'->>'lat')::numeric), 2),
               case e->'tags'->>'leisure' when 'stadium' then 0 when 'sports_centre' then 1 else 2 end
    loop
      continue when rec.name is null or length(rec.name) < 4 or private.norm_club(rec.name) = '' or rec.lat is null;
      continue when rec.gname is not null and private.junk_ground(rec.gname);
      -- Platz: schon bekannt (OSM-ID oder ≤ 250 m), sonst neu anlegen
      select id into v_sid from stadiums where osm_id = rec.osm limit 1;
      if v_sid is null then
        select id into v_sid from stadiums where active and abs(lat - rec.lat) < 0.004 and abs(lng - rec.lng) < 0.006
          and private.km(lat, lng, rec.lat, rec.lng) < 0.25 order by private.km(lat, lng, rec.lat, rec.lng) limit 1;
      end if;
      if v_sid is null then
        v_sid := 'osm-' || rec.osm;
        insert into stadiums (id, name, city, country, lat, lng, bearing, source, osm_id, active, last_seen)
        values (v_sid, coalesce(private.clean_ground_name(rec.gname), 'Sportplatz ' || rec.name), rec.city, 'DE', rec.lat, rec.lng, 0, 'osm', rec.osm, true, v_start)
        on conflict (id) do update set active = true, last_seen = v_start;
        kg := kg + 1;
      else
        update stadiums set active = true, last_seen = v_start where id = v_sid and source = 'osm';
      end if;
      -- Verein: gleicher Name in ≤ 15 km bzw. gleicher Ort, sonst neu
      v_cid := null;
      select id into v_cid from cn2 where norm = private.norm_club(rec.name)
        and ((cn2.lat is not null and private.km(cn2.lat, cn2.lng, rec.lat, rec.lng) < 15) or (cn2.city is not null and cn2.city = lower(rec.city)) or (cn2.lat is null and cn2.city is null))
        limit 1;
      if v_cid is not null then
        update clubs set stadium_id = coalesce(stadium_id, v_sid), city = coalesce(city, rec.city),
          last_seen = v_start, active = case when source = 'osm' then true else active end
        where id = v_cid;
        update cn2 set lat = coalesce(cn2.lat, rec.lat), lng = coalesce(cn2.lng, rec.lng) where id = v_cid;
      else
        insert into clubs (id, name, city, country, stadium_id, source, osm_id, active, last_seen)
        values ('osm-op-' || rec.osm, rec.name, rec.city, 'DE', v_sid, 'osm', null, true, v_start)
        on conflict (id) do update set stadium_id = coalesce(clubs.stadium_id, excluded.stadium_id),
          city = coalesce(clubs.city, excluded.city), active = true, last_seen = v_start;
        insert into cn2 values ('osm-op-' || rec.osm, private.norm_club(rec.name), lower(rec.city), rec.lat, rec.lng);
        k := k + 1;
      end if;
    end loop;
  end if;
  n := n || jsonb_build_object('op_clubs_new', k, 'op_grounds_new', kg);
  return n;
end $$;

-- Monatslauf: Haupt- und Zusatzabfragen; nur wenn ALLE Antworten da sind (sonst in 6 h neu), damit nichts fälschlich ausgeblendet wird
create or replace function private.catalog_tick() returns text
language plpgsql security definer set search_path = public, private as $$
declare r private.catalog_runs; ready int; ok int; res jsonb; v_id int;
begin
  select * into r from private.catalog_runs where status = 'fetching' order by id desc limit 1;
  if found then
    select count(*), count(*) filter (where status_code = 200) into ready, ok from net._http_response
     where id in (r.wd_req, r.osm_clubs_req, r.osm_grounds_req, r.wd2_req, r.osm_ops_req);
    if ready = 5 or (ready = 3 and r.wd2_req is null) then
      if ok < ready then
        update private.catalog_runs set status = 'failed', finished = now(), result = jsonb_build_object('error', 'http', 'ok', ok) where id = r.id;
        return 'failed http';
      end if;
      begin
        res := private.catalog_process(r.wd_req, r.osm_clubs_req, r.osm_grounds_req);
        if r.wd2_req is not null then res := res || private.catalog_extra(r.wd2_req, r.osm_ops_req); end if;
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
