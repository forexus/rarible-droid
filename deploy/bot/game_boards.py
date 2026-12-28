"""Per-game leaderboards: each member's best final score, or for Dump Guys their number of wins.

A score is sent once, when a game ends (the player dies or finishes). These games run in the
player's browser, so a score cannot be proven. What the bot can do is refuse the impossible:

  * the member must have that game open (a run started on the bot, see start_run),
  * a game must have lasted at least MIN_RUN seconds,
  * a score can be at most PER_SEC per second of play, and never above MAX,
  * one score every GAP seconds per game, and a Dump Guys win at most every WIN_GAP seconds
    (a show takes several rounds).

Every game has two boards: all time, and today. A board day ends at 23:00 UTC. When the bot is
started with prizes on (register is given `award`), the three best of the day are then paid PRIZES
in Discord Points, per game, once (see settle; a game with "prizes": False is left out). Without it the boards are shown and nobody is paid.

Paused (banned) members are left off the boards, and staff can wipe a member's records.
"""

from __future__ import annotations

import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from aiohttp import web

from offload import off

# key: label shown on the site, name of the run on the bot, and the score limits.
# PER_SEC and MAX are generous on purpose: they stop scores no one could reach, not strong play.
GAMES: dict[str, dict[str, Any]] = {
    "solvable": {"label": "Solvable", "run": "Solvable", "per_sec": 600, "max": 5_000_000},
    "dump-guys": {"label": "Dump Guys", "run": "Dump Guys", "wins": True},
    "rariman": {"label": "Rariman", "run": "Rariman", "per_sec": 500, "max": 2_000_000},
    "r-stack": {"label": "R-Stack", "run": "R-Stack", "per_sec": 1_500, "max": 20_000_000},
    "r-snakes": {"label": "R-Snakes", "run": "R-Snakes", "per_sec": 300, "max": 2_000_000},
    "pinball": {"label": "Pinball", "run": "Pinball", "per_sec": 2_000_000, "max": 10_000_000_000},
    "bust-a-bot": {"label": "Bust-A-Bot", "run": "Bust-A-Bot", "per_sec": 600, "max": 3_000_000},
    "r-ari": {"label": "R-Ari", "run": "R-Ari", "per_sec": 2_500, "max": 6_000_000},
    "orbit-rush": {"label": "Orbit Rush", "run": "Orbit Rush", "per_sec": 3_000, "max": 5_000_000},
    # Golf: the lowest round wins, so the site sends 200 minus the strokes and shows it as strokes again.
    # 182 is nine holes in 18 strokes; 119 is every hole picked up at five over par (81 strokes).
    # A round takes minutes, and its daily board has no prizes.
    "rarible-golf": {"label": "Rarible Golf", "run": "Rarible Golf", "per_sec": 200, "min": 119, "max": 182, "min_run": 150, "gap": 150, "prizes": False},
    # Boxing: the score of an arcade run. One fight pays 16,000 at the very most and takes half a minute
    # at the least with everything round it; its daily board has no prizes.
    "rarible-boxing-stars": {"label": "Rarible Boxing Stars", "run": "Rarible Boxing Stars", "per_sec": 400, "max": 3_000_000, "min_run": 20, "gap": 20, "prizes": False},
    # Trickmaster: a run on the jet ski lasts two to three minutes. A player made of rules that never tires
    # reaches 8,000 points a second at its best; the limit is double that. Its daily board has no prizes.
    "trickmaster": {"label": "Trickmaster", "run": "Trickmaster", "per_sec": 16_000, "max": 4_000_000, "min_run": 100, "gap": 100, "prizes": False},
}
MIN_RUN = 10          # seconds a game must have been open before a score counts
GAP = 10              # seconds between two scores for the same game
WIN_GAP = 120         # seconds between two Dump Guys wins
RUN_GRACE = 90        # a score may still arrive this long after switching to another game
LONGEST = 4 * 3600    # play time counted for the score limit at most
BOARD_SIZE = 25
PRIZES = [5000, 2500, 1250]   # Discord Points for first, second and third place of a day, per game
RESET_HOUR = 23               # the board day ends at this hour, UTC
PRIZE_REASON = "Daily prize: "
KEEP_DAYS = 90                # how far back a day's board can be looked up
PAY_KEY = web.AppKey("pay_finished_game_days", object)   # app[PAY_KEY]() pays any finished day that is still unpaid


def board_day(now: float | None = None) -> str:
    """The board day a moment belongs to, as YYYY-MM-DD. 23:00 UTC already counts for the next date."""
    at = datetime.fromtimestamp(time.time() if now is None else now, timezone.utc)
    return (at + timedelta(hours=24 - RESET_HOUR)).date().isoformat()


def day_ends(day: str) -> str:
    """When a board day closes, as an ISO time."""
    d = date.fromisoformat(day)
    return datetime(d.year, d.month, d.day, RESET_HOUR, tzinfo=timezone.utc).isoformat()


def valid_day(raw: Any, now: float | None = None) -> str | None:
    """A day someone asked for, if it is a real date that is not in the future and not too old."""
    if not isinstance(raw, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
        return None
    try:
        asked, today = date.fromisoformat(raw), date.fromisoformat(board_day(now))
    except ValueError:
        return None
    return raw if timedelta(0) <= today - asked <= timedelta(days=KEEP_DAYS) else None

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
    if played < spec.get("min_run", MIN_RUN):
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
    if score > spec["max"] or score < spec.get("min", 1) or score > spec["per_sec"] * played:
        return "That score is not possible for the time played."
    if now - last < spec.get("gap", GAP):
        return "Scores are saved once a game ends."
    return None


def accepted(discord_id: str, game: str, now: float) -> None:
    _last[f"{discord_id}|{game}"] = now
    if len(_last) > 50_000:
        for key in [k for k, at in _last.items() if now - at > max(WIN_GAP, 150)]:
            del _last[key]


def _mem_record(mem: dict[str, Any], discord_id: str, game: str, score: int, win: bool, now: float | None = None) -> dict[str, Any]:
    at = time.time() if now is None else now
    rows = mem.setdefault("game_records", {})
    row = rows.setdefault(f"{discord_id}|{game}", {"discord_id": discord_id, "game": game, "best": 0, "best_at": None, "plays": 0, "wins": 0})
    new_best = score > row["best"]
    if new_best:
        row["best"], row["best_at"] = score, at
    row["plays"] += 1
    row["wins"] += 1 if win else 0
    day = board_day(at)
    today = mem.setdefault("game_daily", {}).setdefault(f"{day}|{discord_id}|{game}", {"day": day, "discord_id": discord_id, "game": game, "best": 0, "best_at": None, "plays": 0, "wins": 0, "updated_at": at})
    if score > today["best"]:
        today["best"], today["best_at"], today["updated_at"] = score, at, at
    today["plays"] += 1
    if win:
        today["wins"] += 1
        today["updated_at"] = at
    return {"best": row["best"], "plays": row["plays"], "wins": row["wins"], "new_best": new_best}


def record(db: Any, mem: dict[str, Any], discord_id: str, game: str, score: int, win: bool) -> dict[str, Any]:
    if db is None:
        return _mem_record(mem, discord_id, game, score, win)
    data = db.rpc("record_game_score", {"p_discord": discord_id, "p_game": game, "p_score": score, "p_win": win}).execute().data
    return data if isinstance(data, dict) else (data[0] if isinstance(data, list) and data else {})


def _mem_rows(mem: dict[str, Any], game: str, day: str | None) -> list[dict[str, Any]]:
    """One game's rows from memory, ranked: all time, or one day. Paused members are left off."""
    wins = bool(GAMES[game].get("wins"))
    now = time.time()
    profiles = mem.get("profiles", {})
    rows = []
    source = mem.get("game_records", {}) if day is None else mem.get("game_daily", {})
    for row in source.values():
        if row["game"] != game or (day is not None and row["day"] != day) or (row["wins"] if wins else row["best"]) <= 0:
            continue
        prof = profiles.get(row["discord_id"], {})
        banned = prof.get("banned_until")
        if isinstance(banned, (int, float)) and banned > now:
            continue
        rows.append({**row, "username": prof.get("username") or "collector", "avatar_url": prof.get("avatar_url") or "", "country": prof.get("country")})
    if day is None:
        rows.sort(key=lambda r: (-(r["wins"] if wins else r["best"]), r["plays"] if wins else (r["best_at"] or 0)))
    else:
        rows.sort(key=lambda r: (-(r["wins"] if wins else r["best"]), (r["updated_at"] if wins else r["best_at"]) or 0))
    return rows


def board(db: Any, mem: dict[str, Any], game: str, day: str | None = None) -> list[dict[str, Any]]:
    """The top members for one game, best first: all time, or for one board day. Paused members are left off."""
    if db is None:
        rows = _mem_rows(mem, game, day)[:BOARD_SIZE]
    elif day is None:
        rows = db.rpc("game_board", {"p_game": game, "p_limit": BOARD_SIZE}).execute().data or []
    else:
        rows = db.rpc("game_board_daily", {"p_game": game, "p_day": day, "p_limit": BOARD_SIZE}).execute().data or []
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


def settle(db: Any, mem: dict[str, Any], day: str, award: Callable[[str, int, str, str], Any]) -> list[dict[str, Any]]:
    """Pay the three best of a finished day, for every game. Safe to call again: a day is paid once.

    Returns the prizes paid by this call."""
    if day >= board_day():
        return []
    paid: list[dict[str, Any]] = []
    for game, spec in GAMES.items():
        if spec.get("prizes") is False:
            continue
        if db is not None:
            rows = db.rpc("pay_game_day", {"p_day": day, "p_game": game, "p_label": spec["label"], "p_prizes": PRIZES}).execute().data or []
            paid.extend({**row, "game": game, "day": day} for row in rows if isinstance(row, dict))
            continue
        done = mem.setdefault("game_daily_prizes", {})
        if any(key.startswith(f"{day}|{game}|") for key in done):
            continue
        wins = bool(spec.get("wins"))
        for place, row in enumerate(_mem_rows(mem, game, day)[: len(PRIZES)], start=1):
            prize = {"day": day, "game": game, "place": place, "discord_id": row["discord_id"], "score": row["wins"] if wins else row["best"], "points": PRIZES[place - 1], "paid_at": time.time()}
            done[f"{day}|{game}|{place}"] = prize
            award(row["discord_id"], PRIZES[place - 1], PRIZE_REASON + spec["label"], "earn")
            paid.append(prize)
    return paid


def prizes(db: Any, mem: dict[str, Any], game: str, day: str) -> list[dict[str, Any]]:
    """Who was paid for one day of one game, first place first, with their names."""
    if db is None:
        rows = sorted((r for r in mem.get("game_daily_prizes", {}).values() if r["day"] == day and r["game"] == game), key=lambda r: r["place"])
        names = {k: v.get("username") for k, v in mem.get("profiles", {}).items()}
    else:
        rows = db.table("game_daily_prizes").select("place,discord_id,score,points").eq("day", day).eq("game", game).order("place").execute().data or []
        ids = [str(r.get("discord_id")) for r in rows]
        found = db.table("profiles").select("discord_id,username").in_("discord_id", ids).execute().data or [] if ids else []
        names = {str(r.get("discord_id")): r.get("username") for r in found}
    return [{"place": int(r["place"]), "discord_id": str(r["discord_id"]), "username": str(names.get(str(r["discord_id"])) or "").strip() or "collector", "score": int(r["score"]), "points": int(r["points"])} for r in rows]


def reset(db: Any, mem: dict[str, Any], target: str, game: str) -> None:
    """Staff: remove a member's records for one game, or for every game with game == "all".

    Their scores on the daily boards go too, so a removed score cannot take a prize."""
    if db is None:
        for name in ("game_records", "game_daily"):
            rows = mem.get(name, {})
            for key in [k for k, r in rows.items() if r["discord_id"] == target and (game == "all" or r["game"] == game)]:
                del rows[key]
        return
    for table in ("game_records", "game_daily"):
        query = db.table(table).delete().eq("discord_id", target)
        if game != "all":
            query = query.eq("game", game)
        query.execute()


def register(app: web.Application, *, signature_ok: Callable, staff_request: Callable, supabase: Callable, runs: dict[str, Any],
             shared_read: Callable, forget: Callable[[str], None], mem: Callable[[], dict[str, Any]], award: Callable[[str, int, str, str], Any] | None = None) -> None:
    import asyncio

    settled: set[str] = set()
    paying = asyncio.Lock()

    async def pay_finished_days() -> list[dict[str, Any]]:
        """Pay yesterday's boards (and the day before, in case the bot was down at 23:00 UTC)."""
        if award is None:
            return []
        paid: list[dict[str, Any]] = []
        async with paying:
            today = date.fromisoformat(board_day())
            for back in (2, 1):
                day = (today - timedelta(days=back)).isoformat()
                if day in settled:
                    continue
                rows = await off(settle, supabase(), mem(), day, award)
                settled.add(day)
                paid.extend(rows)
        for row in paid:
            forget(f"game-board:{row['game']}:{row['day']}:paid")
            print(f"daily prize {row['day']} {row['game']} #{row['place']}: {row['points']} to {row['discord_id']}")
        return paid

    async def keep_daily_prizes() -> None:
        while True:
            try:
                await pay_finished_days()
            except Exception as exc:
                print(f"daily prizes (run deploy/supabase/game-daily.sql): {exc}")
            await asyncio.sleep(60)

    app[PAY_KEY] = pay_finished_days
    if award is not None:
        try:
            asyncio.get_running_loop().create_task(keep_daily_prizes())
        except RuntimeError:
            pass   # no loop yet (tests): the caller can await app[PAY_KEY]()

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
        if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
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
            result = await off(record, supabase(), mem(), discord_id, game, score, win)
        except Exception as exc:
            _last.pop(f"{discord_id}|{game}", None)
            print(f"game score: {exc}")
            return web.json_response({"ok": False, "error": "The score could not be saved."}, status=500)
        forget(f"game-board:{game}:{board_day(now)}")
        if result.get("new_best") or win:
            forget(f"game-board:{game}")
        return web.json_response({"ok": True, "best": int(result.get("best") or 0), "wins": int(result.get("wins") or 0), "newBest": bool(result.get("new_best"))})

    async def http_board(request: web.Request) -> web.Response:
        body = await read(request) or {}
        game = str(body.get("game") or "")
        if game not in GAMES:
            return web.json_response({"ok": False, "error": "Unknown game.", "rows": []}, status=400)
        base = {"ok": True, "game": game, "label": GAMES[game]["label"], "wins": bool(GAMES[game].get("wins"))}
        if str(body.get("period") or "all") != "daily":
            try:
                rows = await shared_read(f"game-board:{game}", 15, lambda: board(supabase(), mem(), game))
            except Exception as exc:
                print(f"game board: {exc}")
                return web.json_response({"ok": False, "error": "The board could not be read.", "rows": []}, status=500)
            return web.json_response({**base, "period": "all", "rows": rows})
        today = board_day()
        day = today if body.get("day") in (None, "") else valid_day(body.get("day"))
        if day is None:
            return web.json_response({"ok": False, "error": "That day is not kept.", "rows": []}, status=400)
        before = (date.fromisoformat(day) - timedelta(days=1)).isoformat()
        try:
            rows = await shared_read(f"game-board:{game}:{day}", 15, lambda: board(supabase(), mem(), game, day))
            # who was paid: for a finished day its own winners, for today the winners of the day before
            paid_day = day if day < today else before
            paid = await shared_read(f"game-board:{game}:{paid_day}:paid", 120, lambda: prizes(supabase(), mem(), game, paid_day))
        except Exception as exc:
            print(f"daily game board (run deploy/supabase/game-daily.sql): {exc}")
            return web.json_response({"ok": False, "error": "The daily board could not be read.", "rows": []}, status=500)
        return web.json_response({**base, "period": "daily", "day": day, "today": today, "open": day == today, "ends": day_ends(day),
                                  "prizes": PRIZES if award is not None and GAMES[game].get("prizes") is not False else [], "rows": rows, "paid_day": paid_day, "paid": paid})

    async def http_reset(request: web.Request) -> web.Response:
        body = await read(request)
        if body is None:
            return web.json_response({"ok": False, "error": "Bad request."}, status=400)
        discord_id = str(body.get("discord_id") or "")
        if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
            return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
        if not await staff_request(discord_id, body):
            return web.json_response({"ok": False, "error": "Only staff can remove scores."}, status=403)
        target, game = str(body.get("target") or ""), str(body.get("game") or "")
        if not target.isdigit() or (game != "all" and game not in GAMES):
            return web.json_response({"ok": False, "error": "Pick a member and a game."}, status=400)
        try:
            await off(reset, supabase(), mem(), target, game)
        except Exception as exc:
            print(f"game score reset: {exc}")
            return web.json_response({"ok": False, "error": "The scores could not be removed."}, status=500)
        for key in GAMES if game == "all" else [game]:
            forget(f"game-board:{key}")
            forget(f"game-board:{key}:{board_day()}")
        return web.json_response({"ok": True})

    app.router.add_post("/v1/scores", http_score)
    app.router.add_post("/v1/game-board", http_board)
    app.router.add_post("/v1/scores/reset", http_reset)
