import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';import assert from 'node:assert/strict';import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');const db=new PGlite();
await db.exec('create role anon; create role authenticated; create role service_role;');
const schema=fs.readFileSync(path.join(root,'deploy/supabase/schema.sql'),'utf8').replace('create extension if not exists pgcrypto;','');
await db.exec(schema);await db.exec(fs.readFileSync(path.join(root,'deploy/supabase/hex-match.sql'),'utf8'));
await db.exec("insert into profiles(discord_id) values ('test-player');insert into arcade_game_state(discord_id,game_id,state) values('test-player','hex-match','{}');");
const q=await db.query("select commit_arcade_game('test-player','hex-match',0,'{\"level\":1}',11) as result");assert.equal(q.rows[0].result.points,11);
let stale=false;try{await db.query("select commit_arcade_game('test-player','hex-match',0,'{}',11)")}catch{stale=true}assert(stale);
assert.equal((await db.query('select count(*)::int as n from point_ledger')).rows[0].n,1);
assert.equal((await db.query('select points from profiles')).rows[0].points,11);
assert.equal((await db.query('select version from arcade_game_state')).rows[0].version,1);
await db.exec("update profiles set banned_until=now()+interval '1 day'");let blocked=false;try{await db.query("select commit_arcade_game('test-player','hex-match',1,'{}',11)")}catch{blocked=true}assert(blocked);assert.equal((await db.query('select version from arcade_game_state')).rows[0].version,1);
await db.exec('set role anon');let denied=false;try{await db.query('select * from arcade_game_state')}catch{denied=true}assert(denied);await db.exec('reset role');
assert.equal((await db.query("select rule->>'type' as kind from roles where id='halloween-player'")).rows[0].kind,'game_played');await db.close();console.log('PASS: SQL migration, atomic reward/state commit, stale-version deduplication, ban guard, private game state and Halloween role seed.');

