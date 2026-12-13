-- Daily leaderboards per game, with prizes for the top three. Run once in the Supabase SQL Editor,
-- on the same project as the bot, after game-boards.sql. Safe to run again.
--
-- A board day ends at 23:00 UTC. A score sent at 22:59 counts for that date, one at 23:00 for the next.
begin;

create table if not exists public.game_daily (
  day date not null,
  game text not null,
  discord_id text not null references public.profiles(discord_id) on delete cascade,
  best bigint not null default 0,
  best_at timestamptz,
  plays integer not null default 0,
  wins integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (day, game, discord_id)
);
create index if not exists game_daily_best on public.game_daily (day, game, best desc);
alter table public.game_daily enable row level security;
revoke all on public.game_daily from anon, authenticated;
grant all on public.game_daily to service_role;

-- Who was paid for each finished day. One row per day, game and place: a day is never paid twice.
create table if not exists public.game_daily_prizes (
  day date not null,
  game text not null,
  place integer not null,
  discord_id text not null,
  score bigint not null,
  points integer not null,
  paid_at timestamptz not null default now(),
  primary key (day, game, place)
);
create index if not exists game_daily_prizes_game on public.game_daily_prizes (game, day desc);
alter table public.game_daily_prizes enable row level security;
revoke all on public.game_daily_prizes from anon, authenticated;
grant all on public.game_daily_prizes to service_role;

-- The board day a moment belongs to.
create or replace function public.game_day(p_at timestamptz default now())
returns date language sql stable as $$ select ((p_at at time zone 'UTC') + interval '1 hour')::date $$;

-- One finished game: keeps the best score ever and today's best, counts the game, and counts a win.
create or replace function public.record_game_score(p_discord text, p_game text, p_score bigint, p_win boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare row_out public.game_records; was bigint; today date := game_day(now());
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
  insert into game_daily (day, game, discord_id, best, best_at, plays, wins, updated_at)
  values (today, p_game, p_discord, p_score, case when p_score > 0 then now() end, 1, case when p_win then 1 else 0 end, now())
  on conflict (day, game, discord_id) do update set
    best = greatest(game_daily.best, excluded.best),
    best_at = case when excluded.best > game_daily.best then now() else game_daily.best_at end,
    plays = game_daily.plays + 1,
    wins = game_daily.wins + case when p_win then 1 else 0 end,
    updated_at = case when p_win or excluded.best > game_daily.best then now() else game_daily.updated_at end;
  return jsonb_build_object('best', row_out.best, 'plays', row_out.plays, 'wins', row_out.wins,
                            'new_best', p_score > 0 and p_score > coalesce(was, 0));
end $$;
revoke all on function public.record_game_score(text, text, bigint, boolean) from public, anon, authenticated;
grant execute on function public.record_game_score(text, text, bigint, boolean) to service_role;

-- The top of one game's board for one day. Dump Guys ranks by wins that day, every other game by
-- the day's best score; on a tie, whoever got there first ranks higher. Paused accounts are left off.
create or replace function public.game_board_daily(p_game text, p_day date, p_limit integer)
returns table (discord_id text, username text, avatar_url text, country text, best bigint, wins integer, plays integer)
language sql stable security definer set search_path = public as $$
  select d.discord_id, p.username, p.avatar_url, p.country, d.best, d.wins, d.plays
  from game_daily d join profiles p on p.discord_id = d.discord_id
  where d.day = p_day and d.game = p_game
    and (case when p_game = 'dump-guys' then d.wins > 0 else d.best > 0 end)
    and (p.banned_until is null or p.banned_until <= now())
  order by case when p_game = 'dump-guys' then d.wins else d.best end desc,
           case when p_game = 'dump-guys' then d.updated_at else d.best_at end asc
  limit least(greatest(p_limit, 1), 100)
$$;
revoke all on function public.game_board_daily(text, date, integer) from public, anon, authenticated;
grant execute on function public.game_board_daily(text, date, integer) to service_role;

-- Pay the top of one finished day for one game: p_prizes[1] to first place, and so on. The prize
-- rows and the points are written together, so a day is paid once however often this is called.
-- Returns the rows it paid (none when the day was already paid or nobody played).
create or replace function public.pay_game_day(p_day date, p_game text, p_label text, p_prizes integer[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; n integer := 0; paid jsonb := '[]'::jsonb;
begin
  if p_day >= game_day(now()) then raise exception 'that day is still open'; end if;
  perform pg_advisory_xact_lock(hashtext('game-day:' || p_day::text || ':' || p_game));
  if exists (select 1 from game_daily_prizes where day = p_day and game = p_game) then return paid; end if;
  for r in
    select d.discord_id, (case when p_game = 'dump-guys' then d.wins else d.best end)::bigint as score
    from game_daily d join profiles p on p.discord_id = d.discord_id
    where d.day = p_day and d.game = p_game
      and (case when p_game = 'dump-guys' then d.wins > 0 else d.best > 0 end)
      and (p.banned_until is null or p.banned_until <= now())
    order by case when p_game = 'dump-guys' then d.wins else d.best end desc,
             case when p_game = 'dump-guys' then d.updated_at else d.best_at end asc
    limit coalesce(array_length(p_prizes, 1), 0)
  loop
    n := n + 1;
    insert into game_daily_prizes (day, game, place, discord_id, score, points) values (p_day, p_game, n, r.discord_id, r.score, p_prizes[n]);
    perform award_points(r.discord_id, p_prizes[n], 'Daily prize: ' || p_label, 'earn');
    paid := paid || jsonb_build_object('place', n, 'discord_id', r.discord_id, 'score', r.score, 'points', p_prizes[n]);
  end loop;
  delete from game_daily where day < p_day - 90;
  return paid;
end $$;
revoke all on function public.pay_game_day(date, text, text, integer[]) from public, anon, authenticated;
grant execute on function public.pay_game_day(date, text, text, integer[]) to service_role;

commit;
