"""Rarible Slots and the Tic Tac Toe card table, decided by the bot.

The browser used to roll the reels and deal the cards itself, so a player could
claim any win. Here the bot rolls, deals, charges, and pays. The rules and
paytables match src/lib/slots.ts and src/routes/play/tictactoe.tsx exactly.
"""

from __future__ import annotations

import asyncio
import secrets
from typing import Any, Callable

from aiohttp import web

from offload import off

# ---------------------------------------------------------------- slots

BASE_BET = 20
HOLD_FEE = 5
N = 21
STRIPS = [
    [7, 3, 19, 1, 14, 6, 11, 0, 16, 8, 20, 4, 12, 5, 17, 9, 2, 15, 10, 18, 13],
    [2, 15, 8, 20, 5, 11, 18, 1, 13, 6, 0, 16, 9, 19, 4, 12, 7, 17, 3, 10, 14],
    [16, 4, 12, 9, 0, 18, 7, 14, 3, 20, 10, 1, 6, 15, 11, 8, 19, 5, 13, 2, 17],
]
THREE = [9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 16, 17, 18, 19, 20, 25, 35, 80]
PAIR = [2, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8, 9, 10, 12]
EDGE3 = [1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 5, 7, 16]
EDGE2 = [1] * 21


def fresh_slots() -> dict[str, Any]:
    return {"stops": [0, 4, 8], "holdsAllowed": False, "holdLock": False}


def window_of(reel: int, stop: int) -> list[int]:
    strip = STRIPS[reel]
    return [strip[(stop - 1) % N], strip[stop % N], strip[(stop + 1) % N]]


def eval_line(a: int, b: int, c: int, three: list[int], pair: list[int]) -> dict[str, Any]:
    if a == b == c:
        return {"kind": "three", "symbol": a, "mult": three[a]}
    if a == b:
        return {"kind": "pair", "symbol": a, "mult": pair[a]}
    if b == c:
        return {"kind": "pair", "symbol": b, "mult": pair[b]}
    if a == c:
        return {"kind": "split", "symbol": a, "mult": 0}
    return {"kind": "miss", "symbol": -1, "mult": 0}


def sanitize_hold(mask: int) -> int:
    out = 0
    held = 0
    for i in range(3):
        if mask & (1 << i):
            if held >= 2:
                break
            out |= 1 << i
            held += 1
    return out


def quote_spin(state: dict[str, Any], hold_mask: int) -> dict[str, Any]:
    ask = sanitize_hold(hold_mask)
    used = ask if state["holdsAllowed"] and not state["holdLock"] else 0
    return {"cost": BASE_BET + HOLD_FEE * bin(used).count("1"), "used": used, "ignored": ask != 0 and used == 0}


def pull(state: dict[str, Any], hold_mask: int, roll: Callable[[int], int] = secrets.randbelow) -> dict[str, Any]:
    quote = quote_spin(state, hold_mask)
    stops = [state["stops"][i] if quote["used"] & (1 << i) else roll(N) for i in range(3)]
    grid = [window_of(reel, stop) for reel, stop in enumerate(stops)]
    rows = [[grid[col][row] for col in range(3)] for row in range(3)]
    found = {
        "top": eval_line(*rows[0], EDGE3, EDGE2),
        "mid": eval_line(*rows[1], THREE, PAIR),
        "bot": eval_line(*rows[2], EDGE3, EDGE2),
    }
    lines = {name: {**hit, "row": name, "pay": hit["mult"] * BASE_BET} for name, hit in found.items()}
    payout = sum(line["pay"] for line in lines.values())
    kind = "edge" if found["mid"]["kind"] == "miss" and payout > 0 else found["mid"]["kind"]
    return {
        "state": {"stops": stops, "holdLock": quote["used"] > 0, "holdsAllowed": payout <= 0},
        "stops": stops,
        "grid": grid,
        "lines": lines,
        "cost": quote["cost"],
        "payout": payout,
        "kind": kind,
        "mult": found["mid"]["mult"],
        "usedMask": quote["used"],
        "holdIgnored": quote["ignored"],
    }


# ---------------------------------------------------------- card table

STAKES = {10, 25, 50, 100}
REVEAL = [1, 5, 7, 3, 2, 8, 6, 0, 4]
TABLE_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]
LINE_NAME = ["top row", "middle row", "bottom row", "left column", "center column", "right column", "diagonal", "diagonal"]


def _ace_high(r: int) -> int:
    return 14 if r == 1 else r


def _pack(cat: int, ks: list[int]) -> int:
    score = cat
    for i in range(5):
        score = score * 15 + (ks[i] if i < len(ks) else 0)
    return score


def score5(cards: list[dict[str, int]]) -> dict[str, Any]:
    ranks = sorted((_ace_high(c["r"]) for c in cards), reverse=True)
    flush = all(c["s"] == cards[0]["s"] for c in cards)
    uniq = list(dict.fromkeys(ranks))
    straight_high = 0
    if len(uniq) == 5:
        if uniq[0] - uniq[4] == 4:
            straight_high = uniq[0]
        if uniq == [14, 5, 4, 3, 2]:
            straight_high = 5
    counts: dict[int, int] = {}
    for r in ranks:
        counts[r] = counts.get(r, 0) + 1
    groups = sorted(counts.items(), key=lambda g: (-g[1], -g[0]))
    g0 = groups[0]
    g1 = groups[1] if len(groups) > 1 else None
    if flush and straight_high:
        return {"score": _pack(8, [straight_high]), "name": "Royal flush" if straight_high == 14 else "Straight flush"}
    if g0[1] == 4:
        return {"score": _pack(7, [g0[0], g1[0] if g1 else 0]), "name": "Four of a kind"}
    if g0[1] == 3 and g1 and g1[1] == 2:
        return {"score": _pack(6, [g0[0], g1[0]]), "name": "Full house"}
    if flush:
        return {"score": _pack(5, ranks), "name": "Flush"}
    if straight_high:
        return {"score": _pack(4, [straight_high]), "name": "Straight"}
    if g0[1] == 3:
        kick = [g[0] for g in groups if g[1] == 1]
        return {"score": _pack(3, [g0[0], *kick]), "name": "Three of a kind"}
    if g0[1] == 2 and g1 and g1[1] == 2:
        kick = next((g[0] for g in groups if g[1] == 1), 0)
        return {"score": _pack(2, [max(g0[0], g1[0]), min(g0[0], g1[0]), kick]), "name": "Two pair"}
    if g0[1] == 2:
        kick = [g[0] for g in groups if g[1] == 1]
        return {"score": _pack(1, [g0[0], *kick]), "name": "Pair"}
    return {"score": _pack(0, ranks), "name": "High card"}


def _up(open_count: int, cell: int) -> bool:
    return REVEAL.index(cell) < open_count


def best_line(hole: list[dict[str, int]], cells: list[dict[str, int]], open_count: int) -> dict[str, Any] | None:
    best = None
    for i, line in enumerate(TABLE_LINES):
        if any(not _up(open_count, cell) for cell in line):
            continue
        scored = score5([hole[0], hole[1], cells[line[0]], cells[line[1]], cells[line[2]]])
        if best is None or scored["score"] > best["score"]:
            best = {**scored, "line": i}
    return best


def _hole_strength(hole: list[dict[str, int]]) -> float:
    a, b = _ace_high(hole[0]["r"]), _ace_high(hole[1]["r"])
    if a == b:
        return 200 + a
    hi, lo = max(a, b), min(a, b)
    return hi * 2 + lo / 10 + (18 if hole[0]["s"] == hole[1]["s"] else 0) + (8 if hi - lo <= 2 else 0)


def bot_choice(hole: list[dict[str, int]], cells: list[dict[str, int]], open_count: int, facing: bool) -> str:
    # Tuned by simulation (test_house_edge.py): bots that fold too easily let "always bet" win.
    made = best_line(hole, cells, open_count)
    strength = _hole_strength(hole)
    if made:
        weak = made["name"] == "High card"
        if facing:
            return "call" if not weak or strength >= 14 else "fold"
        return "check" if weak else "bet"
    if facing:
        return "call" if strength >= 18 else "fold"
    return "bet" if strength >= 36 else "check"


def _live(seats: list[dict[str, Any]]) -> int:
    return sum(1 for seat in seats if not seat["folded"])


def _show_hands(table: dict[str, Any]) -> list[dict[str, Any] | None]:
    return [None if seat["folded"] else best_line(seat["hole"], table["cells"], 9) for seat in table["seats"]]


def _finish_folded(table: dict[str, Any]) -> dict[str, Any]:
    hands = _show_hands(table)
    yours = hands[0]
    return {**table, "open": 9, "phase": "done", "hands": hands, "winLine": yours["line"] if yours else None,
            "note": "The table folded. The pot is yours.", "payout": table["pot"]}


def _showdown(table: dict[str, Any]) -> dict[str, Any]:
    hands = _show_hands(table)
    best = max((hand["score"] for hand in hands if hand), default=-1)
    winners = [i for i, hand in enumerate(hands) if hand and hand["score"] == best]
    you_win = 0 in winners
    share = table["pot"] // len(winners) + table["pot"] % len(winners) if you_win else 0
    lead = hands[0 if you_win else winners[0]]
    who = " and ".join(table["seats"][i]["name"] for i in winners)
    where = f"{lead['name']} on the {LINE_NAME[lead['line']]}"
    if you_win:
        note = f"You win with {where}." if len(winners) == 1 else f"Split. {where}."
    else:
        note = f"{who} wins with {where}."
    return {**table, "open": 9, "phase": "done", "hands": hands, "winLine": lead["line"], "note": note, "payout": share}


def _after_street(table: dict[str, Any]) -> dict[str, Any]:
    if table["seats"][0]["folded"]:
        return {**table, "phase": "done", "note": "You folded.", "payout": 0}
    if _live(table["seats"]) == 1:
        return _finish_folded(table)
    if table["street"] >= 3:
        return _showdown(table)
    street = table["street"] + 1
    note = {1: "Three cards up. Check or bet.", 2: "Six cards. The right column is live."}.get(street, "Center card is up. Last action.")
    return {**table, "street": street, "open": table["open"] + 3, "phase": "you", "note": note, "payout": 0}


def _copy_seats(table: dict[str, Any]) -> list[dict[str, Any]]:
    return [{**seat} for seat in table["seats"]]


def apply_bet(table: dict[str, Any]) -> dict[str, Any]:
    seats = _copy_seats(table)
    seats[0]["put"] += table["stake"]
    pot = table["pot"] + table["stake"]
    for seat in seats[1:]:
        if seat["folded"]:
            continue
        if bot_choice(seat["hole"], table["cells"], table["open"], True) == "fold":
            seat["folded"] = True
        else:
            seat["put"] += table["stake"]
            pot += table["stake"]
    return _after_street({**table, "seats": seats, "pot": pot})


def apply_check(table: dict[str, Any]) -> dict[str, Any]:
    seats = _copy_seats(table)
    pot = table["pot"]
    bettor = -1
    for i in (1, 2):
        seat = seats[i]
        if seat["folded"]:
            continue
        facing = bettor >= 0
        choice = bot_choice(seat["hole"], table["cells"], table["open"], facing)
        if choice == "fold":
            seat["folded"] = True
        elif choice == "bet":
            bettor = i
            seat["put"] += table["stake"]
            pot += table["stake"]
        elif facing and choice == "call":
            seat["put"] += table["stake"]
            pot += table["stake"]
    if bettor == 2 and not seats[1]["folded"]:
        if bot_choice(seats[1]["hole"], table["cells"], table["open"], True) == "fold":
            seats[1]["folded"] = True
        else:
            seats[1]["put"] += table["stake"]
            pot += table["stake"]
    if bettor >= 0:
        return {**table, "seats": seats, "pot": pot, "phase": "reply",
                "note": f"{seats[bettor]['name']} bets {table['stake']:,}. Call or fold."}
    return _after_street({**table, "seats": seats, "pot": pot})


def apply_call(table: dict[str, Any]) -> dict[str, Any]:
    seats = _copy_seats(table)
    seats[0]["put"] += table["stake"]
    return _after_street({**table, "seats": seats, "pot": table["pot"] + table["stake"]})


def apply_fold(table: dict[str, Any]) -> dict[str, Any]:
    seats = _copy_seats(table)
    seats[0]["folded"] = True
    return {**table, "seats": seats, "phase": "done", "note": "You folded.", "payout": 0}


def deal(stake: int, roll: Callable[[int], int] = secrets.randbelow) -> dict[str, Any]:
    deck = [{"r": r, "s": s} for s in range(4) for r in range(1, 14)]
    for i in range(len(deck) - 1, 0, -1):
        j = roll(i + 1)
        deck[i], deck[j] = deck[j], deck[i]
    return {
        "cells": deck[6:15],
        "open": 0,
        "seats": [
            {"name": "You", "hole": [deck[0], deck[1]], "folded": False, "put": stake},
            {"name": "Rook", "hole": [deck[2], deck[3]], "folded": False, "put": stake},
            {"name": "Vale", "hole": [deck[4], deck[5]], "folded": False, "put": stake},
        ],
        "pot": stake * 3,
        "street": 0,
        "phase": "you",
        "stake": stake,
        "note": "Two hole cards. Check, or bet the ante.",
        "winLine": None,
        "hands": [None, None, None],
        "payout": 0,
    }


def table_view(table: dict[str, Any] | None) -> dict[str, Any] | None:
    """What the player may see: face-down cards and the bots' hands stay hidden."""
    if table is None:
        return None
    done = table["phase"] == "done"
    cells = [card if _up(table["open"], i) else None for i, card in enumerate(table["cells"])]
    seats = []
    for i, seat in enumerate(table["seats"]):
        show = i == 0 or done
        seats.append({**seat, "hole": seat["hole"] if show else [None, None]})
    return {**table, "cells": cells, "seats": seats}


# ------------------------------------------------------------- endpoints

OPEN_TABLES: dict[str, dict[str, Any]] = {}


def held() -> dict[tuple[str, str], int]:
    """Points sitting in unfinished card-table hands."""
    out: dict[tuple[str, str], int] = {}
    for uid, table in OPEN_TABLES.items():
        if table and table.get("phase") != "done":
            put = int((table.get("seats") or [{}])[0].get("put") or 0)
            if put > 0:
                out[(uid, "Tic Tac Toe")] = put
    return out


def register(app: web.Application, signature_ok, award, profile_row, record_roles, closed: Callable[[], str] = lambda: "") -> None:
    slot_state: dict[str, dict[str, Any]] = {}
    tables: dict[str, dict[str, Any]] = OPEN_TABLES
    locks: dict[str, asyncio.Lock] = {}

    async def read(request: web.Request) -> tuple[dict[str, Any] | None, web.Response | None]:
        try:
            body = await request.json()
        except Exception:
            return None, web.json_response({"ok": False, "error": "Bad request."}, status=400)
        if not isinstance(body, dict):
            return None, web.json_response({"ok": False, "error": "Bad request."}, status=400)
        uid = str(body.get("discord_id") or "")
        if not await off(signature_ok, uid, str(body.get("t") or ""), str(body.get("s") or "")):
            return None, web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
        return body, None

    def read_balances(uid: str) -> dict[str, int]:
        row = profile_row(uid) or {}
        return {"points": int(row.get("points") or 0), "weekly_points": int(row.get("weekly_points") or 0)}

    async def balances(uid: str) -> dict[str, int]:
        return await off(read_balances, uid)

    async def reels(request: web.Request) -> web.Response:
        body, problem = await read(request)
        if problem:
            return problem
        uid = str(body["discord_id"])
        action = str(body.get("action") or "state")
        async with locks.setdefault(uid, asyncio.Lock()):
            state = slot_state.get(uid) or fresh_slots()
            if action == "state":
                return web.json_response({"ok": True, "state": state, **(await balances(uid))})
            if action != "spin":
                return web.json_response({"ok": False, "error": "Unknown action."}, status=400)
            try:
                hold = int(body.get("hold") or 0)
            except (TypeError, ValueError):
                hold = 0
            result = pull(state, hold & 7)
            try:
                await off(award, uid, -result["cost"], "Slots spin", "spend")
            except Exception as exc:
                return web.json_response({"ok": False, "error": str(exc) if getattr(exc, "public", False) else "Not enough points."}, status=400)
            slot_state[uid] = result["state"]
            if result["payout"] > 0:
                await off(award, uid, result["payout"], "Slots win", "earn")
            await record_roles(uid, "slots")
            return web.json_response({"ok": True, "pull": result, **(await balances(uid))})

    async def card_table(request: web.Request) -> web.Response:
        body, problem = await read(request)
        if problem:
            return problem
        uid = str(body["discord_id"])
        action = str(body.get("action") or "state")
        async with locks.setdefault(uid, asyncio.Lock()):
            table = tables.get(uid)
            if action == "state":
                return web.json_response({"ok": True, "table": table_view(table), **(await balances(uid))})
            if action == "deal":
                if table and table["phase"] != "done":
                    return web.json_response({"ok": False, "error": "Finish this hand first.", "table": table_view(table)}, status=400)
                try:
                    stake = int(body.get("stake") or 0)
                except (TypeError, ValueError):
                    stake = 0
                if closed():
                    return web.json_response({"ok": False, "error": closed(), "table": table_view(table)}, status=503)
                if stake not in STAKES:
                    return web.json_response({"ok": False, "error": "Pick 10, 25, 50, or 100."}, status=400)
                try:
                    await off(award, uid, -stake, "Tic Tac Toe", "spend")
                except Exception as exc:
                    return web.json_response({"ok": False, "error": str(exc) if getattr(exc, "public", False) else "Not enough points."}, status=400)
                tables[uid] = deal(stake)
                return web.json_response({"ok": True, "table": table_view(tables[uid]), **(await balances(uid))})
            if not table or table["phase"] == "done":
                return web.json_response({"ok": False, "error": "Deal a new hand.", "table": table_view(table)}, status=400)
            allowed = {"you": {"check", "bet", "fold"}, "reply": {"call", "fold"}}.get(table["phase"], set())
            if action not in allowed:
                return web.json_response({"ok": False, "error": "That move is not open now.", "table": table_view(table)}, status=400)
            if action in {"bet", "call"}:
                try:
                    await off(award, uid, -table["stake"], "Tic Tac Toe", "spend")
                except Exception as exc:
                    return web.json_response({"ok": False, "error": str(exc) if getattr(exc, "public", False) else "Not enough points.", "table": table_view(table)}, status=400)
            step = {"bet": apply_bet, "check": apply_check, "call": apply_call, "fold": apply_fold}[action]
            table = step(table)
            tables[uid] = table
            if table["phase"] == "done" and table["payout"] > 0:
                await off(award, uid, table["payout"], "Tic Tac Toe win", "earn")
            return web.json_response({"ok": True, "table": table_view(table), **(await balances(uid))})

    app.router.add_post("/v1/games/reels", reels)
    app.router.add_post("/v1/games/table", card_table)
