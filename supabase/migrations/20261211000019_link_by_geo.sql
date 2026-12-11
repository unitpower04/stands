-- Vereine ohne Heimplatz per Koordinate (Wikidata: Verein P625, sonst Gemeinde P131→P625) mit dem nächsten Platz verknüpfen.
-- Regeln: Platz ≤ 5 km, dessen Name Vereinskürzel + Ort enthält; sonst der einzige Platz ≤ 3 km, wenn er nicht nach
-- einem anderen Verein benannt ist. Zweite Mannschaften („… II“) erben den Platz der ersten. Täglich per Cron.
-- private.club_geo wurde einmalig per SPARQL gefüllt (net.http_get auf query.wikidata.org, s. Abfrage unten).

create table if not exists private.club_geo (qid text primary key, lat double precision, lng double precision);

-- Füllen (manuell, Antwort danach in club_geo übernehmen):
-- SELECT ?item ?coord WHERE { ?item wdt:P17 wd:Q183; wdt:P641 wd:Q2736; wdt:P31/wdt:P279* wd:Q847017.
--   OPTIONAL { ?item wdt:P625 ?c1 } OPTIONAL { ?item wdt:P131 ?p. ?p wdt:P625 ?c2 }
--   BIND(COALESCE(?c1, ?c2) AS ?coord) FILTER(BOUND(?coord)) }

create or replace function private.link_by_geo() returns int language plpgsql security definer set search_path = public, private as $$
declare n int; n2 int;
begin
  with c as (
    select cl.id, g.lat, g.lng, private.club_tokens(cl.name) tok
    from clubs cl join private.club_geo g on g.qid = cl.wikidata
    where cl.active and cl.stadium_id is null
  ), cand as (
    select c.id cid, s.id sid, lower(s.name) sname, lower(c.tok[1]) kind, lower(c.tok[2]) place,
      111.2 * sqrt(power(s.lat - c.lat, 2) + power((s.lng - c.lng) * cos(radians(c.lat)), 2)) km
    from c join stadiums s on s.active and s.lat between c.lat - 0.05 and c.lat + 0.05 and s.lng between c.lng - 0.08 and c.lng + 0.08
  ), m as (
    select *, (place is not null and position(place in sname) > 0
               and sname ~ ('(^|[^a-zäöüß])' || kind || '([^a-zäöüß]|$)')) own
    from cand
  ), pick as (
    select distinct on (cid) cid, sid from (
      select cid, sid, km, 0 pr from m where km <= 5 and own
      union all
      select cid, sid, km, 1 from m where km <= 3 and not private.club_like(sname)
        and (select count(*) from m m2 where m2.cid = m.cid and m2.km <= 3) = 1
    ) z order by cid, pr, km
  )
  update clubs set stadium_id = pick.sid from pick where clubs.id = pick.cid and clubs.stadium_id is null;
  get diagnostics n = row_count;

  update clubs r set stadium_id = f.stadium_id from clubs f
  where r.active and r.stadium_id is null and r.name ~ '\s(II|III|2|U\s?2[13])$' and f.stadium_id is not null and f.active
    and lower(f.name) = lower(regexp_replace(r.name, '\s(II|III|2|U\s?2[13])$', ''));
  get diagnostics n2 = row_count;
  return n + n2;
end $$;
revoke all on function private.link_by_geo() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'link-geo';
select cron.schedule('link-geo', '17 3 * * *', 'select private.link_by_geo()');
