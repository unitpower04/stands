-- are_friends nur für angemeldete Nutzer (wird in RLS-Policies genutzt)
revoke execute on function public.are_friends(uuid, uuid) from public, anon;
grant execute on function public.are_friends(uuid, uuid) to authenticated;
