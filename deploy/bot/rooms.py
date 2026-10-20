"""One shared table per game. The bot is the only copy of the cards and the wheel."""

from __future__ import annotations

import secrets
import time
from typing import Any, Callable

SETTLE: Callable[[str, int, str, str], int] | None = None

BB = 10
SB = 5
BUY = 100
BOT_NAMES = ["Volt", "Droid"]
BOT_SEATS = [1, 4, 2, 6, 0, 3, 5, 7]


def configure(settle: Callable[[str, int, str, str], int]) -> None:
    global SETTLE
    SETTLE = settle


def _pay(pid: str, delta: int, reason: str, kind: str) -> None:
    global _LEDGER_SEQ
    if not pid or pid.startswith("bot:") or delta == 0:
        return
    if SETTLE is not None:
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


def _ace(r: int) -> int:
    return 14 if r == 1 else r


def _pack(cat: int, ks: list[int]) -> int:
    score = cat
    for i in range(5):
        score = score * 15 + (ks[i] if i < len(ks) else 0)
    return score


def _score5(cards: list[list[int]]) -> int:
    ranks = sorted((_ace(c[0]) for c in cards), reverse=True)
    flush = len({c[1] for c in cards}) == 1
    uniq: list[int] = []
    for rank in ranks:
        if rank not in uniq:
            uniq.append(rank)
    straight = 0
    if len(uniq) == 5:
        if uniq[0] - uniq[4] == 4:
            straight = uniq[0]
        if uniq == [14, 5, 4, 3, 2]:
            straight = 5
    counts: dict[int, int] = {}
    for rank in ranks:
        counts[rank] = counts.get(rank, 0) + 1
    groups = sorted(counts.items(), key=lambda item: (item[1], item[0]), reverse=True)
    g0 = groups[0]
    g1 = groups[1] if len(groups) > 1 else None
    if flush and straight:
        return _pack(8, [straight])
    if g0[1] == 4:
        return _pack(7, [g0[0], g1[0] if g1 else 0])
    if g0[1] == 3 and g1 and g1[1] == 2:
        return _pack(6, [g0[0], g1[0]])
    if flush:
        return _pack(5, ranks)
    if straight:
        return _pack(4, [straight])
    if g0[1] == 3:
        return _pack(3, [g0[0], *[g[0] for g in groups if g[1] == 1]])
    if g0[1] == 2 and g1 and g1[1] == 2:
        kick = next((g[0] for g in groups if g[1] == 1), 0)
        return _pack(2, [max(g0[0], g1[0]), min(g0[0], g1[0]), kick])
    if g0[1] == 2:
        return _pack(1, [g0[0], *[g[0] for g in groups if g[1] == 1]])
    return _pack(0, ranks)


def _best(cards: list[list[int]]) -> int:
    if len(cards) < 5:
        return 0
    best = -1
    n = len(cards)
    for a in range(n):
        for b in range(a + 1, n):
            for c in range(b + 1, n):
                for d in range(c + 1, n):
                    for e in range(d + 1, n):
                        score = _score5([cards[a], cards[b], cards[c], cards[d], cards[e]])
                        if score > best:
                            best = score
    return best


def _apply_face(table: Any, pid: str, body: dict[str, Any]) -> None:
    if "avatar" not in body and "country" not in body:
        return
    index = table.find(pid)
    if index < 0:
        return
    seat = table.seats[index]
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


def _blank(pid: str, name: str, bot: bool) -> dict[str, Any]:
    return {
        "pid": pid,
        "name": name[:24] or "Player",
        "bot": bot,
        "stack": BUY if bot else 0,
        "invested": 0,
        "hole": [],
        "folded": False,
        "allIn": False,
        "streetBet": 0,
        "totalIn": 0,
        "acted": False,
        "seen": time.time(),
        "leave": False,
    }


class Poker:
    def __init__(self) -> None:
        self.seats: list[dict[str, Any] | None] = [None] * 8
        self.deck: list[list[int]] = []
        self.board: list[list[int]] = []
        self.dealer = 0
        self.turn = 0
        self.street = "idle"
        self.current = 0
        self.min_raise = BB
        self.message = "Sit a seat. The same table is open for everyone."
        self.deadline = 0.0

    def humans(self) -> list[dict[str, Any]]:
        return [s for s in self.seats if s and not s["bot"]]

    def bots(self) -> list[int]:
        return [i for i, s in enumerate(self.seats) if s and s["bot"]]

    def find(self, pid: str) -> int:
        return next((i for i, s in enumerate(self.seats) if s and s["pid"] == pid), -1)

    def balance_bots(self) -> None:
        if self.street not in {"idle", "over"}:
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
                self.seats[seat] = _blank(f"bot:{len(self.bots())}", BOT_NAMES[len(self.bots()) % 2], True)
        for seat in self.seats:
            if seat and seat["bot"] and seat["stack"] < BB:
                seat["stack"] = BUY

    def sit(self, pid: str, name: str, index: int, points: int) -> str | None:
        self.touch(pid)
        if self.find(pid) >= 0:
            return None
        if points < BUY:
            return "Need 100 points to sit."
        if index < 0 or index > 7 or self.seats[index]:
            return "That seat is taken."
        try:
            _pay(pid, -BUY, "Poker buy-in", "spend")
        except Exception:
            return "Need 100 points to sit."
        seat = _blank(pid, name, False)
        seat["stack"] = BUY
        seat["invested"] = BUY
        if self.street not in {"idle", "over"}:
            seat["folded"] = True
        self.seats[index] = seat
        self.message = f"{seat['name']} sat down."
        self.balance_bots()
        self.arm()
        return None

    def cash(self, seat: dict[str, Any]) -> None:
        if seat["bot"]:
            return
        refund = min(int(seat["stack"]), int(seat["invested"]))
        profit = int(seat["stack"]) - int(seat["invested"])
        seat["stack"] = 0
        seat["invested"] = 0
        if refund:
            _pay(seat["pid"], refund, "Poker stake back", "refund")
        if profit > 0:
            _pay(seat["pid"], profit, "Poker win", "earn")

    def leave(self, pid: str) -> str | None:
        i = self.find(pid)
        if i < 0:
            return None
        seat = self.seats[i]
        others = [s for s in self.humans() if s["pid"] != pid]
        live = self.street not in {"idle", "over"}
        if not others:
            if seat and live:
                seat["stack"] += int(seat.get("totalIn") or 0)
                seat["totalIn"] = 0
                seat["streetBet"] = 0
            if seat:
                self.cash(seat)
            self.seats[i] = None
            self._empty()
            return None
        if seat and live and not seat.get("folded") and not seat.get("allIn"):
            seat["folded"] = True
            seat["acted"] = True
            if self.turn == i:
                self._advance()
        if seat:
            self.cash(seat)
        j = self.find(pid)
        if j >= 0:
            self.seats[j] = None
        self.message = "Seat open."
        self.balance_bots()
        self.arm()
        return None

    def _empty(self) -> None:
        self.seats = [None] * 8
        self.board = []
        self.deck = []
        self.street = "idle"
        self.current = 0
        self.turn = 0
        self.min_raise = BB
        self.deadline = 0
        self.message = "Seat open."
        self.balance_bots()

    def rebuy(self, pid: str) -> str | None:
        i = self.find(pid)
        seat = self.seats[i] if i >= 0 else None
        if not seat or seat["stack"] > 0 or self.street not in {"idle", "over"}:
            return "Rebuy between hands, and only at zero."
        try:
            _pay(pid, -BUY, "Poker rebuy", "spend")
        except Exception:
            return "Need 100 points to rebuy."
        seat["stack"] += BUY
        seat["invested"] += BUY
        self.arm()
        return None

    def arm(self) -> None:
        live = [s for s in self.seats if s and s["stack"] > 0 and not s["bot"] or (s and s["stack"] > 0)]
        humans = [s for s in live if s and not s["bot"]]
        stacks = [s for s in self.seats if s and s["stack"] > 0]
        if self.street in {"idle", "over"} and len(stacks) >= 2 and humans:
            self.deadline = time.time() + (6 if self.street == "over" else 5)
        elif self.street not in {"idle", "over"}:
            seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
            bot = bool(seat) and (seat.get("bot") or str(seat.get("pid", "")).startswith("bot:"))
            self.deadline = time.time() + (0.4 if bot else 15)
        else:
            self.deadline = 0

    def deal(self) -> None:
        for seat in list(self.seats):
            if seat and not seat["bot"] and (seat.get("leave") or seat.get("gone")):
                self.leave(seat["pid"])
        stacks = [s for s in self.seats if s and s["stack"] > 0]
        if len(stacks) < 2 or not self.humans():
            self.street = "idle"
            self.deadline = 0
            return
        self.deck = _card()
        self.board = []
        for seat in self.seats:
            if not seat:
                continue
            seat["hole"] = []
            seat["folded"] = seat["stack"] <= 0
            seat["allIn"] = False
            seat["streetBet"] = 0
            seat["totalIn"] = 0
            seat["acted"] = False
        d = self.dealer
        for _ in range(8):
            d = (d + 1) % 8
            if self.seats[d] and self.seats[d]["stack"] > 0:
                break
        self.dealer = d

        def nxt(start: int) -> int:
            for k in range(1, 9):
                i = (start + k) % 8
                seat = self.seats[i]
                if seat and seat["stack"] > 0 and not seat["folded"]:
                    return i
            return -1

        sb = nxt(d)
        bb = nxt(sb)
        if sb < 0 or bb < 0:
            return
        self._post(self.seats[sb], SB)
        self._post(self.seats[bb], BB)
        self.current = self.seats[bb]["streetBet"]
        self.min_raise = BB
        for _ in range(2):
            for k in range(1, 9):
                i = (d + k) % 8
                seat = self.seats[i]
                if seat and not seat["folded"]:
                    seat["hole"].append(self.deck.pop())
        self.street = "preflop"
        self.turn = self._actor(bb)
        if self.turn < 0:
            self.turn = bb
        self.message = "Preflop"
        self.arm()

    def _post(self, seat: dict[str, Any] | None, amount: int) -> None:
        if not seat:
            return
        pay = min(seat["stack"], max(0, amount))
        seat["stack"] -= pay
        seat["streetBet"] += pay
        seat["totalIn"] += pay
        if seat["stack"] == 0:
            seat["allIn"] = True

    def _actor(self, start: int) -> int:
        for k in range(1, 9):
            i = (start + k) % 8
            seat = self.seats[i]
            if seat and not seat["folded"] and not seat["allIn"]:
                return i
        return -1

    def _alive(self) -> list[dict[str, Any]]:
        return [s for s in self.seats if s and not s["folded"]]

    def _betting_done(self) -> bool:
        open_seats = [s for s in self.seats if s and not s["folded"] and not s["allIn"]]
        if not open_seats:
            return True
        return all(s["acted"] and s["streetBet"] == self.current for s in open_seats)

    def _award(self) -> None:
        contrib = [s for s in self.seats if s and s["totalIn"] > 0]
        levels = sorted({s["totalIn"] for s in contrib})
        prev = 0
        for level in levels:
            layer = level - prev
            in_layer = [s for s in contrib if s["totalIn"] >= level]
            amount = layer * len(in_layer)
            contenders = [s for s in in_layer if not s["folded"]]
            if len(contenders) == 1:
                contenders[0]["stack"] += amount
            elif len(contenders) > 1:
                scored = [( _best(s["hole"] + self.board), s) for s in contenders]
                best = max(score for score, _ in scored)
                winners = [s for score, s in scored if score == best]
                share, rem = divmod(amount, len(winners))
                for winner in winners:
                    winner["stack"] += share + (1 if rem > 0 else 0)
                    if rem:
                        rem -= 1
            prev = level
        left = self._alive()
        self.street = "over"
        self.message = f"{left[0]['name']} takes the pot." if len(left) == 1 else "Split pot."
        for seat in list(self.seats):
            if not seat or seat["bot"] or not (seat.get("leave") or seat.get("gone")):
                continue
            self.cash(seat)
            i = self.find(seat["pid"])
            if i >= 0:
                self.seats[i] = None
        if not self.humans():
            self._empty()
            return
        self.balance_bots()
        self.arm()

    def _advance(self) -> None:
        if len(self._alive()) <= 1:
            self._award()
            return
        if not self._betting_done():
            nxt = self._actor(self.turn)
            if nxt < 0:
                self._runout()
                return
            self.turn = nxt
            self.arm()
            return
        for seat in self.seats:
            if not seat:
                continue
            seat["streetBet"] = 0
            seat["acted"] = False
        self.current = 0
        self.min_raise = BB
        if self.street == "preflop":
            self.board.extend([self.deck.pop(), self.deck.pop(), self.deck.pop()])
            self.street = "flop"
        elif self.street == "flop":
            self.board.append(self.deck.pop())
            self.street = "turn"
        elif self.street == "turn":
            self.board.append(self.deck.pop())
            self.street = "river"
        else:
            self._award()
            return
        first = self._actor(self.dealer)
        if first < 0:
            self._runout()
            return
        self.turn = first
        self.message = self.street[:1].upper() + self.street[1:]
        self.arm()

    def _runout(self) -> None:
        while len(self.board) < 5 and self.deck:
            self.board.append(self.deck.pop())
        self._award()

    def act(self, pid: str, kind: str) -> str | None:
        if self.street in {"idle", "over"}:
            return None
        seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
        if not seat or seat["pid"] != pid or seat["folded"] or seat["allIn"]:
            return "Not your turn."
        if kind == "fold":
            seat["folded"] = True
            seat["acted"] = True
        elif kind == "call":
            self._post(seat, self.current - seat["streetBet"])
            seat["acted"] = True
        elif kind == "raise":
            target = self.current + self.min_raise
            self._post(seat, target - seat["streetBet"])
            if seat["streetBet"] > self.current:
                self.min_raise = max(BB, seat["streetBet"] - self.current)
                self.current = seat["streetBet"]
                for other in self.seats:
                    if other and other is not seat and not other["folded"] and not other["allIn"]:
                        other["acted"] = False
            seat["acted"] = True
        else:
            return "Unknown action."
        self._advance()
        return None

    def _auto(self) -> None:
        seat = self.seats[self.turn]
        if not seat:
            return
        if seat["bot"]:
            pair = len(seat["hole"]) == 2 and seat["hole"][0][0] == seat["hole"][1][0]
            high = max((_ace(c[0]) for c in seat["hole"]), default=0)
            strong = pair or high >= 13
            to_call = self.current - seat["streetBet"]
            kind = "call"
            if to_call <= 0:
                kind = "raise" if strong else "call"
            elif not strong and to_call > BB:
                kind = "fold"
            elif strong and to_call <= BB * 2:
                kind = "raise"
            self.act(seat["pid"], kind)
            return
        to_call = self.current - seat["streetBet"]
        self.act(seat["pid"], "fold" if to_call > 0 else "call")

    def tick(self, now: float) -> None:
        for seat in list(self.seats):
            if not seat or seat["bot"]:
                continue
            quiet = now - seat["seen"]
            if self.street in {"idle", "over"}:
                if seat.get("leave") or seat.get("gone") or quiet > 12:
                    self.leave(seat["pid"])
            elif seat.get("gone") or quiet > 12:
                seat["leave"] = True
        if self.street not in {"idle", "over"}:
            seat = self.seats[self.turn] if 0 <= self.turn < 8 else None
            bot = bool(seat) and not seat.get("folded") and not seat.get("allIn") and (seat.get("bot") or str(seat.get("pid", "")).startswith("bot:"))
            if bot and (not self.deadline or self.deadline - now > 1):
                self.deadline = now + 0.4
        if self.deadline and now >= self.deadline:
            self.deadline = 0
            if self.street in {"idle", "over"}:
                self.deal()
            elif self.street != "idle":
                self._auto()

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
        if not here and self.street in {"idle", "over"}:
            self.leave(pid)

    def view(self, pid: str) -> dict[str, Any]:
        self.touch(pid)
        reveal = self.street == "over"
        seats = []
        for seat in self.seats:
            if not seat:
                seats.append(None)
                continue
            show = reveal or seat["pid"] == pid
            seats.append(
                {
                    "name": seat["name"],
                    "you": seat["pid"] == pid,
                    "bot": seat["bot"],
                    "stack": seat["stack"],
                    "hole": [{"r": c[0], "s": c[1]} for c in seat["hole"]] if show else [],
                    "holeCount": len(seat["hole"]),
                    "folded": seat["folded"],
                    "allIn": seat["allIn"],
                    "streetBet": seat["streetBet"],
                    "totalIn": seat["totalIn"],
                    "acted": seat["acted"],
                    **_face(seat),
                }
            )
        left = max(0, int(self.deadline - time.time())) if self.deadline else None
        return {
            "ok": True,
            "seats": seats,
            "board": [{"r": c[0], "s": c[1]} for c in self.board],
            "dealer": self.dealer,
            "turn": self.turn,
            "street": self.street,
            "currentBet": self.current,
            "minRaise": self.min_raise,
            "message": self.message,
            "left": left,
        }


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
        others = [s for s in self.humans() if s["pid"] != pid]
        if seat and not others and self.phase == "play" and int(seat.get("bet") or 0) > 0 and not seat.get("result"):
            try:
                _pay(pid, int(seat["bet"]), "Blackjack leave", "refund")
            except Exception:
                pass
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
            except Exception:
                seat["bet"] = 0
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
        except Exception:
            return "Not enough to double."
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
        if amount not in {10, 25, 50, 100} or not spot or len(spot) > 16:
            return "Bad bet."
        if points < amount:
            return "Not enough points."
        try:
            _pay(pid, -amount, "Roulette stake", "spend")
        except Exception:
            return "Not enough points."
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
        except Exception:
            return "Not enough points."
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
                if amount and _covers(str(spot), self.number):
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


class Rush:
    def __init__(self) -> None:
        self.players: dict[str, dict[str, Any]] = {}
        self.drops: list[dict[str, Any]] = []
        self.ends = time.time() + 40
        self.spawn = 0.0
        self.seq = 0

    def player(self, pid: str, name: str) -> dict[str, Any]:
        row = self.players.get(pid)
        if not row:
            row = {"name": name[:24] or "Player", "x": 180, "score": 0, "seen": time.time(), "settled": False}
            self.players[pid] = row
        row["seen"] = time.time()
        row["name"] = name[:24] or row["name"]
        return row

    def move(self, pid: str, name: str, x: float) -> None:
        row = self.player(pid, name)
        row["x"] = max(28, min(332, float(x)))

    def _settle(self, row: dict[str, Any], pid: str) -> None:
        if row["settled"]:
            return
        row["settled"] = True
        delta = int(row["score"])
        if delta > 0:
            _pay(pid, delta, "Floor Rush", "earn")
        elif delta < 0:
            try:
                _pay(pid, delta, "Floor Rush", "spend")
            except Exception:
                pass

    def tick(self, now: float, dt: float = 0.25) -> None:
        step = dt if dt > 0 else 0.25
        if now >= self.ends:
            for pid, row in list(self.players.items()):
                self._settle(row, pid)
            self.drops = []
            self.ends = now + 40
            self.spawn = 0
            for row in self.players.values():
                row["score"] = 0
                row["settled"] = False
        stale = [pid for pid, row in self.players.items() if now - row["seen"] > 8]
        for pid in stale:
            self._settle(self.players[pid], pid)
            self.players.pop(pid, None)
        self.spawn -= dt
        if self.players and self.spawn <= 0:
            self.spawn = 0.45
            roll = secrets.randbelow(100)
            kind = "rare" if roll > 86 else "rug" if roll > 62 else "mint"
            self.drops.append({"x": 20 + secrets.randbelow(300), "y": -10, "kind": kind, "vy": 90 + secrets.randbelow(80)})
        for drop in self.drops:
            drop["y"] += drop["vy"] * dt
        kept = []
        for drop in self.drops:
            hit = False
            if drop["y"] > 424:
                for row in self.players.values():
                    if abs(drop["x"] - row["x"]) < 28:
                        row["score"] += 15 if drop["kind"] == "rare" else -8 if drop["kind"] == "rug" else 5
                        hit = True
                        break
            if not hit and drop["y"] <= 480:
                kept.append(drop)
        self.drops = kept
        self.seq += 1

    def view(self, pid: str, name: str) -> dict[str, Any]:
        you = self.players.get(pid)
        return {
            "ok": True,
            "left": max(0, int(self.ends - time.time())),
            "seq": self.seq,
            "you": you["x"] if you else 180,
            "score": you["score"] if you else 0,
            "drops": [{"x": d["x"], "y": d["y"], "kind": d["kind"]} for d in self.drops],
            "players": [{"name": row["name"], "x": row["x"], "score": row["score"], "you": key == pid} for key, row in self.players.items()],
        }


LEDGER: list[dict[str, Any]] = []
_LEDGER_SEQ = 1
_REV = 0
_LAST_TICK = 0.0
POKER = Poker()
BLACKJACK = Blackjack()
WHEEL = Roulette()
RUSH = Rush()
POKER.balance_bots()
BLACKJACK.balance_bots()


def tick(now: float | None = None) -> None:
    global _LAST_TICK
    moment = now if now is not None else time.time()
    dt = min(2.0, max(0.05, moment - _LAST_TICK)) if _LAST_TICK else 0.25
    _LAST_TICK = moment
    POKER.tick(moment)
    BLACKJACK.tick(moment)
    WHEEL.tick(moment)
    RUSH.tick(moment, dt)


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
        POKER.touch(pid, int(body.get("points") or 0))
        note = None
        if action == "sit":
            note = POKER.sit(pid, label, int(body.get("seat") or 0), int(body.get("points") or 0))
        elif action == "leave":
            note = POKER.leave(pid)
        elif action == "away":
            POKER.presence(pid, False)
        elif action == "here":
            POKER.presence(pid, True)
        elif action == "void":
            i = POKER.find(pid)
            if i >= 0:
                POKER.seats[i] = None
            LEDGER[:] = [row for row in LEDGER if row["pid"] != pid]
            POKER.balance_bots()
        elif action == "rebuy":
            note = POKER.rebuy(pid)
        elif action in {"fold", "call", "raise"}:
            note = POKER.act(pid, action)
        _apply_face(POKER, pid, body)
        view = _with_ledger(POKER.view(pid), pid)
        if note:
            view["ok"] = False
            view["error"] = note
        return _stamp(view)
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
    if game == "rush":
        if action == "move":
            RUSH.move(pid, label, float(body.get("x") or 180))
        else:
            RUSH.player(pid, label)
        return _stamp(_with_ledger(RUSH.view(pid, label), pid))
    return _stamp({"ok": False, "error": "Unknown table."})
