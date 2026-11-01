import unittest
from unittest.mock import patch
from uuid import uuid4
from aiohttp import web
from aiohttp.test_utils import TestClient,TestServer
import daily_fortune_http as api

class DB:
 def __init__(self):self.calls=[];self.cooldown=False;self.fail=False
 def rpc(self,name,params):
  self.calls.append((name,params))
  class Query:
   def execute(inner):
    if self.fail:raise RuntimeError('offline')
    class Result:pass
    r=Result();r.data={'ok':not self.cooldown,'points':15,'weekly_points':15,'can_spin':not self.cooldown,'server_now':'2026-10-28T00:00:00Z'}
    if name=='daily_fortune_spin':r.data['spin']={'reward':api.PRIZES[params['p_slot']],'request_id':params['p_request']}
    if self.cooldown:r.data['code']='cooldown'
    return r
  return Query()

class Transport(unittest.IsolatedAsyncioTestCase):
 async def asyncSetUp(self):
  self.db=DB();self.valid=True;self.wallet=True;self.banned=False
  app=web.Application()
  api.register(app,lambda *args:self.valid,lambda uid:{'wallet_evm':'verified' if self.wallet else None,'banned_until':'2099-01-01T00:00:00Z' if self.banned else None},lambda:self.db)
  self.client=TestClient(TestServer(app));await self.client.start_server()
 async def asyncTearDown(self):await self.client.close()
 async def post(self,**extra):
  r=await self.client.post('/v1/games/daily-fortune',json={'discord_id':'123456789012345678','t':'valid','s':'valid',**extra});return r,await r.json()
 async def test_requires_signed_session(self):
  self.valid=False;r,_=await self.post();self.assertEqual(r.status,401);self.assertFalse(self.db.calls)
 async def test_requires_saved_wallet(self):
  self.wallet=False;r,_=await self.post();self.assertEqual(r.status,403);self.assertFalse(self.db.calls)
 async def test_paused_account_cannot_spin(self):
  self.banned=True;r,_=await self.post(action='spin',request_id=str(uuid4()));self.assertEqual(r.status,403);self.assertFalse(self.db.calls)
 async def test_rejects_client_reward_claim(self):
  r,_=await self.post(action='spin',request_id=str(uuid4()),reward=10000);self.assertEqual(r.status,400);self.assertFalse(self.db.calls)
 async def test_rejects_client_prize_index(self):
  r,_=await self.post(action='spin',request_id=str(uuid4()),p_slot=35);self.assertEqual(r.status,400);self.assertFalse(self.db.calls)
 async def test_rejects_bad_request_uuid(self):
  r,_=await self.post(action='spin',request_id='bad');self.assertEqual(r.status,400)
 async def test_rejects_malformed_action(self):
  r,_=await self.post(action=['spin']);self.assertEqual(r.status,400)
 async def test_status_does_not_draw_or_credit(self):
  with patch('daily_fortune_http.secrets.randbelow') as rng:r,body=await self.post(action='state')
  self.assertEqual(r.status,200);rng.assert_not_called();self.assertEqual(self.db.calls[0][0],'daily_fortune_status');self.assertEqual(len(body['prizes']),36);self.assertIn('no-store',r.headers['Cache-Control'])
 async def test_spin_uses_crypto_rng_and_only_fixed_rpc_parameters(self):
  rid=str(uuid4())
  with patch('daily_fortune_http.secrets.randbelow',return_value=35) as rng:r,body=await self.post(action='spin',request_id=rid)
  rng.assert_called_once_with(36);self.assertEqual(r.status,200);self.assertEqual(body['spin']['reward'],10000);self.assertEqual(self.db.calls[0],('daily_fortune_spin',{'p_discord':'123456789012345678','p_request':rid,'p_slot':35}))
 async def test_database_cooldown_maps_to_409(self):
  self.db.cooldown=True;r,body=await self.post(action='spin',request_id=str(uuid4()));self.assertEqual(r.status,409);self.assertFalse(body['ok'])
 async def test_failure_never_falls_back_to_fake_award(self):
  self.db.fail=True;r,body=await self.post(action='spin',request_id=str(uuid4()));self.assertEqual(r.status,503);self.assertFalse(body['ok']);self.assertNotIn('points',body)
 async def test_body_size_limit(self):
  r,_=await self.post(username='x'*5000);self.assertEqual(r.status,413)

if __name__=='__main__':unittest.main()
