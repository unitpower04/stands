-- feste search_path für Hilfsfunktionen (Supabase-Linter)
alter function public.season_of(date) set search_path = public;
alter function private.clean_club_name(text) set search_path = public;
alter function private.km(float8, float8, float8, float8) set search_path = public;
alter function private.urldecode(text) set search_path = public;
alter function private.norm_club(text) set search_path = public;
alter function private.junk_ground(text) set search_path = public;
alter function private.clean_ground_name(text) set search_path = public;
