import unittest,asyncio
from copy import deepcopy
from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer
import hex_http,hex_match as game

class Result:
    def __init__(self,data):self.data=data
class Query:
    def __init__(self,db,name):self.db=db;self.name=name;self.filters={};self.value=None
    def select(self,*a,**kw):return self
    def eq(self,k,v):self.filters[k]=v;return self
    def upsert(self,v,**kw):self.value=v;return self
    def execute(self):
        if self.value is not None and self.db.row is None:self.db.row=deepcopy(self.value)
        return Result([deepcopy(self.db.row)] if self.db.row else [])
class DB:
    def __init__(self):self.row=None;self.points=0;self.awards=0
    def table(self,name):return Query(self,name)
    def rpc(self,name,p):
        if self.row['version']!=p['p_version']:raise ValueError('stale')
        self.row.update(state=deepcopy(p['p_state']),version=self.row['version']+1)
        self.points+=p['p_reward'];self.awards+=int(p['p_reward']>0)
        class R:
            def execute(inner):return Result({'version':self.row['version'],'points':self.points,'weekly_points':self.points})
        return R()

class Transport(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db=DB();self.grants=[];self.valid=True;self.wallet=True
        async def grant(uid,gid,count):self.grants.append((uid,gid,count));return['Halloween unlocked']
        app=web.Application();hex_http.register(app,lambda *a:self.valid,lambda uid:{'wallet_evm':'0xabc' if self.wallet else '', 'points':self.db.points,'weekly_points':self.db.points,'banned_until': '2099-01-01T00:00:00+00:00' if getattr(self,'banned',False) else None},lambda:self.db,grant)
        self.client=TestClient(TestServer(app));await self.client.start_server()
    async def asyncTearDown(self):await self.client.close()
    async def post(self,**kw):
        r=await self.client.post('/v1/games/hex-match',json={'discord_id':'123456789012345678','t':'test','s':'test',**kw});return r.status,await r.json()
    async def test_signed_session_required(self):
        self.valid=False;status,_=await self.post();self.assertEqual(status,401);self.assertIsNone(self.db.row)
    async def test_banned_account_cannot_play(self):
        self.banned=True;status,_=await self.post();self.assertEqual(status,403);self.assertIsNone(self.db.row)
    async def test_saved_wallet_required(self):
        self.wallet=False;status,_=await self.post();self.assertEqual(status,403)
    async def test_unknown_and_score_claim_rejected(self):
        status,_=await self.post(action='win',score=999999);self.assertEqual(status,400);self.assertEqual(self.db.points,0)
    async def test_state_returns_board_without_rng(self):
        status,r=await self.post(action='state');self.assertEqual(status,200);self.assertEqual(len(r['state']['board']),64);self.assertNotIn('rng',r['state']);self.assertFalse(self.grants)
    async def test_stale_tab_rejected(self):
        await self.post(action='state');a,b=game.hint(self.db.row['state']);status,r=await self.post(action='swap',version=99,action_id='bad',payload={'a':a,'b':b});self.assertEqual(status,409);self.assertEqual(self.db.row['state']['turns'],0)
    async def test_duplicate_action_is_idempotent(self):
        await self.post(action='state');a,b=game.hint(self.db.row['state']);args=dict(action='swap',version=0,action_id='same',payload={'a':a,'b':b})
        _,r=await self.post(**args);_,r2=await self.post(**args);self.assertTrue(r2['duplicate']);self.assertEqual(r['state'],r2['state']);self.assertEqual(len(self.grants),1)
    async def test_concurrent_tabs_only_one_transition(self):
        await self.post(action='state');a,b=game.hint(self.db.row['state']);args=dict(action='swap',version=0,payload={'a':a,'b':b})
        results=await asyncio.gather(self.post(**args,action_id='one'),self.post(**args,action_id='two'))
        self.assertEqual(sorted(r[0] for r in results),[200,409]);self.assertEqual(self.db.row['state']['total_turns'],1)
    async def test_server_reward_once_and_game_role(self):
        await self.post(action='state');self.db.row['state']['goals']={'frost':0,'orders':{},'drops':0};a,b=game.hint(self.db.row['state']);args=dict(action='swap',version=0,action_id='won',payload={'a':a,'b':b})
        _,r=await self.post(**args);self.assertEqual(r['reward'],11);self.assertEqual(r['weekly_points'],11);self.assertEqual(self.db.awards,1);self.assertEqual(self.grants[0][1],'hex-match')
        await self.post(**args);self.assertEqual(self.db.awards,1)

class NResult:
    def __init__(self,data):self.data=data
class NQuery:
    def __init__(self,db,name):self.db=db;self.name=name;self.filters={};self.payload=None;self.op='select'
    def select(self,*a,**k):return self
    def limit(self,*a,**k):return self
    def eq(self,k,v):self.filters[k]=v;return self
    def insert(self,v):self.op='insert';self.payload=v;return self
    def update(self,v):self.op='update';self.payload=v;return self
    def execute(self):
        if self.name=='arcade_game_state':
            raise RuntimeError("Could not find the table public.arcade_game_state in the schema cache")
        if self.name=='point_ledger':return NResult([])
        row=self.db.nonce
        if self.op=='insert':
            self.db.nonce=dict(self.payload);return NResult([self.db.nonce])
        if self.op=='update':
            if row and row.get('nonce')==self.filters.get('nonce') and row.get('discord_id')==self.filters.get('discord_id'):
                row.update(self.payload);return NResult([row])
            return NResult([])
        if row and all(row.get(k)==v for k,v in self.filters.items()):return NResult([row])
        return NResult([])
class NDB:
    def __init__(self):self.nonce=None;self.points=4
    def table(self,name):return NQuery(self,name)

class Fallback(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.db=NDB();self.awards=0
        def award(uid,delta,reason,kind):
            self.awards+=1;self.db.points+=delta;return self.db.points
        app=web.Application();hex_http.register(app,lambda *a:True,lambda uid:{'wallet_evm':'0xabc','points':self.db.points,'weekly_points':self.db.points},lambda:self.db,lambda *a:asyncio.sleep(0,result=[]),award)
        self.client=TestClient(TestServer(app));await self.client.start_server()
    async def asyncTearDown(self):await self.client.close()
    async def post(self,**kw):
        r=await self.client.post('/v1/games/hex-match',json={'discord_id':'123456789012345678','t':'t','s':'s',**kw});return r.status,await r.json()
    async def test_missing_table_still_saves(self):
        status,r=await self.post(action='state')
        self.assertEqual(status,200);self.assertEqual(len(r['state']['board']),64);self.assertIsNotNone(self.db.nonce)
        status,again=await self.post(action='state')
        self.assertEqual(status,200);self.assertEqual(again['version'],r['version'])

if __name__=='__main__':unittest.main()
