"""Daily Fortune: existing signed Discord session + atomic Supabase award/cooldown."""
from __future__ import annotations
import asyncio
import re
import secrets
import json
from datetime import datetime, timezone
from uuid import UUID
from aiohttp import web
from offload import off

PRIZES=(1,2,3,5,10,15,20,25,30,40,50,60,75,100,125,150,175,200,250,300,350,400,500,600,700,800,900,1000,1100,1200,1400,1600,1800,1900,2000,10000)
ALLOWED={'discord_id','username','t','s','action','request_id'}

def register(app,signature_ok,profile_row,supabase):
    async def endpoint(request):
        def reply(body,status=200):
            return web.json_response(body,status=status,headers={'Cache-Control':'no-store, private'})
        if request.content_length and request.content_length>4096:
            return reply({'ok':False,'error':'Request too large.'},413)
        try:
            raw=await request.read()
            if len(raw)>4096:return reply({'ok':False,'error':'Request too large.'},413)
            body=json.loads(raw)
        except Exception:return reply({'ok':False,'error':'Invalid request.'},400)
        if not isinstance(body,dict) or set(body)-ALLOWED:
            return reply({'ok':False,'error':'Unsupported spin fields. Rewards are selected by the server.'},400)
        uid=str(body.get('discord_id') or '')
        if not re.fullmatch(r'\d{15,22}',uid) or not await off(signature_ok,uid,str(body.get('t') or ''),str(body.get('s') or '')):
            return reply({'ok':False,'error':'Open a fresh Discord /verify link.'},401)
        action=body.get('action','state')
        if not isinstance(action,str) or action not in {'state','spin'}:return reply({'ok':False,'error':'Unknown action.'},400)
        rid=None
        if action=='spin':
            try:rid=str(UUID(str(body.get('request_id') or '')))
            except (ValueError,TypeError,AttributeError):return reply({'ok':False,'error':'A valid request ID is required.'},400)
        try:
            profile=await off(profile_row,uid)
            if not profile or not any(profile.get(k) for k in ['wallet_evm','wallet_sol','wallet']):
                return reply({'ok':False,'error':'Save your verified wallet first.'},403)
            until=profile.get('banned_until')
            if until:
                stamp=datetime.fromisoformat(str(until).replace('Z','+00:00'))
                if stamp.tzinfo is None:stamp=stamp.replace(tzinfo=timezone.utc)
                if stamp>datetime.now(timezone.utc):return reply({'ok':False,'error':'Point rewards are paused on this account.'},403)
            db=supabase()
            if db is None:return reply({'ok':False,'error':'Daily Fortune needs its bot database migration.'},503)
            params={'p_discord':uid}
            rpc='daily_fortune_status'
            if action=='spin':
                rpc='daily_fortune_spin';params.update(p_request=rid,p_slot=secrets.randbelow(len(PRIZES)))
            result=await off(lambda:db.rpc(rpc,params).execute().data)
            if isinstance(result,list):result=result[0] if result else None
            if not isinstance(result,dict):raise ValueError('Invalid database response')
            result={**result,'prizes':list(PRIZES)}
            return reply(result,409 if result.get('code')=='cooldown' else 200)
        except Exception:
            # No fallback credit or client-controlled success when persistence is unavailable.
            return reply({'ok':False,'error':'The spin could not be confirmed. Retry with the same request ID or refresh to check your saved receipt.'},503)
    app.router.add_post('/v1/games/daily-fortune',endpoint)
