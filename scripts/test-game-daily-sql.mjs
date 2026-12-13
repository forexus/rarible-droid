// node scripts/test-game-daily-sql.mjs — runs game-boards.sql and game-daily.sql on a throwaway database.
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role;
create table profiles(discord_id text primary key, username text, avatar_url text, country text, points int not null default 0, weekly_points int not null default 0, banned_until timestamptz);
create table point_ledger(id bigserial, discord_id text, delta int, reason text, kind text, created_at timestamptz default now());
create function award_points(p_discord text, p_delta integer, p_reason text, p_kind text) returns integer language plpgsql as $$ declare b integer; begin
  update profiles set points = points + p_delta, weekly_points = weekly_points + case when p_kind = 'earn' then p_delta else 0 end where discord_id = p_discord returning points into b;
  insert into point_ledger(discord_id, delta, reason, kind) values (p_discord, p_delta, p_reason, p_kind); return b; end $$;
insert into profiles(discord_id, username) values ('a','Ann'),('b','Bo'),('c','Cy'),('d','Di'),('x','Banned');
update profiles set banned_until = now() + interval '1 day' where discord_id = 'x';`);
await db.exec(fs.readFileSync("deploy/supabase/game-boards.sql", "utf8"));
const sql = fs.readFileSync("deploy/supabase/game-daily.sql", "utf8");
await db.exec(sql); await db.exec(sql);   // safe to run twice
const one = async (q, p = []) => (await db.query(q, p)).rows;
const ok = (cond, what) => { if (!cond) throw new Error(what); };

// the day changes at 23:00 UTC
ok((await one("select game_day('2026-12-12 22:59:59+00') d"))[0].d.toISOString().startsWith("2026-12-12"), "22:59 is the same date");
ok((await one("select game_day('2026-12-12 23:00:00+00') d"))[0].d.toISOString().startsWith("2026-12-13"), "23:00 is the next date");

// scores land on both boards
for (const [who, score] of [["a", 500], ["b", 900], ["c", 700], ["d", 100], ["x", 99999], ["a", 800], ["a", 300]]) await one("select record_game_score($1,'pinball',$2,false)", [who, score]);
const today = (await one("select game_day() d"))[0].d;
let rows = await one("select discord_id, best, plays from game_board_daily('pinball', $1, 25)", [today]);
ok(JSON.stringify(rows.map((r) => [r.discord_id, Number(r.best), r.plays])) === JSON.stringify([["b", 900, 1], ["a", 800, 3], ["c", 700, 1], ["d", 100, 1]]), "daily board order, paused member left off: " + JSON.stringify(rows));
ok((await one("select count(*) n from game_board('pinball', 25)"))[0].n === 4n || Number((await one("select count(*) n from game_board('pinball', 25)"))[0].n) === 4, "all-time board still works");

// an open day cannot be paid
let refused = false; try { await one("select pay_game_day($1,'pinball','Pinball',array[5000,2500,1250])", [today]); } catch { refused = true; }
ok(refused, "today is not paid early");

// move the scores to yesterday and pay: once only
await db.exec("update game_daily set day = day - 1");
const day = (await one("select (game_day() - 1) d"))[0].d;
let paid = (await one("select pay_game_day($1,'pinball','Pinball',array[5000,2500,1250]) p", [day]))[0].p;
ok(JSON.stringify(paid.map((p) => [p.place, p.discord_id, p.points])) === JSON.stringify([[1, "b", 5000], [2, "a", 2500], [3, "c", 1250]]), "prizes: " + JSON.stringify(paid));
paid = (await one("select pay_game_day($1,'pinball','Pinball',array[5000,2500,1250]) p", [day]))[0].p;
ok(paid.length === 0, "a second call pays nothing");
rows = await one("select discord_id, points, weekly_points from profiles order by 1");
ok(JSON.stringify(rows.map((r) => [r.discord_id, r.points])) === JSON.stringify([["a", 2500], ["b", 5000], ["c", 1250], ["d", 0], ["x", 0]]), "points: " + JSON.stringify(rows));
ok((await one("select count(*)::int n from point_ledger where reason = 'Daily prize: Pinball'"))[0].n === 3, "three ledger lines");

// Dump Guys ranks by wins that day; a day nobody played pays nothing
for (const who of ["d", "d", "c"]) await one("select record_game_score($1,'dump-guys',0,true)", [who]);
await db.exec("update game_daily set day = day - 1 where game = 'dump-guys'");
paid = (await one("select pay_game_day($1,'dump-guys','Dump Guys',array[5000,2500,1250]) p", [day]))[0].p;
ok(JSON.stringify(paid.map((p) => [p.discord_id, Number(p.score), p.points])) === JSON.stringify([["d", 2, 5000], ["c", 1, 2500]]), "wins board: " + JSON.stringify(paid));
ok((await one("select pay_game_day($1,'r-stack','R-Stack',array[5000,2500,1250]) p", [day]))[0].p.length === 0, "empty day");
console.log("game-daily.sql ok");
