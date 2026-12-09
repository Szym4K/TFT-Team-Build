-- Wklej całość w Supabase → SQL Editor → Run.
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  note text,
  author text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint teams_code_fmt check (code ~ '^02[0-9a-fA-F]{30}TFTSet[0-9A-Za-z_]{1,10}$'),
  constraint teams_name_len check (char_length(name) between 1 and 60),
  constraint teams_note_len check (note is null or char_length(note) <= 500),
  constraint teams_author_len check (author is null or char_length(author) <= 24)
);
create index if not exists teams_created_idx on public.teams (created_at desc);

-- Sekrety właścicieli (hash tokena + hash IP do limitów) – niedostępne dla klienta.
create table if not exists public.team_secrets (
  team_id uuid primary key references public.teams(id) on delete cascade,
  token_hash text not null,
  ip_hash text not null,
  created_at timestamptz not null default now()
);

alter table public.teams enable row level security;
alter table public.team_secrets enable row level security;
revoke all on public.teams, public.team_secrets from anon, authenticated;
grant select on public.teams to anon, authenticated;
drop policy if exists teams_read on public.teams;
create policy teams_read on public.teams for select to anon, authenticated using (true);
-- Brak polityk INSERT/UPDATE/DELETE: zapis wyłącznie przez funkcje poniżej.

create or replace function public._h(t text) returns text language sql immutable as
$$ select encode(sha256(convert_to(coalesce(t,''), 'utf8')), 'hex') $$;

create or replace function public.add_team(p_code text, p_name text, p_note text, p_author text, p_token text)
returns public.teams language plpgsql security definer set search_path = public as $$
declare v_ip text; v_row public.teams; v_th text;
begin
  p_code := btrim(coalesce(p_code,'')); p_name := btrim(coalesce(p_name,''));
  p_note := nullif(btrim(coalesce(p_note,'')), ''); p_author := nullif(btrim(coalesce(p_author,'')), '');
  if p_token is null or char_length(p_token) < 20 then raise exception 'bad_token'; end if;
  if p_code !~ '^02[0-9a-fA-F]{30}TFTSet[0-9A-Za-z_]{1,10}$' or p_code ~ '^02(000){10}' then raise exception 'bad_code'; end if;
  if char_length(p_name) not between 1 and 60 then raise exception 'bad_name'; end if;
  if char_length(coalesce(p_note,'')) > 500 or char_length(coalesce(p_author,'')) > 24 then raise exception 'too_long'; end if;

  v_ip := public._h('tftlobby:' || split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1));
  v_th := public._h(p_token);
  -- ochrona przed spamem: max 5 wpisów / 10 min na IP, 60 / min globalnie, limit 3000 wpisów
  if (select count(*) from team_secrets where ip_hash = v_ip and created_at > now() - interval '10 minutes') >= 5 then raise exception 'rate_limit'; end if;
  if (select count(*) from team_secrets where created_at > now() - interval '1 minute') >= 60 then raise exception 'rate_limit'; end if;
  if (select count(*) from teams) >= 3000 then raise exception 'full'; end if;
  if exists (select 1 from teams where lower(code) = lower(p_code) and lower(name) = lower(p_name)) then raise exception 'duplicate'; end if;

  insert into teams (code, name, note, author) values (p_code, p_name, p_note, p_author) returning * into v_row;
  insert into team_secrets (team_id, token_hash, ip_hash) values (v_row.id, v_th, v_ip);
  return v_row;
end $$;

create or replace function public.update_team(p_id uuid, p_token text, p_name text, p_note text)
returns public.teams language plpgsql security definer set search_path = public as $$
declare v_row public.teams;
begin
  p_name := btrim(coalesce(p_name,'')); p_note := nullif(btrim(coalesce(p_note,'')), '');
  if char_length(p_name) not between 1 and 60 then raise exception 'bad_name'; end if;
  if char_length(coalesce(p_note,'')) > 500 then raise exception 'too_long'; end if;
  if not exists (select 1 from team_secrets where team_id = p_id and token_hash = public._h(p_token)) then raise exception 'forbidden'; end if;
  update teams set name = p_name, note = p_note, updated_at = now() where id = p_id returning * into v_row;
  return v_row;
end $$;

create or replace function public.delete_team(p_id uuid, p_token text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from team_secrets where team_id = p_id and token_hash = public._h(p_token)) then raise exception 'forbidden'; end if;
  delete from teams where id = p_id;
  return true;
end $$;

revoke all on function public.add_team(text,text,text,text,text), public.update_team(uuid,text,text,text), public.delete_team(uuid,text) from public;
grant execute on function public.add_team(text,text,text,text,text), public.update_team(uuid,text,text,text), public.delete_team(uuid,text) to anon, authenticated;

-- Realtime
do $$ begin
  alter publication supabase_realtime add table public.teams;
exception when duplicate_object then null; end $$;
