-- Run on the SAME Supabase project used by the Discord bot, after schema.sql.
-- This is not the website's optional Neon/auth database.
begin;
alter table public.roles drop constraint if exists roles_role_group_check;
alter table public.roles add constraint roles_role_group_check check
  (role_group in ('gacha','trader','partner','verified','gaming'));

create table if not exists public.arcade_game_state (
  discord_id text not null references public.profiles(discord_id) on delete cascade,
  game_id text not null,
  state jsonb not null,
  version integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key(discord_id,game_id)
);
alter table public.arcade_game_state enable row level security;
revoke all on public.arcade_game_state from anon,authenticated;
grant all on public.arcade_game_state to service_role;

-- Row-lock + version compare makes action retries, level rewards and state
-- changes atomic across bot workers. The service-role bot is the only caller.
create or replace function public.commit_arcade_game(
  p_discord text,p_game text,p_version integer,p_state jsonb,p_reward integer
) returns jsonb language plpgsql security definer set search_path=public as $$
declare current_version integer; balance integer; weekly_balance integer; paused timestamptz;
begin
  if p_game <> 'hex-match' or p_reward<0 or p_reward>25 then raise exception 'bad game reward'; end if;
  -- Always lock profile first, matching award_points' lock order.
  select points,banned_until,weekly_points into balance,paused,weekly_balance from profiles where discord_id=p_discord for update;
  if balance is null then raise exception 'unknown profile'; end if;
  if paused is not null and paused>now() then raise exception 'earning paused'; end if;
  select version into current_version from arcade_game_state
    where discord_id=p_discord and game_id=p_game for update;
  if current_version is null or current_version<>p_version then raise exception 'stale game version'; end if;
  if p_reward>0 then
    balance:=award_points(p_discord,p_reward,'Hex & Match level ' || (p_state->>'level'),'earn');
  end if;
  update arcade_game_state set state=p_state,version=version+1,updated_at=now()
    where discord_id=p_discord and game_id=p_game;
  select weekly_points into weekly_balance from profiles where discord_id=p_discord;
  return jsonb_build_object('version',current_version+1,'points',balance,'weekly_points',weekly_balance);
end $$;
revoke all on function public.commit_arcade_game(text,text,integer,jsonb,integer) from public,anon,authenticated;
grant execute on function public.commit_arcade_game(text,text,integer,jsonb,integer) to service_role;

insert into public.roles(id,role_group,name,blurb,badge,discord_role_id,rule)
values ('halloween-player','gaming','Halloween','Play Hex & Match during the Halloween arcade event.',false,null,
  '{"type":"game_played","game":"hex-match","min":1}'::jsonb)
on conflict(id) do nothing;
commit;
