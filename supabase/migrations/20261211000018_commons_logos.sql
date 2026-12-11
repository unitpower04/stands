-- Wappen für Vereine ohne Wikipedia-Artikel: Suche auf Wikimedia Commons (freie Lizenzen / gemeinfreie Textlogos).
-- Treffer nur, wenn der Dateiname Vereinskürzel UND Ort enthält und nach Logo/Wappen aussieht (keine Gemeindewappen).
-- 3 Abfragen je 2 Minuten (Wikimedia drosselt parallele Abfragen), jeder Verein höchstens alle 60 Tage.

alter table public.clubs add column if not exists logo_checked timestamptz;

create table if not exists private.commons_requests (req bigint primary key, club_id text not null, kind text not null, place text not null, created timestamptz not null default now());

-- Vereinskürzel/-wort und Ort aus dem Namen: "1. FC Musterdorf 1910 e.V." → ("FC", "Musterdorf")
create or replace function private.club_tokens(n text) returns text[] language sql immutable set search_path = public as $$
  with w as (
    select x, ord from regexp_split_to_table(regexp_replace(n, '(e\.\s?V\.?|\(.*?\)|[0-9]+\.?)', ' ', 'g'), '[\s/-]+') with ordinality t(x, ord)
    where length(x) > 0
  ), kind as (
    select x from w where x ~* '^(TSV|SV|FC|SC|VfB|VfL|VfR|TuS|TSG|FSV|SpVgg|SG|SSV|TuRa|SuS|DJK|BSC|FV|ESV|PSV|MTV|TV|TSC|SSC|SF|Spfr|SpG|FFC|KSV|ASV|BSV|RSV|TuSpo|FSG|SGM|TSF|BV|FTSV|ATSV|MSV|TSB|FSC|Eintracht|Borussia|Germania|Fortuna|Viktoria|Victoria|Alemannia|Concordia|Union|Arminia|Teutonia|Kickers|Olympia|Sportfreunde|Spielvereinigung|Sportverein|Turnverein)$'
    order by ord limit 1
  ), place as (
    select x from w where length(x) >= 4 and x !~* '^(TSV|SV|FC|SC|VfB|VfL|VfR|TuS|TSG|FSV|SpVgg|SG|SSV|TuRa|SuS|DJK|BSC|FV|ESV|PSV|MTV|TV|TSC|SSC|SF|Spfr|SpG|FFC|KSV|ASV|BSV|RSV|TuSpo|FSG|SGM|TSF|BV|FTSV|ATSV|MSV|TSB|FSC|Eintracht|Borussia|Germania|Fortuna|Viktoria|Victoria|Alemannia|Concordia|Union|Arminia|Teutonia|Kickers|Olympia|Sportfreunde|Spielvereinigung|Sportverein|Turnverein|Rot|Weiß|Weiss|Blau|Grün|Schwarz|Gelb|Sport|Club|Verein|Fußball|Fussball|Abteilung|Frauen|Damen|Jugend|Reserve|Sportgemeinschaft|Turn|Empor|Motor|Stahl|Dynamo|Lokomotive|Chemie|Aufbau|Traktor|Vorwärts|Preußen|Preussen|Hertha|Hansa|Wacker|Phönix|Sparta|Rapid|Glückauf|Blau|Weiß|Grün|Rot|Schwarz|Sportfreunde|Freie|Turnerschaft|Sportvereinigung|und|von|der|am|an|im|bei)$'
    order by length(x) desc, ord limit 1
  )
  select case when (select x from kind) is null or (select x from place) is null then null
              else array[(select x from kind), (select x from place)] end
$$;

create or replace function private.commons_logo_tick() returns text
language plpgsql security definer set search_path = public, private as $$
declare r record; j jsonb; p jsonb; t text; k int := 0; sent int := 0; tok text[]; ok boolean;
  kind_n text; place_n text; title_n text;
begin
  for r in select cr.*, h.status_code, h.content from private.commons_requests cr join net._http_response h on h.id = cr.req loop
    if r.status_code = 200 then
      begin j := r.content::jsonb; exception when others then j := null; end;
      kind_n := lower(r.kind); place_n := lower(r.place);
      for p in select * from jsonb_array_elements(coalesce(j->'query'->'pages', '[]')) loop
        t := p->>'title';
        title_n := lower(replace(replace(t, '_', ' '), 'File:', ''));
        ok := title_n ~ ('(^|[^a-zäöüß])' || kind_n || '([^a-zäöüß]|$)')
          and position(place_n in title_n) > 0
          and title_n ~ '(logo|wappen|emblem|signet|crest|badge|\.svg)'
          and title_n !~ '(coa|coat of arms|gemeinde|stadtwappen|ortswappen|landkreis|kreiswappen|flagge|flag of|karte|map|foto|photo|\.jpe?g$)'
          and p->'imageinfo'->0->>'thumburl' is not null;
        if ok then
          update clubs set logo_url = p->'imageinfo'->0->>'thumburl' where id = r.club_id and logo_url is null;
          k := k + 1;
          exit;
        end if;
      end loop;
    else
      update clubs set logo_checked = null where id = r.club_id; -- z. B. 429: später erneut
    end if;
    delete from private.commons_requests where req = r.req;
  end loop;
  delete from private.commons_requests where created < now() - interval '1 hour';
  if (select count(*) from private.commons_requests) > 0 then return format('logos %s, warte', k); end if;
  for r in
    select c.id, c.name from clubs c
    where c.active and c.logo_url is null and c.country = 'DE' and c.source in ('osm', 'wd', 'user', 'fd')
      and (c.logo_checked is null or c.logo_checked < now() - interval '60 days')
      and (c.wikipedia_de is null or c.wiki_checked is not null)
    order by c.logo_checked nulls first, c.id
    limit 3
  loop
    update clubs set logo_checked = now() where id = r.id;
    tok := private.club_tokens(r.name);
    continue when tok is null;
    insert into private.commons_requests (req, club_id, kind, place) values (
      net.http_get('https://commons.wikimedia.org/w/api.php', params := jsonb_build_object(
        'action', 'query', 'format', 'json', 'formatversion', '2', 'generator', 'search', 'gsrnamespace', '6',
        'gsrsearch', 'intitle:"' || tok[2] || '" intitle:"' || tok[1] || '"', 'gsrlimit', '10',
        'prop', 'imageinfo', 'iiprop', 'url', 'iiurlwidth', '120'),
        headers := '{"User-Agent":"StandsApp/1.0 (groundhopping app; club crest sync)"}'::jsonb, timeout_milliseconds := 30000),
      r.id, tok[1], tok[2]);
    sent := sent + 1;
  end loop;
  return format('logos %s, neue Abfragen %s', k, sent);
end $$;
revoke all on function private.commons_logo_tick() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'commons-logo-sync';
select cron.schedule('commons-logo-sync', '*/2 * * * *', 'select private.commons_logo_tick()');
