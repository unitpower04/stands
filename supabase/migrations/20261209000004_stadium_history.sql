-- Stadion-Historie: Vereine spielten früher woanders (z. B. Schalke bis 2001 im Parkstadion).
-- clubs.stadium_history = [{"stadium_id": "...", "until": "YYYY-MM-DD"}, ...]  (bis einschließlich Datum gilt dieses Stadion)
-- stadiums.historic = Stadion abgerissen/aufgegeben (nur noch Punkt auf der Karte)
alter table public.clubs add column if not exists stadium_history jsonb not null default '[]'::jsonb;
alter table public.stadiums add column if not exists historic boolean not null default false;

create or replace function public.import_catalog(secret text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_l int; n_s int; n_c int;
begin
  if secret is null or length(secret) < 24
     or secret is distinct from (select value from private.settings where key = 'import_secret') then
    raise exception 'Import nicht erlaubt';
  end if;

  insert into public.leagues (id, name, country, level, openligadb, sort, active)
  select id, name, country, level, openligadb, coalesce(sort, 0), coalesce(active, true)
  from jsonb_populate_recordset(null::public.leagues, coalesce(payload->'leagues', '[]'))
  on conflict (id) do update set name = excluded.name, country = excluded.country, level = excluded.level,
    openligadb = excluded.openligadb, sort = excluded.sort, active = excluded.active;
  get diagnostics n_l = row_count;

  insert into public.stadiums (id, name, city, country, lat, lng, bearing, capacity, opened, architect, owner, cost_eur,
    address, website, wikidata, wikipedia_de, commons_category, image, model, model_source, historic, updated_at)
  select id, name, city, country, lat, lng, coalesce(bearing, 0), capacity, opened, architect, owner, cost_eur,
    address, website, wikidata, wikipedia_de, commons_category, image, model, model_source, coalesce(historic, false), now()
  from jsonb_populate_recordset(null::public.stadiums, coalesce(payload->'stadiums', '[]'))
  on conflict (id) do update set name = excluded.name, city = excluded.city, country = excluded.country,
    lat = excluded.lat, lng = excluded.lng, bearing = excluded.bearing, capacity = excluded.capacity,
    opened = excluded.opened, architect = excluded.architect, owner = excluded.owner, cost_eur = excluded.cost_eur,
    address = excluded.address, website = excluded.website, wikidata = excluded.wikidata,
    wikipedia_de = excluded.wikipedia_de, commons_category = excluded.commons_category, image = excluded.image,
    model = excluded.model, model_source = excluded.model_source, historic = excluded.historic, updated_at = now();
  get diagnostics n_s = row_count;

  insert into public.clubs (id, name, short_name, city, country, league_id, stadium_id, color_primary, color_secondary,
    logo_url, openligadb_id, wikidata, stadium_history, active)
  select id, name, short_name, city, country, league_id, stadium_id, color_primary, color_secondary,
    logo_url, openligadb_id, wikidata, coalesce(stadium_history, '[]'::jsonb), coalesce(active, true)
  from jsonb_populate_recordset(null::public.clubs, coalesce(payload->'clubs', '[]'))
  on conflict (id) do update set name = excluded.name, short_name = excluded.short_name, city = excluded.city,
    country = excluded.country, league_id = excluded.league_id, stadium_id = excluded.stadium_id,
    color_primary = excluded.color_primary, color_secondary = excluded.color_secondary, logo_url = excluded.logo_url,
    openligadb_id = excluded.openligadb_id, wikidata = excluded.wikidata, stadium_history = excluded.stadium_history, active = excluded.active;
  get diagnostics n_c = row_count;

  return jsonb_build_object('leagues', n_l, 'stadiums', n_s, 'clubs', n_c);
end $$;

revoke execute on function public.import_catalog(text, jsonb) from public;
grant execute on function public.import_catalog(text, jsonb) to anon, authenticated;
