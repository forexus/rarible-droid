"""Authenticated Hex & Match transport, mounted by rarible_droid.py."""
from __future__ import annotations
import asyncio
import json
import secrets
from datetime import datetime, timezone
from aiohttp import web
import hex_match as game
from offload import off

FAR = "2035-01-01T00:00:00+00:00"

def nonce_key(uid: str) -> str:
    return f"hex-match:{uid}"

def schema_missing(exc: BaseException) -> bool:
    text = f"{exc} {getattr(exc, 'code', '')}".lower()
    return any(token in text for token in (
        "arcade_game_state", "commit_arcade_game", "pgrst205", "pgrst202",
        "42p01", "42883", "schema cache", "could not find the function", "could not find the table",
    ))

def saved_plays(db, discord_id: str) -> int:
    try:
        rows = db.table("arcade_game_state").select("state").eq("discord_id", discord_id).eq("game_id", game.GAME).limit(1).execute().data or []
        if rows:
            return int((rows[0].get("state") or {}).get("plays") or 0)
    except Exception:
        pass
    try:
        rows = db.table("verify_nonces").select("discord_id").eq("nonce", nonce_key(discord_id)).limit(1).execute().data or []
        if not rows:
            return 0
        data = json.loads(rows[0].get("discord_id") or "{}")
        state = data.get("state") if isinstance(data, dict) else None
        return int((state or {}).get("plays") or 0)
    except Exception:
        return 0

def register(app, signature_ok, profile_row, supabase, grant_roles, award=None):
    locks = {}
    flags = {"nonce": False}

    async def balances(uid, points, weekly):
        if points is not None and weekly is not None:
            return int(points), int(weekly)
        row = await off(profile_row, uid) or {}
        return int(row.get("points") if points is None else points), int(row.get("weekly_points") if weekly is None else weekly)

    async def finish(uid, state, played, points, weekly, version, frames, reward):
        notices = []
        if played or (state.get("plays") or 0):
            try:
                notices = await grant_roles(uid, game.GAME, state["plays"])
            except Exception:
                notices = ["Role check is pending. Use Check roles on your profile to retry."]
        got_points, got_weekly = await balances(uid, points, weekly)
        return web.json_response({
            "ok": True, "state": game.public(state), "version": version, "frames": frames,
            "reward": reward, "points": got_points, "weekly_points": got_weekly, "roles": notices,
        })

    async def play_nonce(db, uid, body, action, profile):
        key = nonce_key(uid)
        rows = await off(lambda: db.table("verify_nonces").select("discord_id").eq("nonce", key).limit(1).execute().data or [])
        raw = rows[0].get("discord_id") if rows else None
        if raw:
            saved = json.loads(raw)
            old, version = saved["state"], int(saved.get("version") or 0)
        else:
            old, version = game.create(secrets.randbits(32)), 0
        action_id = str(body.get("action_id") or "")[:80]
        if action != "state":
            if not action_id or not isinstance(body.get("version"), int):
                raise ValueError("Refresh the board and try again.")
            if old.get("last_action") == action_id:
                points, weekly = await balances(uid, None, None)
                return web.json_response({"ok": True, "state": game.public(old), "version": version, "frames": [], "points": points, "weekly_points": weekly, "duplicate": True})
            if version != body["version"]:
                return web.json_response({"ok": False, "error": "This board changed in another tab. Reloading it.", "state": game.public(old), "version": version}, status=409)
        payload = body.get("payload") if isinstance(body.get("payload"), dict) else {}
        state, frames, reward, played = game.act(old, action, payload)
        if action != "state":
            state["last_action"] = action_id
        points = int(profile.get("points") or 0)
        weekly = int(profile.get("weekly_points") or 0)
        if reward and award is not None:
            reason = f"Hex & Match level {state.get('level')} · {action_id}"
            def pay_once(points, weekly):
                already = db.table("point_ledger").select("id").eq("discord_id", uid).eq("reason", reason).limit(1).execute().data or []
                if already:
                    return points, weekly
                return int(award(uid, reward, reason, "earn")), int((profile_row(uid) or {}).get("weekly_points") or 0)

            points, weekly = await off(pay_once, points, weekly)
        if state != old or raw is None:
            packed = json.dumps({"version": version + 1, "state": state}, separators=(",", ":"))
            if raw is None:
                await off(lambda: db.table("verify_nonces").insert({"nonce": key, "discord_id": packed, "expires_at": FAR}).execute())
            else:
                saved_row = await off(lambda: db.table("verify_nonces").update({"discord_id": packed}).eq("nonce", key).eq("discord_id", raw).execute())
                if not (saved_row.data or []):
                    return web.json_response({"ok": False, "error": "This board changed in another tab. Reloading it.", "state": game.public(old), "version": version}, status=409)
            version += 1
        return await finish(uid, state, played, points, weekly, version, frames, reward)

    async def endpoint(request):
        if request.content_length and request.content_length > 4096:
            return web.json_response({"ok": False, "error": "Request too large."}, status=413)
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"ok": False, "error": "Bad request."}, status=400)
        if not isinstance(body, dict):
            return web.json_response({"ok": False, "error": "Bad request."}, status=400)
        uid = str(body.get("discord_id") or "")
        if not await off(signature_ok, uid, str(body.get("t") or ""), str(body.get("s") or "")):
            return web.json_response({"ok": False, "error": "Run /verify again to refresh your session."}, status=401)
        profile = await off(profile_row, uid)
        if not profile or not (profile.get("wallet_evm") or profile.get("wallet_sol") or profile.get("wallet")):
            return web.json_response({"ok": False, "error": "Save your verified wallet first."}, status=403)
        until = profile.get("banned_until")
        if until:
            try:
                if datetime.fromisoformat(str(until).replace("Z", "+00:00")) > datetime.now(timezone.utc):
                    return web.json_response({"ok": False, "error": "Game rewards are paused on this account."}, status=403)
            except ValueError:
                pass
        db = supabase()
        if db is None:
            return web.json_response({"ok": False, "error": "The game needs the bot database."}, status=503)
        action = str(body.get("action") or "state")
        if action not in {"state", "new", "swap", "next", "retry", "hammer", "erase", "shuffle", "moves"}:
            return web.json_response({"ok": False, "error": "Unknown game action."}, status=400)
        lock = locks.setdefault(uid, asyncio.Lock())
        async with lock:
            if flags["nonce"]:
                try:
                    return await play_nonce(db, uid, body, action, profile)
                except (ValueError, TypeError, IndexError, json.JSONDecodeError) as exc:
                    return web.json_response({"ok": False, "error": str(exc)}, status=400)
                except Exception as exc:
                    print(f"Hex & Match save failed: {type(exc).__name__}: {exc}")
                    return web.json_response({"ok": False, "error": "The game could not save. Reload and try again."}, status=503)
            try:
                def load_board():
                    rows = db.table("arcade_game_state").select("state,version").eq("discord_id", uid).eq("game_id", game.GAME).execute().data or []
                    if not rows:
                        db.table("arcade_game_state").upsert({"discord_id": uid, "game_id": game.GAME, "state": game.create(secrets.randbits(32)), "version": 0}, on_conflict="discord_id,game_id", ignore_duplicates=True).execute()
                        rows = db.table("arcade_game_state").select("state,version").eq("discord_id", uid).eq("game_id", game.GAME).execute().data or []
                    return rows

                rows = await off(load_board)
                row = rows[0]
                old, version = row["state"], int(row["version"])
                action_id = str(body.get("action_id") or "")[:80]
                if action != "state":
                    if not action_id or not isinstance(body.get("version"), int):
                        raise ValueError("Refresh the board and try again.")
                    if old.get("last_action") == action_id:
                        points, weekly = await balances(uid, None, None)
                        return web.json_response({"ok": True, "state": game.public(old), "version": version, "frames": [], "points": points, "weekly_points": weekly, "duplicate": True})
                    if version != body["version"]:
                        return web.json_response({"ok": False, "error": "This board changed in another tab. Reloading it.", "state": game.public(old), "version": version}, status=409)
                payload = body.get("payload") if isinstance(body.get("payload"), dict) else {}
                state, frames, reward, played = game.act(old, action, payload)
                if action != "state":
                    state["last_action"] = action_id
                points = int(profile.get("points") or 0)
                weekly = int(profile.get("weekly_points") or 0)
                if state != old:
                    result = await off(lambda: db.rpc("commit_arcade_game", {"p_discord": uid, "p_game": game.GAME, "p_version": version, "p_state": state, "p_reward": reward}).execute().data)
                    if isinstance(result, list):
                        result = result[0]
                    version = int(result["version"])
                    points = int(result["points"])
                    weekly = int(result.get("weekly_points") or 0)
                return await finish(uid, state, played, points, weekly, version, frames, reward)
            except (ValueError, TypeError, IndexError) as exc:
                return web.json_response({"ok": False, "error": str(exc)}, status=400)
            except Exception as exc:
                if schema_missing(exc):
                    flags["nonce"] = True
                    print(f"Hex & Match table is not installed, using the existing session store: {exc}")
                    try:
                        return await play_nonce(db, uid, body, action, profile)
                    except (ValueError, TypeError, IndexError, json.JSONDecodeError) as inner:
                        return web.json_response({"ok": False, "error": str(inner)}, status=400)
                    except Exception as inner:
                        print(f"Hex & Match save failed: {type(inner).__name__}: {inner}")
                else:
                    print(f"Hex & Match save failed: {type(exc).__name__}: {exc}")
                return web.json_response({"ok": False, "error": "The game could not save. Reload and try again."}, status=503)

    app.router.add_post("/v1/games/hex-match", endpoint)
