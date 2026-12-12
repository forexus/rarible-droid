-- Per-game leaderboards. Run once in the Supabase SQL Editor, on the same project as the bot,
-- after schema.sql. Safe to run again.
begin;

create table if not exists public.game_records (
  discord_id text not null references public.profiles(discord_id) on delete cascade,
  game text not null,
  best bigint not null default 0,
  best_at timestamptz,
  plays integer not null default 0,
  wins integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (discord_id, game)
);
create index if not exists game_records_best on public.game_records (game, best desc);
create index if not exists game_records_wins on public.game_records (game, wins desc);
alter table public.game_records enable row level security;
revoke all on public.game_records from anon, authenticated;
grant all on public.game_records to service_role;

-- One finished game: keeps the best score, counts the game, and counts a win. Atomic, so two
-- games ending at the same moment cannot lose either one.
create or replace function public.record_game_score(p_discord text, p_game text, p_score bigint, p_win boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare row_out public.game_records; was bigint;
begin
  if p_score < 0 then raise exception 'bad score'; end if;
  select best into was from game_records where discord_id = p_discord and game = p_game for update;
  insert into game_records (discord_id, game, best, best_at, plays, wins, updated_at)
  values (p_discord, p_game, p_score, case when p_score > 0 then now() end, 1, case when p_win then 1 else 0 end, now())
  on conflict (discord_id, game) do update set
    best = greatest(game_records.best, excluded.best),
    best_at = case when excluded.best > game_records.best then now() else game_records.best_at end,
    plays = game_records.plays + 1,
    wins = game_records.wins + case when p_win then 1 else 0 end,
    updated_at = now()
  returning * into row_out;
  return jsonb_build_object('best', row_out.best, 'plays', row_out.plays, 'wins', row_out.wins,
                            'new_best', p_score > 0 and p_score > coalesce(was, 0));
end $$;
revoke all on function public.record_game_score(text, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.record_game_score(text, text, bigint, boolean) to service_role;

-- The top of one game's board. Dump Guys ranks by wins, every other game by best score; on a
-- tie, whoever got there first ranks higher. Paused accounts are left off.
create or replace function public.game_board(p_game text, p_limit integer)
returns table (discord_id text, username text, avatar_url text, country text, best bigint, wins integer, plays integer)
language sql stable security definer set search_path = public as $$
  select r.discord_id, p.username, p.avatar_url, p.country, r.best, r.wins, r.plays
  from game_records r join profiles p on p.discord_id = r.discord_id
  where r.game = p_game
    and (case when p_game = 'dump-guys' then r.wins > 0 else r.best > 0 end)
    and (p.banned_until is null or p.banned_until <= now())
  order by case when p_game = 'dump-guys' then r.wins else r.best end desc,
           case when p_game = 'dump-guys' then r.updated_at else r.best_at end asc
  limit least(greatest(p_limit, 1), 100)
$$;
revoke all on function public.game_board(text, integer) from public, anon, authenticated;
grant execute on function public.game_board(text, integer) to service_role;

commit;
