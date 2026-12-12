"""Per-game leaderboards: each member's best final score, or for Dump Guys their number of wins.

A score is sent once, when a game ends (the player dies or finishes). These games run in the
player's browser, so a score cannot be proven. What the bot can do is refuse the impossible:

  * the member must have that game open (a run started on the bot, see start_run),
  * a game must have lasted at least MIN_RUN seconds,
  * a score can be at most PER_SEC per second of play, and never above MAX,
  * one score every GAP seconds per game, and a Dump Guys win at most every WIN_GAP seconds
    (a show takes several rounds).

Paused (banned) members are left off the boards, and staff can wipe a member's records.
"""

from __future__ import annotations

import time
from typing import Any, Callable

from aiohttp import web

# key: label shown on the site, name of the run on the bot, and the score limits.
# PER_SEC and MAX are generous on purpose: they stop scores no one could reach, not strong play.
GAMES: dict[str, dict[str, Any]] = {
    "solvable": {"label": "Solvable", "run": "Solvable", "per_sec": 600, "max": 5_000_000},
    "dump-guys": {"label": "Dump Guys", "run": "Dump Guys", "wins": True},
    "rariman": {"label": "Rariman", "run": "Rariman", "per_sec": 500, "max": 2_000_000},
    "r-stack": {"label": "R-Stack", "run": "R-Stack", "per_sec": 1_500, "max": 20_000_000},
    "r-snakes": {"label": "R-Snakes", "run": "R-Snakes", "per_sec": 300, "max": 2_000_000},
    "pinball": {"label": "Pinball", "run": "Pinball", "per_sec": 2_000_000, "max": 10_000_000_000},
    "bust-a-bot": {"label": "Bust-A-Bot", "run": "Bust-A-Bot", "per_sec": 3_000, "max": 50_000_000},
}
MIN_RUN = 10          # seconds a game must have been open before a score counts
GAP = 10              # seconds between two scores for the same game
WIN_GAP = 120         # seconds between two Dump Guys wins
RUN_GRACE = 90        # a score may still arrive this long after switching to another game
LONGEST = 4 * 3600    # play time counted for the score limit at most
BOARD_SIZE = 25

_last: dict[str, float] = {}   # "<member>|<game>" -> when the last score was accepted


def check(discord_id: str, game: str, score: Any, win: Any, runs: dict[str, Any], now: float) -> str | None:
    """Why this score is refused, or None when it may be recorded."""
    spec = GAMES.get(game)
    if not spec:
        return "Unknown game."
    slot = runs.get(discord_id) or {}
    run = None
    for key in ("current", "previous"):
        found = slot.get(key)
        if found and found.get("game") == spec["run"]:
            if key == "previous" and now - found.get("ended", now) > RUN_GRACE:
                continue
            run = found
            break
    if run is None:
        return "Open the game on Rarible Droid to post a score."
    played = min(LONGEST, (run.get("ended") or now) - run["started"])
    if played < MIN_RUN:
        return "That game was too short to count."
    last = _last.get(f"{discord_id}|{game}", 0.0)
    if spec.get("wins"):
        if win is not True:
            return "Only wins count on this board."
        if now - last < WIN_GAP:
            return "That win was already counted."
        return None
    if isinstance(score, bool) or not isinstance(score, int) or score <= 0:
        return "That score was not understood."
    if score > spec["max"] or score > spec["per_sec"] * played:
        return "That score is not possible for the time played."
    if now - last < GAP:
        return "Scores are saved once a game ends."
    return None


def accepted(discord_id: str, game: str, now: float) -> None:
    _last[f"{discord_id}|{game}"] = now
    if len(_last) > 50_000:
        for key in [k for k, at in _last.items() if now - at > WIN_GAP]:
            del _last[key]


def _mem_record(mem: dict[str, Any], discord_id: str, game: str, score: int, win: bool) -> dict[str, Any]:
    rows = mem.setdefault("game_records", {})
    row = rows.setdefault(f"{discord_id}|{game}", {"discord_id": discord_id, "game": game, "best": 0, "best_at": None, "plays": 0, "wins": 0})
    new_best = score > row["best"]
    if new_best:
        row["best"], row["best_at"] = score, time.time()
    row["plays"] += 1
    row["wins"] += 1 if win else 0
    return {"best": row["best"], "plays": row["plays"], "wins": row["wins"], "new_best": new_best}


def record(db: Any, mem: dict[str, Any], discord_id: str, game: str, score: int, win: bool) -> dict[str, Any]:
    if db is None:
        return _mem_record(mem, discord_id, game, score, win)
    data = db.rpc("record_game_score", {"p_discord": discord_id, "p_game": game, "p_score": score, "p_win": win}).execute().data
    return data if isinstance(data, dict) else (data[0] if isinstance(data, list) and data else {})


def board(db: Any, mem: dict[str, Any], game: str) -> list[dict[str, Any]]:
    """The top members for one game, best first. Paused members are left off."""
    wins = bool(GAMES[game].get("wins"))
    if db is None:
        now = time.time()
        profiles = mem.get("profiles", {})
        rows = []
        for row in mem.get("game_records", {}).values():
            if row["game"] != game or (row["wins"] if wins else row["best"]) <= 0:
                continue
            prof = profiles.get(row["discord_id"], {})
            banned = prof.get("banned_until")
            if isinstance(banned, (int, float)) and banned > now:
                continue
            rows.append({**row, "username": prof.get("username") or "collector", "avatar_url": prof.get("avatar_url") or "", "country": prof.get("country")})
        rows.sort(key=lambda r: (-(r["wins"] if wins else r["best"]), r["plays"] if wins else (r["best_at"] or 0)))
        rows = rows[:BOARD_SIZE]
    else:
        rows = db.rpc("game_board", {"p_game": game, "p_limit": BOARD_SIZE}).execute().data or []
    out = []
    for row in rows:
        picture = str(row.get("avatar_url") or "")
        out.append({
            "discord_id": str(row.get("discord_id") or ""),
            "username": str(row.get("username") or "").strip() or "collector",
            "avatar_url": picture if picture.startswith("https://") else "",
            "country": row.get("country"),
            "best": int(row.get("best") or 0),
            "wins": int(row.get("wins") or 0),
            "plays": int(row.get("plays") or 0),
        })
    return out


def reset(db: Any, mem: dict[str, Any], target: str, game: str) -> None:
    """Staff: remove a member's records for one game, or for every game with game == "all"."""
    if db is None:
        rows = mem.get("game_records", {})
        for key in [k for k, r in rows.items() if r["discord_id"] == target and (game == "all" or r["game"] == game)]:
            del rows[key]
        return
    query = db.table("game_records").delete().eq("discord_id", target)
    if game != "all":
        query = query.eq("game", game)
    query.execute()


def register(app: web.Application, *, signature_ok: Callable, staff_request: Callable, supabase: Callable, runs: dict[str, Any],
             shared_read: Callable, forget: Callable[[str], None], mem: Callable[[], dict[str, Any]]) -> None:
    import asyncio

    async def read(request: web.Request) -> dict[str, Any] | None:
        try:
            body = await request.json()
        except Exception:
            return None
        return body if isinstance(body, dict) else None

    async def http_score(request: web.Request) -> web.Response:
        body = await read(request)
        if body is None:
            return web.json_response({"ok": False, "error": "Bad request."}, status=400)
        discord_id = str(body.get("discord_id") or "")
        if not signature_ok(discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
            return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
        game = str(body.get("game") or "")
        now = time.time()
        problem = check(discord_id, game, body.get("score"), body.get("win"), runs, now)
        if problem:
            return web.json_response({"ok": False, "error": problem}, status=400)
        accepted(discord_id, game, now)
        win = bool(GAMES[game].get("wins"))
        score = 0 if win else int(body["score"])
        try:
            result = await asyncio.to_thread(record, supabase(), mem(), discord_id, game, score, win)
        except Exception as exc:
            _last.pop(f"{discord_id}|{game}", None)
            print(f"game score: {exc}")
            return web.json_response({"ok": False, "error": "The score could not be saved."}, status=500)
        if result.get("new_best") or win:
            forget(f"game-board:{game}")
        return web.json_response({"ok": True, "best": int(result.get("best") or 0), "wins": int(result.get("wins") or 0), "newBest": bool(result.get("new_best"))})

    async def http_board(request: web.Request) -> web.Response:
        body = await read(request) or {}
        game = str(body.get("game") or "")
        if game not in GAMES:
            return web.json_response({"ok": False, "error": "Unknown game.", "rows": []}, status=400)
        try:
            rows = await shared_read(f"game-board:{game}", 15, lambda: board(supabase(), mem(), game))
        except Exception as exc:
            print(f"game board: {exc}")
            return web.json_response({"ok": False, "error": "The board could not be read.", "rows": []}, status=500)
        return web.json_response({"ok": True, "game": game, "label": GAMES[game]["label"], "wins": bool(GAMES[game].get("wins")), "rows": rows})

    async def http_reset(request: web.Request) -> web.Response:
        body = await read(request)
        if body is None:
            return web.json_response({"ok": False, "error": "Bad request."}, status=400)
        discord_id = str(body.get("discord_id") or "")
        if not signature_ok(discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
            return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
        if not await staff_request(discord_id, body):
            return web.json_response({"ok": False, "error": "Only staff can remove scores."}, status=403)
        target, game = str(body.get("target") or ""), str(body.get("game") or "")
        if not target.isdigit() or (game != "all" and game not in GAMES):
            return web.json_response({"ok": False, "error": "Pick a member and a game."}, status=400)
        try:
            await asyncio.to_thread(reset, supabase(), mem(), target, game)
        except Exception as exc:
            print(f"game score reset: {exc}")
            return web.json_response({"ok": False, "error": "The scores could not be removed."}, status=500)
        for key in GAMES if game == "all" else [game]:
            forget(f"game-board:{key}")
        return web.json_response({"ok": True})

    app.router.add_post("/v1/scores", http_score)
    app.router.add_post("/v1/game-board", http_board)
    app.router.add_post("/v1/scores/reset", http_reset)
