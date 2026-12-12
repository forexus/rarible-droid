"""One shared table per game. The bot is the only copy of the cards and the wheel."""

from __future__ import annotations

import secrets
import time
from typing import Any, Callable

from holdem import Holdem

SETTLE: Callable[[str, int, str, str], int] | None = None
# REWARD(member) pays the fixed reward for a hand won at a droid table and returns what was paid
# (0 once the member has reached the daily limit for games).
REWARD: Callable[[str], int] | None = None
# CASINO(member, delta, reason, kind) pays a Blackjack or Roulette bet or win inside the daily limit
# and returns what was actually paid; it raises to refuse a bet once the member is at the limit.
CASINO: Callable[[str, int, str, str], int] | None = None

BOT_NAMES = ["Volt", "Droid"]
BOT_SEATS = [1, 4, 2, 6, 0, 3, 5, 7]


def configure(settle: Callable[[str, int, str, str], int], reward: Callable[[str], int] | None = None,
              casino: Callable[[str, int, str, str], int] | None = None) -> None:
    global SETTLE, REWARD, CASINO
    SETTLE = settle
    if reward is not None:
        REWARD = reward
    CASINO = casino


def _refusal(exc: Exception, fallback: str) -> str:
    """The member-facing reason a payment was refused (the daily limit says so itself)."""
    return str(exc) if getattr(exc, "public", False) else fallback


def _pay(pid: str, delta: int, reason: str, kind: str) -> None:
    global _LEDGER_SEQ
    if not pid or pid.startswith("bot:") or delta == 0:
        return
    if CASINO is not None and (reason.startswith("Blackjack") or reason.startswith("Roulette")):
        delta = CASINO(pid, delta, reason, kind)
        if delta == 0:
            return
    elif SETTLE is not None:
        SETTLE(pid, delta, reason, kind)
    _LEDGER_SEQ += 1
    LEDGER.append({"id": _LEDGER_SEQ, "pid": pid, "delta": delta, "reason": reason, "kind": kind})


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
    if isinstance(table, Holdem):
        if seat and not seat.bot:
            avatar = str(body.get("avatar") or "").strip()
            seat.avatar = avatar if (avatar.startswith("https://") and len(avatar) <= 500 and " " not in avatar and '"' not in avatar) else ""
        return
    if not seat or seat.get("bot"):
        return
    avatar = str(body.get("avatar") or "").strip()
    if not (avatar.startswith("https://") and len(avatar) <= 500 and " " not in avatar):
        avatar = ""
    country = str(body.get("country") or "").strip().upper()
    if len(country) != 2 or not country.isalpha():
        country = ""
    seat["avatar"] = avatar
    seat["country"] = country


def _face(seat: dict[str, Any]) -> dict[str, str]:
    if seat.get("bot"):
        return {"avatar": "", "country": ""}
    return {"avatar": str(seat.get("avatar") or ""), "country": str(seat.get("country") or "")}


def _bj_score(cards: list[list[int]]) -> int:
    total = 0
    aces = 0
    for card in cards:
        if card[0] == 1:
            aces += 1
            total += 11
        else:
            total += min(10, card[0])
    while total > 21 and aces:
        total -= 10
        aces -= 1
    return total


def _bj_natural(cards: list[list[int]]) -> bool:
    return len(cards) == 2 and _bj_score(cards) == 21


class Blackjack:
    def __init__(self) -> None:
        self.seats: list[dict[str, Any] | None] = [None] * 8
        self.dealer: list[list[int]] = []
        self.shoe = _card() * 4
        self.phase = "wait"
        self.turn = -1
        self.hide = True
        self.message = "Sit a seat. Everyone at this table sees the same hand."
        self.deadline = 0.0

    def find(self, pid: str) -> int:
        return next((i for i, s in enumerate(self.seats) if s and s["pid"] == pid), -1)

    def humans(self) -> list[dict[str, Any]]:
        return [s for s in self.seats if s and not s["bot"]]

    def bots(self) -> list[int]:
        return [i for i, s in enumerate(self.seats) if s and s["bot"]]

    def balance_bots(self) -> None:
        if self.phase == "play":
            return
        while len(self.bots()) > 2:
            self.seats[self.bots()[-1]] = None
        if all(self.seats) and self.bots():
            for i in self.bots():
                self.seats[i] = None
        if not self.humans():
            while len(self.bots()) < 2:
                seat = next((i for i in BOT_SEATS if not self.seats[i]), None)
                if seat is None:
                    break
                self.seats[seat] = {"pid": f"bot:{len(self.bots())}", "name": BOT_NAMES[len(self.bots()) % 2], "bot": True, "bet": 0, "cards": [], "done": False, "result": "", "chip": 10, "seen": time.time()}
        if not self.humans():
            self.phase = "wait"
            self.deadline = 0

    def sit(self, pid: str, name: str, index: int) -> str | None:
        if self.find(pid) >= 0:
            return None
        if index < 0 or index > 7 or self.seats[index]:
            return "That seat is taken."
        self.seats[index] = {
            "pid": pid,
            "name": name[:24] or "Player",
            "bot": False,
            "bet": 0,
            "cards": [],
            "done": False,
            "result": "",
            "chip": 10,
            "seen": time.time(),
        }
        if self.phase != "play":
            self.phase = "bet"
            self.message = "Pick a chip. The clock deals for the whole table."
            self.deadline = time.time() + 8
        self.balance_bots()
        return None

    def leave(self, pid: str) -> str | None:
        i = self.find(pid)
        if i < 0:
            return None
        seat = self.seats[i]
        # Leaving mid-hand forfeits the bet: a refund here would let a player keep only the wins.
        was = self.turn == i
        self.seats[i] = None
        if not self.humans():
            self._empty()
            return None
        if self.phase == "play" and was:
            self._advance()
        elif self.phase != "play":
            self.balance_bots()
        return None

    def _empty(self) -> None:
        self.seats = [None] * 8
        self.dealer = []
        self.hide = True
        self.phase = "wait"
        self.turn = -1
        self.deadline = 0
        self.message = "Seat open."
        self.balance_bots()

    def chip(self, pid: str, amount: int) -> str | None:
        i = self.find(pid)
        if i < 0 or amount not in {10, 25, 50, 100}:
            return "Sit down first."
        if self.phase == "play":
            return None
        self.seats[i]["chip"] = amount
        self.seats[i]["seen"] = time.time()
        return None

    def _draw(self) -> list[int]:
        if len(self.shoe) < 20:
            self.shoe.extend(_card() * 4)
        return self.shoe.pop()

    def deal(self) -> None:
        for seat in list(self.seats):
            if seat and not seat["bot"] and (seat.get("leave") or seat.get("gone")):
                self.leave(seat["pid"])
        if not self.humans():
            return
        self.dealer = []
        for seat in self.seats:
            if not seat:
                continue
            seat["cards"] = []
            seat["done"] = False
            seat["result"] = ""
            seat["bet"] = 0
            if seat["bot"]:
                seat["bet"] = 10
                continue
            amount = int(seat["chip"])
            if int(seat.get("points") or 0) < amount:
                seat["bet"] = 0
                continue
            try:
                _pay(seat["pid"], -amount, "Blackjack bet", "spend")
                seat["bet"] = amount
            except Exception as exc:
                seat["bet"] = 0
                if getattr(exc, "public", False):
                    self.message = str(exc)
        if not any(s and not s["bot"] and s["bet"] > 0 for s in self.seats):
            self.message = "Nobody had the points for that chip."
            self.deadline = time.time() + 8
            return
        for _ in range(2):
            for seat in self.seats:
                if seat and seat["bet"] > 0:
                    seat["cards"].append(self._draw())
            self.dealer.append(self._draw())
        self.hide = True
        self.phase = "play"
        for seat in self.seats:
            if seat and _bj_natural(seat["cards"]):
                seat["done"] = True
        up = self.dealer[0]
        if up and (up[0] == 1 or up[0] >= 10) and _bj_natural(self.dealer):
            self.finish()
            return
        self.turn = self._next(-1)
        if self.turn < 0:
            self.finish()
            return
        seat = self.seats[self.turn]
        self.message = "Your hand." if seat and not seat["bot"] else f"{seat['name']} to act."
        self.deadline = time.time() + (0.7 if seat and seat["bot"] else 15)

    def _next(self, start: int) -> int:
        for k in range(1, 9):
            i = (start + k) % 8
            seat = self.seats[i]
            if seat and seat["cards"] and not seat["done"]:
                return i
        return -1

    def _outcome(self, cards: list[list[int]]) -> str:
        pv = _bj_score(cards)
        dv = _bj_score(self.dealer)
        if pv > 21:
            return "Bust"
        if _bj_natural(cards) and _bj_natural(self.dealer):
            return "Push"
        if _bj_natural(cards):
            return "Blackjack"
        if dv > 21 or pv > dv:
            return "Win"
        if pv == dv:
            return "Push"
        return "Lose"

    def finish(self) -> None:
        live = any(s and s["cards"] and _bj_score(s["cards"]) <= 21 and not _bj_natural(s["cards"]) for s in self.seats)
        if live and not _bj_natural(self.dealer):
            while _bj_score(self.dealer) < 17:
                self.dealer.append(self._draw())
        self.hide = False
        for seat in self.seats:
            if not seat or not seat["cards"]:
                continue
            seat["done"] = True
            seat["result"] = self._outcome(seat["cards"])
            if seat["bot"] or seat["bet"] <= 0:
                continue
            back = win = 0
            if seat["result"] == "Blackjack":
                back, win = seat["bet"], seat["bet"] * 3 // 2
            elif seat["result"] == "Win":
                back = win = seat["bet"]
            elif seat["result"] == "Push":
                back = seat["bet"]
            if back:
                _pay(seat["pid"], back, "Blackjack stake", "refund")
            if win:
                _pay(seat["pid"], win, "Blackjack win", "earn")
        you = next((s for s in self.humans() if s["cards"]), None)
        self.phase = "done"
        self.turn = -1
        self.message = f"{you['result']}." if you else "Round over."
        self.deadline = time.time() + 6

    def hit(self, pid: str) -> str | None:
        seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
        if self.phase != "play" or not seat or seat["pid"] != pid:
            return "Not your turn."
        seat["cards"].append(self._draw())
        if _bj_score(seat["cards"]) >= 21:
            seat["done"] = True
            if _bj_score(seat["cards"]) > 21:
                seat["result"] = "Bust"
            self._advance()
        else:
            self.message = "Your hand."
            self.deadline = time.time() + 15
        return None

    def stand(self, pid: str) -> str | None:
        seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
        if self.phase != "play" or not seat or seat["pid"] != pid:
            return "Not your turn."
        seat["done"] = True
        self._advance()
        return None

    def double(self, pid: str) -> str | None:
        seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
        if self.phase != "play" or not seat or seat["pid"] != pid or len(seat["cards"]) != 2:
            return "Doubling is only on your first two cards."
        extra = int(seat["bet"])
        try:
            _pay(pid, -extra, "Blackjack double", "spend")
        except Exception as exc:
            return _refusal(exc, "Not enough to double.")
        seat["bet"] += extra
        seat["cards"].append(self._draw())
        seat["done"] = True
        self._advance()
        return None

    def _advance(self) -> None:
        nxt = self._next(self.turn)
        if nxt < 0:
            self.finish()
            return
        self.turn = nxt
        seat = self.seats[nxt]
        bot = bool(seat) and (seat.get("bot") or str(seat.get("pid", "")).startswith("bot:"))
        self.message = "Your hand." if seat and not bot else f"{seat['name'] if seat else 'House'} to act."
        self.deadline = time.time() + (0.4 if bot else 15)

    def _bot(self) -> None:
        seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
        if not seat or not (seat.get("bot") or str(seat.get("pid", "")).startswith("bot:")):
            return
        if _bj_score(seat["cards"]) < 17:
            self.hit(seat["pid"])
        else:
            self.stand(seat["pid"])

    def tick(self, now: float) -> None:
        for seat in list(self.seats):
            if not seat or seat["bot"]:
                continue
            quiet = now - seat["seen"]
            if self.phase in {"play", "done"}:
                if seat.get("gone") or quiet > 12:
                    seat["leave"] = True
            elif seat.get("leave") or seat.get("gone") or quiet > 12:
                self.leave(seat["pid"])
        if self.phase == "wait":
            return
        if self.phase == "play":
            seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
            bot = bool(seat) and (seat.get("bot") or str(seat.get("pid", "")).startswith("bot:"))
            if bot and (not self.deadline or self.deadline - now > 1):
                self.deadline = now + 0.4
        if not self.deadline:
            self.deadline = now + (4 if self.phase == "done" else 6)
            return
        if now < self.deadline:
            return
        self.deadline = 0
        if self.phase == "bet":
            self.deal()
        elif self.phase == "play":
            seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
            if seat and seat["bot"]:
                self._bot()
            elif seat:
                self.stand(seat["pid"])
        elif self.phase == "done":
            for seat in list(self.seats):
                if seat and seat.get("leave") and not seat["bot"]:
                    self.leave(seat["pid"])
            if not self.humans():
                if self.phase != "wait":
                    self._empty()
                return
            self.phase = "bet"
            self.dealer = []
            self.hide = True
            self.message = "Next hand. The clock deals."
            for seat in self.seats:
                if not seat:
                    continue
                seat["cards"] = []
                seat["result"] = ""
                seat["bet"] = 0
                seat["done"] = False
            self.balance_bots()
            self.deadline = now + 5 if self.humans() else 0

    def touch(self, pid: str, points: int | None = None) -> None:
        i = self.find(pid)
        if i >= 0 and self.seats[i]:
            self.seats[i]["seen"] = time.time()
            if not self.seats[i].get("gone"):
                self.seats[i]["leave"] = False
            if points is not None:
                self.seats[i]["points"] = points

    def presence(self, pid: str, here: bool) -> None:
        i = self.find(pid)
        seat = self.seats[i] if i >= 0 else None
        if not seat or seat.get("bot"):
            return
        seat["gone"] = not here
        seat["leave"] = not here
        seat["seen"] = time.time()
        if not here and self.phase not in {"play", "done"}:
            self.leave(pid)

    def view(self, pid: str) -> dict[str, Any]:
        self.touch(pid)
        seats = []
        for seat in self.seats:
            if not seat:
                seats.append(None)
                continue
            seats.append(
                {
                    "name": seat["name"],
                    "you": seat["pid"] == pid,
                    "bot": seat["bot"],
                    "bet": seat["bet"],
                    "chip": seat["chip"],
                    "cards": [{"r": c[0], "s": c[1]} for c in seat["cards"]],
                    "done": seat["done"],
                    "result": seat["result"],
                    **_face(seat),
                }
            )
        you = next((s for s in seats if s and s["you"]), None)
        dealer = []
        for i, card in enumerate(self.dealer):
            if self.hide and i == 1:
                dealer.append(None)
            else:
                dealer.append({"r": card[0], "s": card[1]})
        left = max(0, int(self.deadline - time.time())) if self.deadline else None
        return {
            "ok": True,
            "seats": seats,
            "dealer": dealer,
            "phase": self.phase,
            "turn": self.turn,
            "hide": self.hide,
            "message": self.message,
            "chip": you["chip"] if you else 10,
            "left": left,
        }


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


class Roulette:
    def __init__(self) -> None:
        self.players: dict[str, dict[str, Any]] = {}
        self.phase = "betting"
        self.deadline = time.time() + 15
        self.number = 0
        self.spin = 0
        self.history: list[int] = []
        self.note = "One wheel. Bets from every player land on the same spin."

    def player(self, pid: str, name: str) -> dict[str, Any]:
        row = self.players.get(pid)
        if not row:
            row = {"name": name[:24] or "Player", "chip": 10, "bets": {}, "seen": time.time()}
            self.players[pid] = row
        row["seen"] = time.time()
        row["name"] = name[:24] or row["name"]
        return row

    def place(self, pid: str, name: str, spot: str, amount: int, points: int) -> str | None:
        if self.phase != "betting":
            return "Betting is closed."
        if amount not in {10, 25, 50, 100} or spot not in SPOTS:
            return "Bad bet."
        if points < amount:
            return "Not enough points."
        try:
            _pay(pid, -amount, "Roulette stake", "spend")
        except Exception as exc:
            return _refusal(exc, "Not enough points.")
        row = self.player(pid, name)
        row["bets"][spot] = int(row["bets"].get(spot, 0)) + amount
        row["chip"] = amount
        self.note = f"{row['name']} bet."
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
        prev = row.get("last") or {}
        total = sum(int(n) for n in prev.values())
        if total < 1:
            return "No previous bet."
        try:
            _pay(pid, -total, "Roulette stake", "spend")
        except Exception as exc:
            return _refusal(exc, "Not enough points.")
        for spot, amount in prev.items():
            row["bets"][spot] = int(row["bets"].get(spot, 0)) + int(amount)
        return None

    def chip(self, pid: str, name: str, amount: int) -> None:
        if amount in {10, 25, 50, 100}:
            self.player(pid, name)["chip"] = amount

    def _spin(self) -> None:
        self.number = EURO[secrets.randbelow(len(EURO))]
        self.spin += 1
        self.phase = "spinning"
        self.note = "No more bets."
        self.deadline = time.time() + 7

    def _pay(self) -> None:
        for pid, row in self.players.items():
            back = win = 0
            for spot, amount in row["bets"].items():
                if amount and spot in SPOTS and _covers(str(spot), self.number):
                    back += int(amount)
                    win += int(amount) * (_mult(str(spot)) - 1)
            row["last"] = dict(row["bets"])
            row["bets"] = {}
            if back:
                _pay(pid, back, "Roulette stake", "refund")
            if win:
                _pay(pid, win, "Roulette win", "earn")
        self.history = [self.number, *self.history][:16]
        self.phase = "payout"
        self.note = f"{self.number}."
        self.deadline = time.time() + 3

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
                self.deadline = time.time() + 15
        elif self.phase == "spinning":
            self._pay()
        else:
            self.phase = "betting"
            self._drop_away()
            self.deadline = time.time() + 15
            self.note = "Betting open."

    def view(self, pid: str, name: str) -> dict[str, Any]:
        you = self.players.get(pid)
        if you:
            you["seen"] = time.time()
        return {
            "ok": True,
            "phase": self.phase,
            "left": max(0, int(self.deadline - time.time())),
            "number": self.number if self.phase != "betting" else None,
            "spin": self.spin,
            "history": self.history,
            "note": self.note,
            "bets": dict(you["bets"]) if you else {},
            "chip": you["chip"] if you else 10,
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
    if len(DROID_LEFT) > 5000:
        cutoff = time.time() - DROID_RESEAT_WAIT
        for pid in [p for p, at in DROID_LEFT.items() if at < cutoff]:
            del DROID_LEFT[pid]


BLACKJACK = Blackjack()
WHEEL = Roulette()


def held() -> dict[tuple[str, str], int]:
    """Points the tables hold for each member right now, which a restart would otherwise lose:
    chips at a poker points table (plus what is in the pot of a hand in play), an unsettled
    blackjack bet, and roulette chips on the current spin."""
    out: dict[tuple[str, str], int] = {}

    def add(pid: str, game: str, amount: int) -> None:
        if pid and not pid.startswith("bot:") and amount > 0:
            out[(pid, game)] = out.get((pid, game), 0) + int(amount)

    for table in TABLES.values():
        for pid, amount in table.held().items():
            add(pid, "Poker", amount)
    for seat in BLACKJACK.seats:
        if seat and not seat["bot"] and not seat.get("result"):
            add(seat["pid"], "Blackjack", int(seat.get("bet") or 0))
    for pid, row in WHEEL.players.items():
        add(pid, "Roulette", sum(int(v or 0) for v in row.get("bets", {}).values()))
    return out
BLACKJACK.balance_bots()


def tick(now: float | None = None) -> None:
    global _LAST_TICK
    moment = now if now is not None else time.time()
    dt = min(2.0, max(0.05, moment - _LAST_TICK)) if _LAST_TICK else 0.25
    _LAST_TICK = moment
    for table in list(TABLES.values()) + list(DROID_TABLES.values()):
        table.tick(moment)
    _sweep()
    BLACKJACK.tick(moment)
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
        BLACKJACK.touch(pid, int(body.get("points") or 0))
        note = None
        if action == "sit":
            note = BLACKJACK.sit(pid, label, int(body.get("seat") or 0))
        elif action == "leave":
            note = BLACKJACK.leave(pid)
        elif action == "away":
            BLACKJACK.presence(pid, False)
        elif action == "here":
            BLACKJACK.presence(pid, True)
        elif action == "chip":
            note = BLACKJACK.chip(pid, int(body.get("amount") or 0))
        elif action == "hit":
            note = BLACKJACK.hit(pid)
        elif action == "stand":
            note = BLACKJACK.stand(pid)
        elif action == "double":
            note = BLACKJACK.double(pid)
        _apply_face(BLACKJACK, pid, body)
        view = _with_ledger(BLACKJACK.view(pid), pid)
        if note:
            view["ok"] = False
            view["error"] = note
        return _stamp(view)
    if game == "roulette":
        note = None
        if action == "bet":
            note = WHEEL.place(pid, label, str(body.get("spot") or ""), int(body.get("amount") or 0), int(body.get("points") or 0))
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
