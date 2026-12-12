"""The poker table: no-limit Texas Hold'em run entirely by the bot.

The bot holds the only copy of the deck and of every hand. A player's browser is sent that
player's own two cards and nothing else that is hidden, so a changed or scripted page cannot see
more than an honest one. Every bet is checked here against the rules, and the turn clock runs here.

There are two kinds of table:

  points  Members play each other for Discord points. A seat costs the buy-in, paid when sitting,
          and leaving turns the chips back into points. No droids ever sit here, so the chips on
          the table always equal the points paid in: the table moves points between its players
          and can never create any. Payouts are booked as refunds, so they do not count toward
          the weekly leaderboard (two accounts passing a pot back and forth gain nothing).
  chips   Members play each other for free play chips; nothing is paid in or out. Whoever opens
          the table may have droids fill the empty chairs. A member who arrives while every chair
          is taken by a droid waits for the hand to end and then takes a droid's chair.
  droids  One member against seven house droids, with free play chips. Chips are worth nothing.
          Winning a hand pays a fixed reward through `reward`, which applies the daily limit for
          games. Taking only the blinds does not count as a win.

A card is a number 0..51: rank = c >> 2 (0 = Two ... 12 = Ace), suit = c & 3.
"""

from __future__ import annotations

import random
import secrets
import time
from typing import Any, Callable

SEATS = 8
REWARD_MIN_BB = 3     # a hand pays the reward only if it won at least this many big blinds
TURN = 25.0          # seconds a player has to act
QUIET = 20.0         # seconds without hearing from a player's page before the seat is given up
BUST_WAIT = 45.0     # seconds an empty stack may keep its seat before being stood up
BOT_NAMES = ["Sprocket", "Vega", "Null", "Pixel", "Cobalt", "Hex", "Ratchet", "Echo"]
BOT_SEATS = [1, 4, 2, 6, 0, 3, 5, 7]
COLORS = ["#fbf000", "#38e8ff", "#ff4d6d", "#7cff6b", "#b388ff", "#ff9f1c", "#ff6ad5", "#e8ecf4"]
LIVE = ("pre", "flop", "turn", "river")
RANK_NAME = ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Jack", "Queen", "King", "Ace"]


def _plural(r: int) -> str:
    return "Sixes" if r == 4 else RANK_NAME[r] + "s"


def new_deck() -> list[int]:
    deck = list(range(52))
    for i in range(51, 0, -1):
        j = secrets.randbelow(i + 1)
        deck[i], deck[j] = deck[j], deck[i]
    return deck


def _straight_top(mask: int) -> int:
    for top in range(12, 3, -1):
        if (mask >> (top - 4)) & 31 == 31:
            return top
    return 3 if mask & 0x100F == 0x100F else -1


def _pack(cat: int, ks: list[int]) -> int:
    score = cat
    for i in range(5):
        score = score * 13 + (ks[i] if i < len(ks) else 0)
    return score


def evaluate(cards: list[int]) -> tuple[int, str, list[int]]:
    """Best five-card hand from 5 to 7 cards: (score, name, the five cards). Higher score wins."""
    count = [0] * 13
    by_suit: list[list[int]] = [[], [], [], []]
    mask = 0
    for c in cards:
        count[c >> 2] += 1
        by_suit[c & 3].append(c)
        mask |= 1 << (c >> 2)

    def pick(rank: int, n: int, suit: int | None = None) -> list[int]:
        return [c for c in cards if c >> 2 == rank and (suit is None or c & 3 == suit)][:n]

    def run(top: int, suit: int | None = None) -> list[int]:
        return [pick(12 if top - i < 0 else top - i, 1, suit)[0] for i in range(5)]

    def kickers(skip: list[int], n: int) -> list[int]:
        return [r for r in range(12, -1, -1) if count[r] and r not in skip][:n]

    flush = next((s for s in range(4) if len(by_suit[s]) >= 5), -1)
    if flush >= 0:
        fm = 0
        for c in by_suit[flush]:
            fm |= 1 << (c >> 2)
        top = _straight_top(fm)
        if top >= 0:
            return _pack(8, [top]), "Royal Flush" if top == 12 else f"Straight Flush, {RANK_NAME[top]} high", run(top, flush)
    groups = sorted(((count[r], r) for r in range(13) if count[r]), reverse=True)
    if groups[0][0] == 4:
        q = groups[0][1]
        k = kickers([q], 1)
        return _pack(7, [q, *k]), f"Four of a Kind, {_plural(q)}", pick(q, 4) + [c for r in k for c in pick(r, 1)]
    if groups[0][0] == 3 and len(groups) > 1 and groups[1][0] >= 2:
        t, p = groups[0][1], groups[1][1]
        return _pack(6, [t, p]), f"Full House, {_plural(t)} full of {_plural(p)}", pick(t, 3) + pick(p, 2)
    if flush >= 0:
        fs = sorted(by_suit[flush], reverse=True)[:5]
        return _pack(5, [c >> 2 for c in fs]), f"Flush, {RANK_NAME[fs[0] >> 2]} high", fs
    top = _straight_top(mask)
    if top >= 0:
        return _pack(4, [top]), f"Straight, {RANK_NAME[top]} high", run(top)
    if groups[0][0] == 3:
        t = groups[0][1]
        k = kickers([t], 2)
        return _pack(3, [t, *k]), f"Three of a Kind, {_plural(t)}", pick(t, 3) + [c for r in k for c in pick(r, 1)]
    if groups[0][0] == 2 and len(groups) > 1 and groups[1][0] == 2:
        a, b = groups[0][1], groups[1][1]
        k = kickers([a, b], 1)
        return _pack(2, [a, b, *k]), f"Two Pair, {_plural(a)} and {_plural(b)}", pick(a, 2) + pick(b, 2) + [c for r in k for c in pick(r, 1)]
    if groups[0][0] == 2:
        p = groups[0][1]
        k = kickers([p], 3)
        return _pack(1, [p, *k]), f"Pair of {_plural(p)}", pick(p, 2) + [c for r in k for c in pick(r, 1)]
    k = kickers([], 5)
    return _pack(0, k), f"{RANK_NAME[k[0]]} high", [c for r in k for c in pick(r, 1)]


def equity(hole: list[int], board: list[int], opponents: int, iters: int = 90) -> float:
    """How often this hand wins against `opponents` random hands (dealt out `iters` times)."""
    used = set(hole) | set(board)
    rest = [c for c in range(52) if c not in used]
    need = 5 - len(board)
    win = 0.0
    for _ in range(iters):
        draw = random.sample(rest, 2 * opponents + need)
        full = board + draw[2 * opponents:]
        mine = evaluate(hole + full)[0]
        best = max(evaluate(draw[o * 2:o * 2 + 2] + full)[0] for o in range(opponents))
        win += 1 if mine > best else 0.5 if mine == best else 0
    return win / iters


class Seat:
    def __init__(self, pid: str, name: str, bot: bool, col: str) -> None:
        self.pid = pid
        self.name = (name or "Player")[:24]
        self.bot = bot
        self.col = col
        self.avatar = ""
        self.country = ""
        self.stack = 0
        self.invested = 0     # points paid in for the chips (buy-in and rebuys)
        self.bet = 0          # chips in front of the player this betting round
        self.put = 0          # chips put into this hand in total
        self.cards: list[int] = []
        self.folded = False
        self.allin = False
        self.in_hand = False
        self.acted = False
        self.show = False
        self.last = ""
        self.gone = False     # left during a hand; kept only so the pot arithmetic stays whole
        self.leaving = False  # stands up (and is paid) as soon as the hand allows
        self.missed = 0
        self.seen = 0.0
        self.bust_at = 0.0
        self.style = 0.2 + random.random() * 0.7


class Holdem:
    def __init__(self, mode: str = "points", pay: Callable[[str, int, str, str], None] | None = None, reward: Callable[[str], int] | None = None,
                 sb: int = 50, bb: int = 100, buy: int = 10_000, deck: Callable[[], list[int]] = new_deck, clock: Callable[[], float] = time.time, bots: bool = False) -> None:
        self.mode = mode
        self.free = mode != "points"       # play chips: nothing is paid in or out for them
        self.fill = mode == "droids" or (mode == "chips" and bots)   # droids sit in the empty chairs
        self.host_name = ""
        self.queue: dict[str, list[Any]] = {}   # members waiting for a droid's chair: pid -> [name, last seen]
        self.pay = pay or (lambda pid, delta, reason, kind: None)
        self.reward = reward
        self.sb, self.bb, self.buy = sb, bb, buy
        self.code = ""
        self.new_deck = deck
        self.clock = clock
        self.seats: list[Seat | None] = [None] * SEATS
        self.button = -1
        self.hand = 0
        self.street = "idle"
        self.board: list[int] = []
        self.deck: list[int] = []
        self.to_act = -1
        self.cur_bet = 0
        self.last_raise = bb
        self.pending: str | None = None
        self.result: dict[str, Any] | None = None
        self.revealed = False
        self.events: list[dict[str, Any]] = []
        self.ev_n = 0
        self.sb_seat = self.bb_seat = -1
        # pacing
        self.next_at = 0.0
        self.pend_at = 0.0
        self.deal_until = 0.0
        self.deadline = 0.0
        self.bot_at = 0.0
        self.turn_key = ""
        self.retry_at = 0.0

    # ----- small helpers -----
    def emit(self, kind: str, **data: Any) -> None:
        self.ev_n += 1
        self.events.append({"n": self.ev_n, "t": kind, **data})
        del self.events[:-24]

    def find(self, pid: str) -> int:
        return next((i for i, s in enumerate(self.seats) if s and s.pid == pid and not s.gone), -1)

    def humans(self) -> list[Seat]:
        return [s for s in self.seats if s and not s.bot and not s.gone]

    def bots(self) -> list[int]:
        return [i for i, s in enumerate(self.seats) if s and s.bot]

    def live(self) -> bool:
        return self.street in LIVE

    def in_hand(self) -> list[int]:
        return [i for i, s in enumerate(self.seats) if s and s.in_hand]

    def alive(self) -> list[int]:
        return [i for i in self.in_hand() if not self.seats[i].folded]

    def can_act(self, i: int) -> bool:
        s = self.seats[i]
        return bool(s and s.in_hand and not s.folded and not s.allin)

    def next_seat(self, start: int, ok: Callable[[int], bool]) -> int:
        for k in range(1, SEATS + 1):
            i = (start + k) % SEATS
            if ok(i):
                return i
        return -1

    # ----- seating and points -----
    def balance_bots(self) -> None:
        """Droids fill the empty chairs of a table that wants them. A points table never has any.
        Members waiting in the queue take a droid's chair first."""
        if self.live():
            return
        if not self.fill:
            for i in self.bots():
                self.seats[i] = None
            return
        for pid, (name, _seen) in list(self.queue.items()) if self.free else []:   # only free tables ever queue
            del self.queue[pid]
            if self.find(pid) >= 0:
                continue
            i = next((n for n, s in enumerate(self.seats) if not s), -1)
            if i < 0:
                i = next(iter(self.bots()), -1)
                if i < 0:
                    break
                self.seats[i] = None
            self._seat(pid, name, i)
        for i in BOT_SEATS:
            if not self.seats[i] and self.humans():
                used_n = [s.name for s in self.seats if s]
                used_c = [s.col for s in self.seats if s]
                name = next((n for n in BOT_NAMES if n not in used_n), "Droid")
                self.seats[i] = Seat(f"bot:{i}", name, True, next((c for c in COLORS if c not in used_c), COLORS[i]))
        for s in self.seats:
            if s and s.bot:
                s.stack = self.buy

    def sit(self, pid: str, name: str, index: int) -> str | None:
        if not pid or pid.startswith("bot:"):
            return "Sign in to sit."
        if self.find(pid) >= 0:
            return None
        if not (0 <= index < SEATS) or self.seats[index]:
            index = next((i for i, s in enumerate(self.seats) if not s), -1)
            if index < 0 and self.bots():
                if self.live():
                    # every chair is taken, some by droids: this member gets one after the hand
                    if pid not in self.queue and len(self.queue) < SEATS:
                        self.queue[pid] = [(name or "Player")[:24], self.clock()]
                    return None
                index = self.bots()[-1]
                self.seats[index] = None
            if index < 0:
                return "The table is full."
        if not self.free:
            try:
                self.pay(pid, -self.buy, "Poker buy-in", "spend")
            except Exception:
                return f"You need {self.buy:,} points to sit at this table."
        self._seat(pid, name, index)
        self.balance_bots()
        self._arm_next(3.0)
        return None

    def _seat(self, pid: str, name: str, index: int) -> None:
        used = [s.col for s in self.seats if s]
        seat = Seat(pid, name, False, next((c for c in COLORS if c not in used), COLORS[index]))
        seat.stack = self.buy
        seat.invested = 0 if self.free else self.buy
        seat.seen = self.clock()
        self.seats[index] = seat
        self.emit("sit", s=index)

    def rebuy(self, pid: str) -> str | None:
        i = self.find(pid)
        seat = self.seats[i] if i >= 0 else None
        if self.free or not seat or seat.stack > 0 or (self.live() and seat.in_hand):
            return "You can buy in again between hands, once your chips are gone."
        try:
            self.pay(pid, -self.buy, "Poker rebuy", "spend")
        except Exception:
            return f"You need {self.buy:,} points to buy in again."
        seat.stack += self.buy
        seat.invested += self.buy
        seat.bust_at = 0.0
        seat.leaving = False
        self.emit("rebuy", s=i)
        self._arm_next(3.0)
        return None

    def cash(self, seat: Seat) -> bool:
        """Turn a seat's chips back into points. True when everything was paid."""
        if seat.bot or self.free:
            seat.stack = seat.invested = 0
            return True
        try:
            refund = min(seat.stack, seat.invested)
            if refund > 0:
                self.pay(seat.pid, refund, "Poker stake back", "refund")
                seat.stack -= refund
                seat.invested -= refund
            if seat.stack > 0:
                # chips won from other members. Booked as a refund on purpose: it is not new points,
                # and it must not count toward the weekly leaderboard.
                self.pay(seat.pid, seat.stack, "Poker win", "refund")
            seat.stack = 0
            seat.invested = 0
            return True
        except Exception:
            return False   # the points service did not answer: the chips stay on the seat and are paid on a retry

    def leave(self, pid: str) -> str | None:
        self.queue.pop(pid, None)
        i = self.find(pid)
        if i < 0:
            return None
        seat = self.seats[i]
        in_play = self.live() and seat.in_hand
        if in_play and not seat.folded:
            if seat.allin or len(self.alive()) == 1:
                # all-in, or the last player left in the hand (the pot is already theirs):
                # nothing left to decide, so they are paid when the hand ends
                seat.leaving = True
                return None
            if self.to_act == i:
                self.act(pid, "fold")
            else:                        # folding out of turn; the chips already in the pot stay there
                seat.folded = True
                seat.last = "fold"
                self.emit("fold", s=i)
                if len(self.alive()) <= 1 and not self.pending:
                    self.to_act = -1
                    self._set_pending("fold")
        if not self.cash(seat):
            seat.leaving = True
            return "Your chips are being paid out. Give it a moment."
        if in_play:
            seat.gone = True             # stays in the pot arithmetic until the hand is over
        else:
            self.seats[i] = None
        self.balance_bots()
        return None

    # ----- the rules -----
    def start_hand(self) -> bool:
        for i, s in enumerate(self.seats):
            if s and s.gone:
                self.seats[i] = None
        self.balance_bots()
        for s in self.seats:
            if s:
                if self.free and not s.bot and s.stack <= 0:
                    s.stack = self.buy          # play chips are topped up for free
                    self.emit("rebuy", s=self.seats.index(s))
                s.bet = s.put = 0
                s.cards = []
                s.folded = s.allin = s.acted = s.show = False
                s.last = ""
                s.in_hand = s.stack > 0 and not s.leaving
        players = self.in_hand()
        if len(players) < 2 or not any(not self.seats[i].bot for i in players):
            for s in self.seats:
                if s:
                    s.in_hand = False
            self.street = "idle"
            return False
        self.hand += 1
        self.board = []
        self.result = None
        self.revealed = False
        self.pending = None
        self.deck = self.new_deck()
        inh = lambda i: bool(self.seats[i] and self.seats[i].in_hand)  # noqa: E731
        self.button = self.next_seat(self.button, inh)
        # heads-up: the button posts the small blind and acts first before the flop
        self.sb_seat = self.button if len(players) == 2 else self.next_seat(self.button, inh)
        self.bb_seat = self.next_seat(self.sb_seat, inh)
        for _ in range(2):
            i = self.sb_seat
            for _k in range(len(players)):
                self.seats[i].cards.append(self.deck.pop())
                i = self.next_seat(i, inh)
        self.street = "pre"
        self.emit("deal", b=self.button)
        self._post(self.sb_seat, self.sb, "sb")
        self._post(self.bb_seat, self.bb, "bb")
        self.cur_bet = self.bb
        self.last_raise = self.bb
        self.to_act = self.next_seat(self.bb_seat, self.can_act)
        if self.to_act < 0 or self._round_done():
            self.to_act = -1
            self.pending = "street"
        return True

    def _post(self, i: int, amount: int, kind: str) -> None:
        s = self.seats[i]
        a = min(amount, s.stack)
        s.stack -= a
        s.bet += a
        s.put += a
        if s.stack == 0:
            s.allin = True
        s.last = kind
        self.emit("blind", s=i, a=a, k=kind)

    def _round_done(self) -> bool:
        for i in self.in_hand():
            s = self.seats[i]
            if not (s.folded or s.allin or (s.acted and s.bet == self.cur_bet)):
                return False
        return True

    def legal(self, i: int | None = None) -> dict[str, Any] | None:
        """What the player to act may do. minTo/maxTo are total bets for this betting round."""
        i = self.to_act if i is None else i
        if i < 0 or i != self.to_act or not self.seats[i]:
            return None
        s = self.seats[i]
        owe = self.cur_bet - s.bet
        max_to = s.bet + s.stack
        others = any(j != i and not self.seats[j].allin for j in self.alive())
        # a raise is closed to a player who already acted and now only faces an all-in smaller than a full raise
        can_raise = (not s.acted) and max_to > self.cur_bet and others
        return {"check": owe <= 0, "call": min(max(owe, 0), s.stack), "raise": can_raise, "minTo": min(max_to, self.cur_bet + self.last_raise), "maxTo": max_to}

    def act(self, pid: str, kind: str, amount: Any = 0) -> str | None:
        i = self.to_act
        s = self.seats[i] if i >= 0 else None
        if not self.live() or not s or s.pid != pid or s.gone:
            return "It is not your turn."
        rules = self.legal(i)
        if kind == "check":
            if not rules["check"]:
                return "You cannot check: there is a bet to call."
            s.last = "check"
            self.emit("check", s=i)
        elif kind == "fold":
            s.folded = True
            s.last = "fold"
            self.emit("fold", s=i)
        elif kind == "call":
            if rules["check"]:
                return "There is nothing to call."
            a = rules["call"]
            s.stack -= a
            s.bet += a
            s.put += a
            s.allin = s.stack == 0
            s.last = "allin" if s.allin else "call"
            self.emit("call", s=i, a=a, allin=s.allin)
        elif kind == "raise":
            if isinstance(amount, bool) or not isinstance(amount, int):
                return "That bet was not understood."
            if not rules["raise"] or not (rules["minTo"] <= amount <= rules["maxTo"]):
                return "That bet is not allowed."
            add, by, opening = amount - s.bet, amount - self.cur_bet, self.cur_bet == 0
            s.stack -= add
            s.bet = amount
            s.put += add
            s.allin = s.stack == 0
            if by >= self.last_raise:   # a full raise reopens the betting
                self.last_raise = by
                for j in self.in_hand():
                    if j != i:
                        self.seats[j].acted = False
            self.cur_bet = amount
            s.last = "allin" if s.allin else "bet" if opening else "raise"
            self.emit("bet" if opening else "raise", s=i, a=amount, allin=s.allin)
        else:
            return "Unknown action."
        s.acted = True
        if not s.bot:
            s.missed = 0
        if len(self.alive()) <= 1:
            self.to_act = -1
            self._set_pending("fold")
            return None
        nxt = self.next_seat(i, lambda j: self.can_act(j) and (not self.seats[j].acted or self.seats[j].bet < self.cur_bet))
        if nxt >= 0:
            self.to_act = nxt
        else:
            self.to_act = -1
            self._set_pending("showdown" if self.street == "river" else "street")
        return None

    def _collect(self) -> None:
        ids = self.in_hand()
        bets = sorted((self.seats[i].bet for i in ids), reverse=True)
        top = next((j for j in ids if self.seats[j].bet == bets[0]), -1) if bets else -1
        if len(bets) > 1 and bets[0] > bets[1] and not self.seats[top].folded:
            # the part of the biggest bet that nobody matched goes back to its owner. A player who
            # bet and then walked away gets nothing back: that money stays in the pot.
            i = top
            s = self.seats[i]
            back = bets[0] - bets[1]
            s.bet -= back
            s.put -= back
            s.stack += back
            if s.stack > 0:
                s.allin = False
            self.emit("back", s=i, a=back)
        if any(self.seats[i].bet > 0 for i in ids):
            self.emit("collect")
        for i in ids:
            s = self.seats[i]
            s.bet = 0
            s.acted = False
            if not s.folded and not s.allin:
                s.last = ""
        self.cur_bet = 0
        self.last_raise = self.bb

    def advance(self) -> str | None:
        what = self.pending
        if not what:
            return None
        self.pending = None
        self._collect()
        if what == "fold" or len(self.alive()) <= 1:
            self._finish(False)
            return "fold"
        if what == "showdown" or self.street == "river":
            self._finish(True)
            return "showdown"
        nxt = {"pre": "flop", "flop": "turn", "turn": "river"}[self.street]
        self.deck.pop()   # burn
        for _ in range(3 if nxt == "flop" else 1):
            self.board.append(self.deck.pop())
        self.street = nxt
        self.emit("street", st=nxt)
        if len([i for i in self.alive() if not self.seats[i].allin]) >= 2:
            self.to_act = self.next_seat(self.button, self.can_act)
        else:
            self.to_act = -1
            self.pending = "showdown" if nxt == "river" else "street"
            if not self.revealed:   # nobody can bet any more: the hands are turned up, as at a real table
                self.revealed = True
                for i in self.alive():
                    self.seats[i].show = True
                self.emit("reveal")
        return nxt

    def pots(self) -> list[dict[str, Any]]:
        ids = [i for i in self.in_hand() if self.seats[i].put > 0]
        levels = sorted({self.seats[i].put for i in ids if not self.seats[i].folded})
        out: list[dict[str, Any]] = []
        prev = 0
        for lv in levels:
            amt = sum(min(self.seats[i].put, lv) - min(self.seats[i].put, prev) for i in ids)
            seats = [i for i in ids if not self.seats[i].folded and self.seats[i].put >= lv]
            if out and out[-1]["seats"] == seats:
                out[-1]["amt"] += amt
            elif amt > 0:
                out.append({"amt": amt, "seats": seats})
            prev = lv
        extra = sum(max(0, self.seats[i].put - prev) for i in ids)   # folded chips above the last live level
        if extra and out:
            out[-1]["amt"] += extra
        elif extra:   # everyone who paid has folded or left: the money goes to whoever is still in
            out.append({"amt": extra, "seats": [i for i in self.in_hand() if not self.seats[i].folded]})
        return out

    def _finish(self, showdown: bool) -> None:
        alive = self.alive()
        hands = {}
        if showdown:
            for i in alive:
                hands[i] = evaluate(self.seats[i].cards + self.board)
                self.seats[i].show = True
        res: dict[str, Any] = {"pots": [], "showdown": showdown}
        for pot in self.pots():
            if showdown:
                best = max(hands[i][0] for i in pot["seats"])
                winners = [i for i in pot["seats"] if hands[i][0] == best]
            else:
                winners = alive[:1]
            # split evenly; odd chips go one at a time, starting with the first winner left of the button
            order = [(self.button + k) % SEATS for k in range(1, SEATS + 1) if (self.button + k) % SEATS in winners]
            share, odd = divmod(pot["amt"], len(order))
            wins = []
            for n, i in enumerate(order):
                a = share + (1 if n < odd else 0)
                self.seats[i].stack += a
                wins.append({"s": i, "a": a})
            res["pots"].append({"amt": pot["amt"], "wins": wins, "name": hands[order[0]][1] if showdown else "", "best": hands[order[0]][2] if showdown else []})
        if showdown:
            res["hands"] = {str(i): hands[i][1] for i in alive}
        self.result = res
        self.street = "done"
        self.to_act = -1
        for s in self.seats:
            if s:
                s.bet = 0
        self.emit("win", r=res)
        if self.free and self.reward:
            # a hand won from the droids pays the reward, unless all it won was the blinds
            for i in self.in_hand():
                s = self.seats[i]
                won = sum(w["a"] for p in res["pots"] for w in p["wins"] if w["s"] == i)
                if not s.bot and not s.gone and won - s.put >= REWARD_MIN_BB * self.bb:
                    try:
                        paid = int(self.reward(s.pid) or 0)
                    except Exception:
                        paid = 0
                    self.emit("reward", s=i, a=paid)
        self._after_hand()

    # ----- pacing: the clock that deals, waits for players and plays the droids -----
    def _set_pending(self, what: str) -> None:
        self.pending = what
        self.pend_at = self.clock() + (0.9 if what == "fold" else 1.0)

    def _arm_next(self, wait: float) -> None:
        if not self.live() and (self.next_at <= 0 or self.next_at < self.clock()):
            self.next_at = self.clock() + wait

    def _after_hand(self) -> None:
        now = self.clock()
        for i, s in enumerate(self.seats):
            if not s:
                continue
            if s.gone:
                self.seats[i] = None
            elif not s.bot and s.leaving and self.cash(s):
                self.seats[i] = None
            elif not s.bot and s.stack <= 0 and not s.bust_at:
                s.bust_at = now
        if self.queue:
            self.balance_bots()   # members waiting for a chair get a droid's now
        res = self.result or {"pots": [], "showdown": False}
        self.next_at = now + ((6.5 + 1.8 * max(0, len(res["pots"]) - 1)) if res["showdown"] else 3.2)

    def _bot_move(self, i: int) -> tuple[str, int]:
        s = self.seats[i]
        rules = self.legal(i)
        opp = max(1, min(3, len(self.alive()) - 1))
        eq = equity(s.cards, self.board, opp)
        pot = sum(x.put for x in self.seats if x)
        price = rules["call"] / max(1, pot + rules["call"])
        r = random.random()

        def raise_to(frac: float) -> int:
            to = round((self.cur_bet + max(self.last_raise, pot * frac)) / self.bb) * self.bb
            return int(max(rules["minTo"], min(rules["maxTo"], to)))

        strong = eq > 0.62 + 0.06 * opp - 0.1 * s.style
        good = eq > 0.42 + 0.05 * opp - 0.08 * s.style
        if rules["check"]:
            if rules["raise"] and r < (0.8 if strong else 0.3 if good else 0.07 * (0.5 + s.style)):
                return "raise", raise_to(0.75 if strong else 0.5)
            return "check", 0
        if rules["raise"] and strong and r < 0.55:
            return "raise", rules["maxTo"] if eq > 0.85 and r < 0.12 else raise_to(0.8)
        commit = rules["call"] / max(1, s.stack + rules["call"])
        if eq > price + 0.04 + commit * 0.18 - 0.05 * s.style or (strong and eq > price):
            return "call", 0
        if rules["raise"] and r < 0.03 * s.style and commit < 0.15:
            return "raise", raise_to(0.7)
        return "fold", 0

    def tick(self, now: float | None = None) -> None:
        now = self.clock() if now is None else now
        # a player whose page went quiet gives up the seat: at once between hands, otherwise by folding at their turn
        for s in list(self.seats):
            if not s or s.bot or s.gone:
                continue
            if now - s.seen > QUIET:
                s.leaving = True
            if not (self.live() and s.in_hand):
                if s.leaving or (s.stack <= 0 and s.bust_at and now - s.bust_at > BUST_WAIT):
                    if now >= self.retry_at and not self.cash(s):
                        self.retry_at = now + 5
                    elif s.stack == 0 and s.invested == 0:
                        self.seats[self.seats.index(s)] = None
                        self.balance_bots()
        for pid in [p for p, (_n, seen) in self.queue.items() if now - seen > QUIET]:
            del self.queue[pid]
        if not self.live():
            if self.next_at and now >= self.next_at:
                if self.start_hand():
                    self.deal_until = now + len(self.in_hand()) * 2 * 0.11 + 0.9
                    if self.pending:
                        self.pend_at = self.deal_until + 0.6
                else:
                    self.next_at = now + 1.0 if self.humans() else 0.0
                    if self.street == "done" and not self.humans():
                        self.street = "idle"
            elif not self.next_at and len([s for s in self.seats if s and s.stack > 0]) >= 2 and any(s.stack > 0 for s in self.humans()):
                self.next_at = now + 3.0
            return
        if self.pending:
            if now >= self.pend_at:
                what = self.advance()
                if what in ("flop", "turn", "river"):
                    self.deal_until = now + (1.5 if what == "flop" else 1.0)
                    if self.pending:
                        self.pend_at = now + 2.2
            return
        if self.to_act >= 0:
            key = f"{self.hand}:{self.street}:{self.to_act}:{self.ev_n}"
            if key != self.turn_key:
                self.turn_key = key
                start = max(now, self.deal_until)
                self.deadline = start + TURN
                self.bot_at = start + 0.8 + random.random() * 1.6
            s = self.seats[self.to_act]
            if s.bot:
                if now >= self.bot_at:
                    kind, amount = self._bot_move(self.to_act)
                    if self.act(s.pid, kind, amount):
                        self.act(s.pid, "check" if self.legal()["check"] else "fold")
            elif s.leaving or now >= self.deadline + 0.6:
                # out of time (or gone): check when that is free, otherwise fold. Twice in a row gives up the seat.
                if not s.leaving:
                    s.missed += 1
                    if s.missed >= 2:
                        s.leaving = True
                missed = s.missed
                self.act(s.pid, "check" if self.legal()["check"] else "fold")
                s.missed = missed   # an automatic move is not the player coming back

    def touch(self, pid: str) -> None:
        if pid in self.queue:
            self.queue[pid][1] = self.clock()
        i = self.find(pid)
        if i >= 0:
            self.seats[i].seen = self.clock()

    # ----- what a browser is told -----
    def view(self, pid: str) -> dict[str, Any]:
        self.touch(pid)
        you = self.find(pid)
        now = self.clock()
        seats = []
        for i, s in enumerate(self.seats):
            if not s or s.gone:
                seats.append(None)
                continue
            seats.append({
                "id": f"s{i}", "name": s.name, "bot": s.bot, "col": s.col, "av": "" if s.bot else s.avatar,
                "stack": s.stack, "bet": s.bet, "put": s.put, "folded": s.folded, "allin": s.allin, "inHand": s.in_hand,
                "out": s.leaving, "last": s.last,
                # other players' cards are sent only once they are turned up on the table
                "cards": list(s.cards) if (s.show and s.cards and not s.folded) else None,
            })
        mine = self.seats[you] if you >= 0 else None
        return {
            "ok": True, "server": True, "mode": self.mode, "code": self.code, "hand": self.hand, "street": self.street, "button": self.button,
            "sb": self.sb, "bb": self.bb, "buy": self.buy,
            "board": list(self.board), "pot": 0 if self.street == "done" else sum(s.put - s.bet for s in self.seats if s),
            "toAct": self.to_act, "left": int(max(0.0, self.deadline - now) * 1000) if self.to_act >= 0 else 0, "turnMs": int(TURN * 1000),
            "curBet": self.cur_bet, "L": self.legal() if self.to_act >= 0 else None,
            "seats": seats, "ev": self.events[-14:], "result": self.result,
            "you": you, "my": list(mine.cards) if mine and mine.in_hand and mine.cards else None,
            "queued": pid in self.queue, "droids": self.fill,
        }

    def listing(self) -> dict[str, Any] | None:
        """How this table appears in the list of open tables, or None when nobody can join it."""
        humans = self.humans()
        if self.mode == "droids" or not humans or len(humans) >= SEATS:
            return None
        if not self.fill and all(self.seats):
            return None
        return {"code": self.code, "mode": self.mode, "host": self.host_name or humans[0].name, "players": len(humans),
                "max": SEATS, "droids": self.fill, "buy": 0 if self.free else self.buy, "blinds": f"{self.sb}/{self.bb}"}

    def held(self) -> dict[str, int]:
        """Points to give back if the bot stops right now: every player's chips, plus what they
        have in the pot of a hand in play. On a points table chips and points paid in are always
        equal, so this can never hand out more than was taken."""
        out: dict[str, int] = {}
        if self.free:
            return out
        for s in self.seats:
            if s and not s.bot and not s.gone:
                amount = s.stack + (s.put if self.live() else 0)
                if amount > 0:
                    out[s.pid] = out.get(s.pid, 0) + amount
        return out

    def close(self) -> None:
        """Orderly shutdown: cancel the hand in play (bets go back) and pay everybody out."""
        if self.live():
            for s in self.seats:
                if s:
                    s.stack += s.put
                    s.put = s.bet = 0
                    s.in_hand = False
            self.street = "idle"
            self.to_act = -1
            self.pending = None
        for i, s in enumerate(self.seats):
            if s and not s.bot and not s.gone and self.cash(s):
                self.seats[i] = None
