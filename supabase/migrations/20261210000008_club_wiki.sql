-- Vereinswappen, Wikipedia-Artikel und Stadion-Infos von Wikipedia/Wikidata (freie Inhalte) für kleinere Vereine.
alter table public.clubs add column if not exists wikipedia_de text;
alter table public.clubs add column if not exists wiki_checked timestamptz;

-- payload: {clubs:[{id, logo_url?, wikipedia_de?, wikidata?}], stadiums:[{id, wikipedia_de?, wikidata?, image?, commons_category?, capacity?, opened?}]}
-- Vorhandene Werte werden nie überschrieben; jeder gemeldete Verein gilt als geprüft.
create or replace function public.import_wiki(secret text, payload jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n_clubs int := 0; n_stadiums int := 0;
begin
  if secret is null or length(secret) < 24 or secret is distinct from (select value from private.settings where key = 'import_secret') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update clubs c set
    logo_url = coalesce(c.logo_url, nullif(x->>'logo_url', '')),
    wikipedia_de = coalesce(c.wikipedia_de, nullif(x->>'wikipedia_de', '')),
    wikidata = coalesce(c.wikidata, nullif(x->>'wikidata', '')),
    wiki_checked = now()
  from jsonb_array_elements(coalesce(payload->'clubs', '[]')) x
  where c.id = x->>'id';
  get diagnostics n_clubs = row_count;
  update stadiums s set
    wikipedia_de = coalesce(s.wikipedia_de, nullif(x->>'wikipedia_de', '')),
    wikidata = coalesce(s.wikidata, nullif(x->>'wikidata', '')),
    image = coalesce(s.image, nullif(x->>'image', '')),
    commons_category = coalesce(s.commons_category, nullif(x->>'commons_category', '')),
    capacity = coalesce(s.capacity, (x->>'capacity')::int),
    opened = coalesce(s.opened, (x->>'opened')::int)
  from jsonb_array_elements(coalesce(payload->'stadiums', '[]')) x
  where s.id = x->>'id';
  get diagnostics n_stadiums = row_count;
  return jsonb_build_object('clubs', n_clubs, 'stadiums', n_stadiums);
end $$;
revoke all on function public.import_wiki(text, jsonb) from public;
grant execute on function public.import_wiki(text, jsonb) to anon, authenticated;
