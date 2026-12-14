"""Test production role functions with fake Discord/database adapters only."""
import ast
import unittest
from pathlib import Path
from types import SimpleNamespace

from offload import off

source = Path(__file__).with_name('rarible_droid.py').read_text(encoding='utf-8')
names = {'game_play_count', 'grant_game_roles', 'check_recorded_game_roles'}
module = ast.Module(body=[n for n in ast.parse(source).body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in names], type_ignores=[])

class Roles(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.rules = [{'id':'halloween-player','name':'Halloween','discord_role_id':'1234','rule':{'type':'game_played','game':'hex-match','min':1}}]
        self.calls, self.saved, self.note = [], [], ''
        outer = self
        class DB:
            def table(self, name): return self
            def upsert(self, row, **kw): outer.saved.append(row); return self
            def execute(self): return SimpleNamespace(data=[])
        async def send(uid, rid, grant): self.calls.append((uid,rid,grant)); return self.note
        self.scope = {'supabase':lambda:DB(),'load_roles':lambda:self.rules,'role_rule':lambda r:r or {},'set_discord_role':send,'GAME_ROLE_REASONS':{},'off':off}
        exec(compile(module,'production-role-functions','exec'),self.scope)

    async def test_matching_game_assigns_after_actual_play(self):
        result = await self.scope['grant_game_roles']('tester','hex-match',1)
        self.assertEqual(self.calls,[('tester','1234',True)])
        self.assertTrue(self.saved[0]['granted']); self.assertIn('unlocked',result[0])

    async def test_wrong_game_and_minimum_do_not_grant(self):
        await self.scope['grant_game_roles']('tester','snakes',9)
        await self.scope['grant_game_roles']('tester','hex-match',0)
        self.assertFalse(self.calls); self.assertFalse(self.saved)

    async def test_missing_discord_id_does_not_record_grant(self):
        self.rules[0]['discord_role_id'] = ''
        result = await self.scope['grant_game_roles']('tester','hex-match',1)
        self.assertFalse(self.calls); self.assertFalse(self.saved); self.assertIn('Admin',result[0])

    async def test_discord_permission_failure_is_pending(self):
        self.note = 'Move the bot above this role.'
        result = await self.scope['grant_game_roles']('tester','hex-match',1)
        self.assertFalse(self.saved); self.assertIn('pending',result[0])

    async def test_legacy_hook_only_counts_configured_game(self):
        counts = []
        self.scope['game_play_count'] = lambda uid,g:counts.append(g) or 1
        await self.scope['check_recorded_game_roles']('tester','snakes')
        self.assertFalse(counts)
        await self.scope['check_recorded_game_roles']('tester','hex-match')
        self.assertEqual(counts,['hex-match']); self.assertEqual(len(self.calls),1)

    async def test_role_service_failure_does_not_break_completed_game(self):
        self.scope['game_play_count'] = lambda uid,g:(_ for _ in ()).throw(RuntimeError('offline'))
        await self.scope['check_recorded_game_roles']('tester','hex-match')
        self.assertFalse(self.calls)

if __name__ == '__main__': unittest.main()
