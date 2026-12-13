"""One shared table per game. The bot is the only copy of the cards and the wheel."""

from __future__ import annotations

import secrets
import time
from typing import Any, Callable

from blackjack21 import Blackjack21
from holdem import Holdem

SETTLE: Callable[[str, int, str, str], int] | None = None
# REWARD(member) pays the fixed reward for a hand won at a droid table and returns what was paid
# (0 once the member has reached the daily limit for games).
REWARD: Callable[[str], int] | None = None
# CASINO(member, delta, reason, kind, settle) pays a Blackjack or Roulette bet or win inside the
# daily limit and returns what was actually paid; it raises to refuse a bet once the member is at
# the limit. settle=True books a loss that has already happened, which is never refused.
CASINO: Callable[..., int] | None = None
# BJ_REWARD(member) pays the fixed reward for a round won at a solo blackjack table (0 at the limit).
BJ_REWARD: Callable[[str], int] | None = None
# LIMIT_LEFT(member) is how many more points the member can gain from games today.
LIMIT_LEFT: Callable[[str], int] | None = None

BOT_NAMES = ["Volt", "Droid"]
BOT_SEATS = [1, 4, 2, 6, 0, 3, 5, 7]


def configure(settle: Callable[[str, int, str, str], int], reward: Callable[[str], int] | None = None,
              casino: Callable[..., int] | None = None, bj_reward: Callable[[str], int] | None = None,
              limit_left: Callable[[str], int] | None = None) -> None:
    global SETTLE, REWARD, CASINO, BJ_REWARD, LIMIT_LEFT
    SETTLE = settle
    if reward is not None:
        REWARD = reward
    CASINO = casino
    BJ_REWARD = bj_reward
    LIMIT_LEFT = limit_left


def _refusal(exc: Exception, fallback: str) -> str:
    """The member-facing reason a payment was refused (the daily limit says so itself)."""
    return str(exc) if getattr(exc, "public", False) else fallback


def _pay(pid: str, delta: int, reason: str, kind: str) -> int:
    """Moves points and returns what was actually moved (a win can be cut short by the daily limit)."""
    global _LEDGER_SEQ
    if not pid or pid.startswith("bot:") or delta == 0:
        return 0
    if CASINO is not None and (reason.startswith("Blackjack") or reason.startswith("Roulette")):
        # "Blackjack bet" is the loss of a whole visit, booked when the member leaves the table
        delta = CASINO(pid, delta, reason, kind, reason == "Blackjack bet")
        if delta == 0:
            return 0
    elif SETTLE is not None:
        SETTLE(pid, delta, reason, kind)
    _LEDGER_SEQ += 1
    LEDGER.append({"id": _LEDGER_SEQ, "pid": pid, "delta": delta, "reason": reason, "kind": kind})
    return delta


def _card() -> list[list[int]]:
    deck = [[r, s] for s in range(4) for r in range(1, 14)]
    for i in range(len(deck) - 1, 0, -1):
        j = secrets.randbelow(i + 1)
        deck[i], deck[j] = deck[j], deck[i]
    return deck


def _draw(deck: list[list[int]]) -> list[int]:
    if len(deck) < 15:
        deck.extend(_card())
    return deck.pop()


def _int(value: Any, fallback: int = 0) -> int:
    try:
        return int(value) if not isinstance(value, bool) else fallback
    except (TypeError, ValueError):
        return fallback


def _apply_face(table: Any, pid: str, body: dict[str, Any]) -> None:
    if "avatar" not in body and "country" not in body:
        return
    index = table.find(pid)
    if index < 0:
        return
    seat = table.seats[index]
    if isinstance(table, (Holdem, Blackjack21)):
        if seat and not seat.bot:
            avatar = str(body.get("avatar") or "").strip()
            seat.avatar = avatar if (avatar.startswith("https://") and len(avatar) <= 500 and " " not in avatar and '"' not in avatar) else ""
        return


EURO = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
YELLOW = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}


def _covers(spot: str, n: int) -> bool:
    if spot == f"n{n}":
        return True
    if spot in {"red", "yellow"}:
        return n in YELLOW
    if spot == "black":
        return n > 0 and n not in YELLOW
    if spot == "odd":
        return n > 0 and n % 2 == 1
    if spot == "even":
        return n > 0 and n % 2 == 0
    if spot == "low":
        return 1 <= n <= 18
    if spot == "high":
        return 19 <= n <= 36
    if spot == "d1":
        return 1 <= n <= 12
    if spot == "d2":
        return 13 <= n <= 24
    if spot == "d3":
        return 25 <= n <= 36
    if spot == "c1":
        return n > 0 and n % 3 == 1
    if spot == "c2":
        return n > 0 and n % 3 == 2
    if spot == "c3":
        return n > 0 and n % 3 == 0
    if spot == "ff":
        return 0 <= n <= 3
    if spot == "st-0-1":
        return n in {0, 1, 2}
    if spot == "st-0-2":
        return n in {0, 2, 3}
    if spot.startswith("sp-"):
        parts = spot.split("-")
        return len(parts) == 3 and n in {int(parts[1]), int(parts[2])}
    if spot.startswith("st-") and spot.count("-") == 1:
        a = int(spot.split("-")[1])
        return n in {a, a + 1, a + 2}
    if spot.startswith("cr-"):
        c = int(spot.split("-")[1])
        return n in {c, c + 1, c + 3, c + 4}
    if spot.startswith("sx-"):
        s = int(spot.split("-")[1])
        return s <= n <= s + 5
    return False


def _spots() -> frozenset[str]:
    spots = {f"n{n}" for n in range(37)}
    spots |= {"red", "yellow", "black", "odd", "even", "low", "high", "d1", "d2", "d3", "c1", "c2", "c3", "ff", "st-0-1", "st-0-2"}
    spots |= {"sp-0-1", "sp-0-2", "sp-0-3"}
    for n in range(1, 37):
        if n % 3 != 0:
            spots.add(f"sp-{n}-{n + 1}")
        if n <= 33:
            spots.add(f"sp-{n}-{n + 3}")
        if n % 3 != 0 and n <= 32:
            spots.add(f"cr-{n}")
    for n in range(1, 37, 3):
        spots.add(f"st-{n}")
        if n <= 31:
            spots.add(f"sx-{n}")
    return frozenset(spots)


SPOTS = _spots()


def _mult(spot: str) -> int:
    if spot.startswith("n"):
        return 36
    if spot.startswith("sp-"):
        return 18
    if spot.startswith("st-"):
        return 12
    if spot.startswith("cr-") or spot == "ff":
        return 9
    if spot.startswith("sx-"):
        return 6
    if spot in {"d1", "d2", "d3", "c1", "c2", "c3"}:
        return 3
    return 2


# The wheel takes one chip only: every bet is exactly 100 points, one chip on a spot, on as many
# spots as the member likes. Winnings go through the daily limit like every other casino table.
BET = 100
BET_SECONDS, SPIN_SECONDS, PAYOUT_SECONDS = 20, 10, 5


class Roulette:
    def __init__(self) -> None:
        self.players: dict[str, dict[str, Any]] = {}
        self.phase = "betting"
        self.deadline = time.time() + BET_SECONDS
        self.number = 0
        self.spin = 0
        self.history: list[int] = []
        self.note = "One wheel. Bets from every player land on the same spin."

    def player(self, pid: str, name: str) -> dict[str, Any]:
        row = self.players.get(pid)
        if not row:
            row = {"name": name[:24] or "Player", "chip": BET, "bets": {}, "seen": time.time()}
            self.players[pid] = row
        row["seen"] = time.time()
        row["name"] = name[:24] or row["name"]
        return row

    def place(self, pid: str, name: str, spot: str, amount: int, points: int) -> str | None:
        if self.phase != "betting":
            return "Betting is closed."
        if spot == "yellow":
            spot = "red"
        if amount != BET or spot not in SPOTS:
            return "Bad bet."
        if int((self.players.get(pid) or {}).get("bets", {}).get(spot, 0)) > 0:
            return "You already have a chip there."
        if points < amount:
            return "Not enough points."
        try:
            _pay(pid, -amount, "Roulette stake", "spend")
        except Exception as exc:
            return _refusal(exc, "Not enough points.")
        row = self.player(pid, name)
        row["bets"][spot] = amount
        row["chip"] = BET
        self.note = f"{row['name']} bet."
        return None

    def take(self, pid: str, name: str, spot: str) -> str | None:
        """Takes one chip back off the felt while betting is open."""
        if self.phase != "betting":
            return "Betting is closed."
        if spot == "yellow":
            spot = "red"
        row = self.player(pid, name)
        amount = int(row["bets"].pop(spot, 0) or 0)
        if amount:
            _pay(pid, amount, "Roulette stake", "refund")
        return None

    def clear(self, pid: str, name: str) -> str | None:
        if self.phase != "betting":
            return "Betting is closed."
        row = self.player(pid, name)
        total = sum(int(n) for n in row["bets"].values())
        row["bets"] = {}
        if total:
            _pay(pid, total, "Roulette stake", "refund")
        return None

    def repeat(self, pid: str, name: str) -> str | None:
        if self.phase != "betting":
            return "Betting is closed."
        row = self.player(pid, name)
        prev = [spot for spot in (row.get("last") or {}) if spot in SPOTS]
        if not prev:
            return "No previous bet."
        again = [spot for spot in prev if not row["bets"].get(spot)]
        if not again:
            return "Those chips are already down."
        try:
            _pay(pid, -BET * len(again), "Roulette stake", "spend")
        except Exception as exc:
            return _refusal(exc, "Not enough points.")
        for spot in again:
            row["bets"][spot] = BET
        return None

    def chip(self, pid: str, name: str, amount: int) -> None:
        self.player(pid, name)["chip"] = BET

    def _spin(self) -> None:
        self.number = EURO[secrets.randbelow(len(EURO))]
        self.spin += 1
        self.phase = "spinning"
        self.note = "No more bets."
        self.deadline = time.time() + SPIN_SECONDS

    def _pay(self) -> None:
        for pid, row in self.players.items():
            back = win = 0
            for spot, amount in row["bets"].items():
                if amount and spot in SPOTS and _covers(str(spot), self.number):
                    back += int(amount)
                    win += int(amount) * (_mult(str(spot)) - 1)
            staked = sum(int(amount) for amount in row["bets"].values())
            if staked:
                row["last"] = dict(row["bets"])
            row["bets"] = {}
            paid = 0
            if back:
                _pay(pid, back, "Roulette stake", "refund")
            if win:
                paid = _pay(pid, win, "Roulette win", "earn")
            # what this spin did for the member: shown at the table. "cut" is the part of a win the
            # daily limit did not pay.
            row["result"] = {"spin": self.spin, "number": self.number, "staked": staked, "back": back, "won": paid, "cut": max(0, win - paid)}
        self.history = [self.number, *self.history][:16]
        self.phase = "payout"
        self.note = f"{self.number}."
        self.deadline = time.time() + PAYOUT_SECONDS

    def away(self, pid: str) -> None:
        row = self.players.get(pid)
        if not row:
            return
        if self.phase == "betting":
            total = sum(int(n) for n in row.get("bets", {}).values())
            row["bets"] = {}
            if total:
                try:
                    _pay(pid, total, "Roulette leave", "refund")
                except Exception:
                    pass
            self.players.pop(pid, None)
            return
        row["leave"] = True

    def here(self, pid: str, name: str) -> None:
        row = self.players.get(pid)
        if not row:
            self.player(pid, name)
            return
        row["leave"] = False
        row["seen"] = time.time()

    def _drop_away(self) -> None:
        for pid, row in list(self.players.items()):
            if not row.get("leave"):
                continue
            total = sum(int(n) for n in row.get("bets", {}).values())
            if total and self.phase == "betting":
                row["bets"] = {}
                try:
                    _pay(pid, total, "Roulette leave", "refund")
                except Exception:
                    pass
            if not total or self.phase == "betting":
                self.players.pop(pid, None)

    def tick(self, now: float) -> None:
        for pid, row in list(self.players.items()):
            if row.get("leave"):
                continue
            if now - row["seen"] > 12:
                if self.phase == "betting":
                    self.away(pid)
                else:
                    row["leave"] = True
        if now < self.deadline:
            return
        if self.phase == "betting":
            if any(row["bets"] for row in self.players.values()):
                self._spin()
            else:
                self.deadline = time.time() + BET_SECONDS
        elif self.phase == "spinning":
            self._pay()
        else:
            self.phase = "betting"
            self._drop_away()
            self.deadline = time.time() + BET_SECONDS
            self.note = "Betting open."

    def view(self, pid: str, name: str) -> dict[str, Any]:
        you = self.players.get(pid)
        if you:
            you["seen"] = time.time()
        return {
            "ok": True,
            "phase": self.phase,
            "left": max(0, int(self.deadline - time.time())),
            "ms": max(0, int((self.deadline - time.time()) * 1000)),
            "of": {"betting": BET_SECONDS, "spinning": SPIN_SECONDS}.get(self.phase, PAYOUT_SECONDS) * 1000,
            "bet": BET,
            "result": dict(you["result"]) if you and you.get("result") else None,
            "number": self.number if self.phase != "betting" else None,
            "spin": self.spin,
            "history": self.history,
            "note": self.note,
            "bets": dict(you["bets"]) if you else {},
            "chip": BET,
            "players": [
                {
                    "name": row["name"],
                    "you": key == pid,
                    "total": sum(int(n) for n in row["bets"].values()),
                    "bets": {str(spot): int(amount) for spot, amount in row["bets"].items() if int(amount) > 0},
                }
                for key, row in self.players.items()
            ],
        }


LEDGER: list[dict[str, Any]] = []
_LEDGER_SEQ = 1
_REV = 0
_LAST_TICK = 0.0
# ----- poker -----
# Points tables are private: whoever opens one gets a code and shares it. A table lives while a
# member is seated. Droid tables are one per member and exist only while that member plays.
TABLES: dict[str, Holdem] = {}
DROID_TABLES: dict[str, Holdem] = {}
# When each member last left a droid table. Leaving and sitting straight back down would otherwise
# be a way to throw away bad cards and be dealt new ones every few seconds.
DROID_LEFT: dict[str, float] = {}
DROID_RESEAT_WAIT = 15.0
MAX_TABLES = 60
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"   # no 0/O or 1/I
CODE_LENGTH = 6


def Poker() -> Holdem:
    """A points table wired to the ledger."""
    return Holdem("points", pay=lambda pid, delta, reason, kind: _pay(pid, delta, reason, kind))


def _hand_reward(pid: str) -> int:
    global _LEDGER_SEQ
    paid = int(REWARD(pid) or 0) if REWARD is not None else 0
    if paid > 0:   # tell the member's page, so the points shown there go up at once
        _LEDGER_SEQ += 1
        LEDGER.append({"id": _LEDGER_SEQ, "pid": pid, "delta": paid, "reason": "Poker hand win", "kind": "earn"})
    return paid


def _droid_table() -> Holdem:
    return Holdem("droids", reward=_hand_reward)


def _seated_at(pid: str) -> Holdem | None:
    return next((t for t in TABLES.values() if t.find(pid) >= 0 or pid in t.queue), None)


def open_tables() -> list[dict[str, Any]]:
    """Tables a member can join, busiest first (droid tables are private and never listed)."""
    rows = [row for t in TABLES.values() if (row := t.listing())]
    return sorted(rows, key=lambda r: (-r["players"], r["code"]))[:30]


def _poker(pid: str, label: str, action: str, body: dict[str, Any]) -> dict[str, Any]:
    if action == "list":
        mine = _seated_at(pid)
        return {"ok": True, "tables": open_tables(), "seatedAt": mine.code if mine else ""}
    kind = str(body.get("table") or "")
    code = "".join(ch for ch in str(body.get("code") or "").upper() if ch in CODE_ALPHABET)[:CODE_LENGTH]
    note: str | None = None
    if kind == "droids":
        table = DROID_TABLES.get(pid)
        if action == "sit" and table is None:
            table = DROID_TABLES[pid] = _droid_table()
            table.sit(pid, label, 0)
            since = time.time() - DROID_LEFT.get(pid, 0.0)
            if since < DROID_RESEAT_WAIT:
                table.next_at = table.clock() + (DROID_RESEAT_WAIT - since)
        if table is None:
            return {"ok": True, "server": True, "mode": "droids", "closed": True, "seats": [None] * 8, "you": -1}
    else:
        table = _seated_at(pid) if action in {"open", "state"} and not code else TABLES.get(code)
        if action == "open":
            if table is None:
                if len(TABLES) >= MAX_TABLES:
                    return {"ok": False, "error": "Too many tables are open right now. Try again in a few minutes."}
                table = Poker() if body.get("mode") != "chips" else Holdem("chips", bots=body.get("bots") is True)
                table.host_name = label
                while not table.code or table.code in TABLES:
                    table.code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
                TABLES[table.code] = table
            action = "sit"
        if table is None:
            return {"ok": False, "server": True, "mode": "points", "closed": True, "error": "That table is closed. Check the code, or open a new table." if code else "", "seats": [None] * 8, "you": -1}
        if action == "sit" and (other := _seated_at(pid)) is not None and other is not table:
            return {"ok": False, "error": f"You are already seated at table {other.code}. Leave it first."}
    table.touch(pid)
    if action == "sit":
        note = table.sit(pid, label, _int(body.get("seat"), 0))
    elif action == "leave":
        note = table.leave(pid)
    elif action == "rebuy":
        note = table.rebuy(pid)
    elif action in {"fold", "check", "call"}:
        note = table.act(pid, action)
    elif action == "raise":
        note = table.act(pid, "raise", body.get("amount"))
    _apply_face(table, pid, body)
    view = table.view(pid)
    _sweep()
    if note:
        view["ok"] = False
        view["error"] = note
    return view


def _sweep() -> None:
    """Close tables nobody sits at any more."""
    for code in [c for c, t in TABLES.items() if not t.humans() and not t.queue]:
        del TABLES[code]
    for pid in [p for p, t in DROID_TABLES.items() if not t.humans()]:
        del DROID_TABLES[pid]
        DROID_LEFT[pid] = time.time()
    for code in [c for c, t in BJ_TABLES.items() if not t.humans() and not any(s and not s.bot for s in t.seats)]:
        del BJ_TABLES[code]
    for pid in [p for p, t in BJ_SOLO.items() if not t.humans()]:
        del BJ_SOLO[pid]
        BJ_LEFT[pid] = time.time()
    if len(BJ_LEFT) > 5000:
        cutoff = time.time() - DROID_RESEAT_WAIT
        for pid in [p for p, at in BJ_LEFT.items() if at < cutoff]:
            del BJ_LEFT[pid]
    if len(DROID_LEFT) > 5000:
        cutoff = time.time() - DROID_RESEAT_WAIT
        for pid in [p for p, at in DROID_LEFT.items() if at < cutoff]:
            del DROID_LEFT[pid]


# ----- blackjack -----
# The same three kinds of table as poker: points and chips tables are opened by a member, get a
# code and are listed; a solo table is one member against the dealer and pays a reward per round won.
BJ_TABLES: dict[str, Blackjack21] = {}
BJ_SOLO: dict[str, Blackjack21] = {}
BJ_LEFT: dict[str, float] = {}


def _bj_reward(pid: str) -> int:
    global _LEDGER_SEQ
    paid = int(BJ_REWARD(pid) or 0) if BJ_REWARD is not None else 0
    if paid > 0:
        _LEDGER_SEQ += 1
        LEDGER.append({"id": _LEDGER_SEQ, "pid": pid, "delta": paid, "reason": "Blackjack hand win", "kind": "earn"})
    return paid


def _limit_left(pid: str) -> int:
    return int(LIMIT_LEFT(pid)) if LIMIT_LEFT is not None else 1


def _bj_seated_at(pid: str) -> Blackjack21 | None:
    return next((t for t in BJ_TABLES.values() if t.find(pid) >= 0), None)


def open_bj_tables() -> list[dict[str, Any]]:
    rows = [row for t in BJ_TABLES.values() if (row := t.listing())]
    return sorted(rows, key=lambda r: (-r["players"], r["code"]))[:30]


def _blackjack(pid: str, label: str, action: str, body: dict[str, Any]) -> dict[str, Any]:
    if action == "list":
        mine = _bj_seated_at(pid)
        return {"ok": True, "tables": open_bj_tables(), "seatedAt": mine.code if mine else ""}
    kind = str(body.get("table") or "")
    code = "".join(ch for ch in str(body.get("code") or "").upper() if ch in CODE_ALPHABET)[:CODE_LENGTH]
    empty = {"server": True, "game": "blackjack", "closed": True, "seats": [None] * 5, "you": -1}
    if kind == "solo":
        table = BJ_SOLO.get(pid)
        if action == "sit" and table is None:
            table = BJ_SOLO[pid] = Blackjack21("solo", reward=_bj_reward)
            table.sit(pid, label, 2)
            since = time.time() - BJ_LEFT.get(pid, 0.0)
            if since < DROID_RESEAT_WAIT:   # leaving and sitting straight back down must not be a way to swap bad cards
                table.hold_until = table.clock() + (DROID_RESEAT_WAIT - since)
        if table is None:
            return {"ok": True, "mode": "solo", **empty}
    else:
        table = _bj_seated_at(pid) if action in {"open", "state"} and not code else BJ_TABLES.get(code)
        if action == "open":
            if table is None:
                if len(BJ_TABLES) >= MAX_TABLES:
                    return {"ok": False, "error": "Too many tables are open right now. Try again in a few minutes."}
                if body.get("mode") == "chips":
                    table = Blackjack21("chips", bots=body.get("bots") is True)
                else:
                    table = Blackjack21("points", pay=lambda p, delta, reason, k: _pay(p, delta, reason, k), limit=_limit_left)
                table.host_name = label
                while not table.code or table.code in BJ_TABLES or table.code in TABLES:
                    table.code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))
                BJ_TABLES[table.code] = table
            action = "sit"
        if table is None:
            return {"ok": False, "mode": "points", **empty, "error": "That table is closed. Check the code, or open a new table." if code else ""}
        if action == "sit" and (other := _bj_seated_at(pid)) is not None and other is not table:
            return {"ok": False, "error": f"You are already seated at table {other.code}. Leave it first."}
    table.touch(pid)
    note: str | None = None
    if action == "sit":
        note = table.sit(pid, label, _int(body.get("seat"), -1))
    elif action == "leave":
        note = table.leave(pid)
    elif action == "rebuy":
        note = table.rebuy(pid)
    elif action == "bet":
        note = table.bet(pid, body.get("amount"))
    elif action == "insure":
        note = table.insure(pid, body.get("yes"))
    elif action in {"hit", "stand", "double", "split", "surrender"}:
        note = table.act(pid, action)
    _apply_face(table, pid, body)
    view = table.view(pid)
    _sweep()
    if note:
        view["ok"] = False
        view["error"] = note
    return view


WHEEL = Roulette()


def held() -> dict[tuple[str, str], int]:
    """Points the tables hold for each member right now, which a restart would otherwise lose:
    chips at a poker or blackjack points table (plus the bets of a hand in play), and roulette
    chips on the current spin."""
    out: dict[tuple[str, str], int] = {}

    def add(pid: str, game: str, amount: int) -> None:
        if pid and not pid.startswith("bot:") and amount > 0:
            out[(pid, game)] = out.get((pid, game), 0) + int(amount)

    for table in TABLES.values():
        for pid, amount in table.held().items():
            add(pid, "Poker", amount)
    for bj in BJ_TABLES.values():
        for pid, amount in bj.held().items():
            add(pid, "Blackjack", amount)
    for pid, row in WHEEL.players.items():
        add(pid, "Roulette", sum(int(v or 0) for v in row.get("bets", {}).values()))
    return out


def tick(now: float | None = None) -> None:
    global _LAST_TICK
    moment = now if now is not None else time.time()
    dt = min(2.0, max(0.05, moment - _LAST_TICK)) if _LAST_TICK else 0.25
    _LAST_TICK = moment
    for table in list(TABLES.values()) + list(DROID_TABLES.values()) + list(BJ_TABLES.values()) + list(BJ_SOLO.values()):
        table.tick(moment)
    _sweep()
    WHEEL.tick(moment)


def _ack(pid: str, ids: Any) -> None:
    if not isinstance(ids, list):
        return
    keep = {int(n) for n in ids if str(n).isdigit() or isinstance(n, int)}
    LEDGER[:] = [row for row in LEDGER if not (row["pid"] == pid and row["id"] in keep)]


def _with_ledger(view: dict[str, Any], pid: str) -> dict[str, Any]:
    view["ledger"] = [row for row in LEDGER if row["pid"] == pid]
    return view


def _stamp(view: dict[str, Any]) -> dict[str, Any]:
    global _REV
    _REV += 1
    view["rev"] = _REV
    view["epoch"] = 1
    return view


def act(game: str, pid: str, name: str, action: str, body: dict[str, Any]) -> dict[str, Any]:
    label = " ".join(str(name or "Player").split())[:24] or "Player"
    _ack(pid, body.get("ack"))
    if game == "poker":
        return _stamp(_with_ledger(_poker(pid, label, action, body), pid))
    if game == "blackjack":
        return _stamp(_with_ledger(_blackjack(pid, label, action, body), pid))
    if game == "roulette":
        note = None
        if action == "bet":
            note = WHEEL.place(pid, label, str(body.get("spot") or ""), int(body.get("amount") or 0), int(body.get("points") or 0))
        elif action == "unbet":
            note = WHEEL.take(pid, label, str(body.get("spot") or ""))
        elif action == "clear":
            note = WHEEL.clear(pid, label)
        elif action == "repeat":
            note = WHEEL.repeat(pid, label)
        elif action == "chip":
            WHEEL.chip(pid, label, int(body.get("amount") or 0))
        elif action == "away":
            WHEEL.away(pid)
        elif action == "here":
            WHEEL.here(pid, label)
        else:
            WHEEL.player(pid, label)
        view = _with_ledger(WHEEL.view(pid, label), pid)
        if note:
            view["ok"] = False
            view["error"] = note
        return _stamp(view)
    return _stamp({"ok": False, "error": "Unknown table."})
