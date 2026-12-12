// Checks deploy/supabase/game-boards.sql on a local Postgres (PGlite) with the real schema.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs'; import assert from 'node:assert/strict'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = new PGlite();
await db.exec('create role anon; create role authenticated; create role service_role;');
await db.exec(fs.readFileSync(path.join(root, 'deploy/supabase/schema.sql'), 'utf8').replace('create extension if not exists pgcrypto;', ''));
const sql = fs.readFileSync(path.join(root, 'deploy/supabase/game-boards.sql'), 'utf8');
await db.exec(sql); await db.exec(sql);   // running it twice is safe
await db.exec("insert into profiles(discord_id, username) values ('1','Ann'),('2','Bo'),('3','Cy')");
const rec = async (id, game, score, win) => (await db.query('select record_game_score($1,$2,$3,$4) as r', [id, game, score, win])).rows[0].r;
assert.equal((await rec('1', 'pinball', 500, false)).new_best, true);
assert.equal((await rec('1', 'pinball', 300, false)).new_best, false);
assert.deepEqual(await rec('1', 'pinball', 700, false), { best: 700, plays: 3, wins: 0, new_best: true });
await rec('2', 'pinball', 900, false);
await rec('3', 'pinball', 5000, false);
await db.exec("update profiles set banned_until = now() + interval '1 day' where discord_id = '3'");
let board = (await db.query("select * from game_board('pinball', 25)")).rows;
assert.deepEqual(board.map((r) => [r.username, Number(r.best)]), [['Bo', 900], ['Ann', 700]]);
await rec('1', 'dump-guys', 0, true); await rec('2', 'dump-guys', 0, true); await rec('2', 'dump-guys', 0, true);
board = (await db.query("select * from game_board('dump-guys', 25)")).rows;
assert.deepEqual(board.map((r) => [r.username, r.wins]), [['Bo', 2], ['Ann', 1]]);
assert.equal((await db.query("select * from game_board('rariman', 25)")).rows.length, 0);
let refused = false; try { await rec('1', 'pinball', -1, false); } catch { refused = true; } assert(refused);
// the public roles cannot read the table or call the functions
for (const role of ['anon', 'authenticated']) {
  await db.exec(`set role ${role}`);
  for (const q of ['select * from game_records', "select record_game_score('1','pinball',9,false)", "select * from game_board('pinball', 5)"]) {
    let denied = false; try { await db.query(q); } catch { denied = true; } assert(denied, `${role}: ${q}`);
  }
  await db.exec('reset role');
}
// deleting a profile removes its records
await db.exec("delete from profiles where discord_id = '1'");
assert.equal((await db.query("select count(*)::int as n from game_records where discord_id = '1'")).rows[0].n, 0);
console.log('game-boards.sql ok');
