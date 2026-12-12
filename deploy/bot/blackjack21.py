"""The blackjack table: casino blackjack run entirely by the bot.

The bot holds the only copy of the shoe and of the dealer's face-down card. A browser is sent the
cards that are face up on the table and nothing else, so a changed or scripted page cannot see
more than an honest one. Every bet and every move is checked here, and the clocks run here.

Rules: six decks, reshuffled when about a deck and a half is left. Blackjack pays 3 to 2. The
dealer draws to 16 and stands on every 17. Double down on any first two cards (also after a
split). Split cards of the same value, up to four hands; split aces get one card each and a 21
made that way is not a blackjack. Insurance (half the bet, pays 2 to 1) when the dealer shows an
ace. Surrender on the first two cards gives half the bet back. Up to five players.

There are three kinds of table:

  points  Members play the house with chips bought with Discord points. A seat costs the buy-in,
          held while the member sits. When the member leaves, the buy-in is released and the
          result of the whole visit is booked as one line: winnings as "Blackjack win" (paid
          only up to the daily limit for games), a loss as "Blackjack bet". Both are casino
          lines, so the daily limit and the weekly board count blackjack as net winnings.
  chips   Free play chips; nothing is paid in or out. Whoever opens the table may have droids
          take a couple of chairs.
  solo    One member (and two house droids) against the dealer, with free play chips. Winning a
          round pays a fixed reward through `reward`, which applies the daily limit for games.

A card is a number 0..51: rank = c >> 2 (0 = Two ... 12 = Ace), suit = c & 3.
"""

from __future__ import annotations

import random
import secrets
import time
from typing import Any, Callable

SEATS = 5
MIN_BET, MAX_BET, BET_STEP = 10, 500, 10
DECKS = 6
CUT = 78             # reshuffle before a round once fewer cards than this are left
MAX_HANDS = 4
TURN = 20.0          # seconds a player has for each decision
BET_TIME = 15.0      # seconds the bets stay open once somebody is seated
INSURE_TIME = 10.0
QUIET = 20.0         # seconds without hearing from a player's page before the seat is given up
BUST_WAIT = 45.0     # seconds a seat without chips may be kept before being stood up
LIVE = ("deal", "insure", "peek", "play", "dealer")   # a round is in play and bets are on the table
BOT_NAMES = ["Sprocket", "Vega", "Null", "Pixel"]
BOT_SEATS = [1, 3]
COLORS = ["#fbf000", "#38e8ff", "#ff9f1c", "#7cff6b", "#b388ff"]


def new_shoe() -> list[int]:
    shoe = [c for _ in range(DECKS) for c in range(52)]
    for i in range(len(shoe) - 1, 0, -1):
        j = secrets.randbelow(i + 1)
        shoe[i], shoe[j] = shoe[j], shoe[i]
    return shoe


def card_value(card: int) -> int:
    rank = card >> 2
    return 11 if rank == 12 else 10 if rank >= 8 else rank + 2


def total(cards: list[int]) -> tuple[int, bool]:
    """(best total, soft?) — soft means an ace is still counted as 11."""
    value = sum(card_value(c) for c in cards)
    aces = sum(1 for c in cards if c >> 2 == 12)
    while value > 21 and aces:
        value -= 10
        aces -= 1
    return value, aces > 0


def natural(cards: list[int]) -> bool:
    return len(cards) == 2 and total(cards)[0] == 21


class Hand:
    def __init__(self, bet: int) -> None:
        self.cards: list[int] = []
        self.bet = bet
        self.state = "play"    # play, stand, double, bust, bj, surrender
        self.split = False     # came from a split (a 21 here is not a blackjack)
        self.aces = False      # split aces: one card only
        self.result = ""       # win, lose, push, bj, surrender (set when the round is settled)
        self.pay = 0           # chips handed back for this hand, stake included


class Seat:
    def __init__(self, pid: str, name: str, bot: bool, col: str) -> None:
        self.pid = pid
        self.name = (name or "Player")[:24]
        self.bot = bot
        self.col = col
        self.avatar = ""
        self.country = ""
        self.stack = 0
        self.invested = 0      # points held for the chips (buy-in and rebuys), released on leaving
        self.pending = 0       # result of the visit still to be booked (after the buy-in is released)
        self.tries = 0
        self.wager = 0         # the bet chosen for the coming round
        self.ready = False
        self.hands: list[Hand] = []
        self.in_round = False
        self.ins = 0           # insurance stake
        self.ins_asked: bool | None = None
        self.net = 0           # what the last round won or lost
        self.last = ""
        self.gone = False      # left during a round; the hand is played out standing
        self.leaving = False
        self.missed = 0
        self.seen = 0.0
        self.bust_at = 0.0


class Blackjack21:
    def __init__(self, mode: str = "points", pay: Callable[[str, int, str, str], None] | None = None,
                 reward: Callable[[str], int] | None = None, limit: Callable[[str], int] | None = None,
                 buy: int = 10_000, shoe: Callable[[], list[int]] = new_shoe, clock: Callable[[], float] = time.time,
                 bots: bool = False) -> None:
        self.mode = mode
        self.free = mode != "points"
        self.fill = mode == "solo" or (mode == "chips" and bots)
        self.pay = pay or (lambda pid, delta, reason, kind: None)
        self.reward = reward
        self.limit = limit
        self.buy = buy
        self.new_shoe = shoe
        self.clock = clock
        self.code = ""
        self.host_name = ""
        self.seats: list[Seat | None] = [None] * SEATS
        self.shoe: list[int] = []
        self.dealer: list[int] = []
        self.hide = True
        self.phase = "idle"
        self.round = 0
        self.turn: tuple[int, int] | None = None
        self.result: dict[str, Any] | None = None
        self.events: list[dict[str, Any]] = []
        self.ev_n = 0
        self.until = 0.0       # nothing moves before this (the table is showing an animation)
        self.deadline = 0.0
        self.bot_at = 0.0
        self.hold_until = 0.0  # no round is dealt before this
        self.retry_at = 0.0
        self.draws = False

    # ----- small helpers -----
    def emit(self, kind: str, **data: Any) -> None:
        self.ev_n += 1
        self.events.append({"n": self.ev_n, "t": kind, **data})
        del self.events[:-30]

    def find(self, pid: str) -> int:
        return next((i for i, s in enumerate(self.seats) if s and s.pid == pid and not s.gone), -1)

    def humans(self) -> list[Seat]:
        return [s for s in self.seats if s and not s.bot and not s.gone]

    def bots(self) -> list[int]:
        return [i for i, s in enumerate(self.seats) if s and s.bot]

    def live(self) -> bool:
        return self.phase in LIVE

    def draw(self) -> int:
        if not self.shoe:   # cannot happen with the cut card, but a round must never stall
            self.shoe = self.new_shoe()
        return self.shoe.pop()

    # ----- seating and points -----
    def balance_bots(self) -> None:
        """Droids keep a table company. They leave room for members: a chair always stays free
        while there are fewer than five members."""
        if self.live():
            return
        humans = len(self.humans())
        want = min(2, max(0, SEATS - humans - 1)) if self.fill and humans else 0
        for i in self.bots()[want:]:
            self.seats[i] = None
        for i in BOT_SEATS + [0, 4, 2]:
            if len(self.bots()) >= want:
                break
            if not self.seats[i]:
                used_n = [s.name for s in self.seats if s]
                used_c = [s.col for s in self.seats if s]
                seat = Seat(f"bot:{i}", next((n for n in BOT_NAMES if n not in used_n), "Droid"), True,
                            next((c for c in COLORS if c not in used_c), COLORS[i]))
                seat.stack = self.buy
                self.seats[i] = seat
        for s in self.seats:
            if s and s.bot:
                s.stack = self.buy

    def sit(self, pid: str, name: str, index: int) -> str | None:
        if not pid or pid.startswith("bot:"):
            return "Sign in to sit."
        if self.find(pid) >= 0:
            return None
        if not (0 <= index < SEATS) or self.seats[index]:
            index = next((i for i in (2, 1, 3, 0, 4) if not self.seats[i]), -1)
            if index < 0 and self.bots() and not self.live():
                index = self.bots()[-1]
                self.seats[index] = None
            if index < 0:
                return "Every chair is taken until this round ends. Try again in a moment." if self.bots() else "The table is full."
        if not self.free:
            if self.limit is not None and self.limit(pid) <= 0:
                return "You've reached today's limit of points from games. The points tables open again for you within 24 hours."
            try:
                self.pay(pid, -self.buy, "Blackjack buy-in", "spend")
            except Exception:
                return f"You need {self.buy:,} points to sit at this table."
        used = [s.col for s in self.seats if s]
        seat = Seat(pid, name, False, next((c for c in COLORS if c not in used), COLORS[index]))
        seat.stack = self.buy
        seat.invested = 0 if self.free else self.buy
        seat.seen = self.clock()
        self.seats[index] = seat
        self.emit("sit", s=index)
        self.balance_bots()
        if self.phase == "idle":
            self._open_bets(self.clock())
        elif self.phase == "bet":   # whoever just sat down gets time to bet too
            self.deadline = max(self.deadline, self.clock() + 10.0)
        return None

    def rebuy(self, pid: str) -> str | None:
        i = self.find(pid)
        seat = self.seats[i] if i >= 0 else None
        if self.free or not seat or seat.stack >= MIN_BET or (self.live() and seat.in_round):
            return "You can buy in again between rounds, once your chips are gone."
        if self.limit is not None and self.limit(pid) <= 0:
            return "You've reached today's limit of points from games."
        try:
            self.pay(pid, -self.buy, "Blackjack buy-in", "spend")
        except Exception:
            return f"You need {self.buy:,} points to buy in again."
        seat.stack += self.buy
        seat.invested += self.buy
        seat.bust_at = 0.0
        seat.leaving = False
        self.emit("rebuy", s=i)
        return None

    def cash(self, seat: Seat) -> bool:
        """Turn a seat's chips back into points. True when everything was booked.

        The buy-in is released first. What the visit won or lost is then booked as one casino
        line, so the daily limit and the weekly board see blackjack as net winnings."""
        if seat.bot or self.free:
            seat.stack = seat.invested = seat.pending = 0
            return True
        try:
            if seat.invested > 0:
                self.pay(seat.pid, seat.invested, "Blackjack chips back", "refund")
                seat.pending += seat.stack - seat.invested
                seat.stack = seat.invested = 0
            elif seat.stack:
                seat.pending += seat.stack
                seat.stack = 0
            if seat.pending > 0:
                self.pay(seat.pid, seat.pending, "Blackjack win", "earn")       # paid only up to the daily limit
            elif seat.pending < 0:
                self.pay(seat.pid, seat.pending, "Blackjack bet", "spend")      # what the visit lost
            seat.pending = 0
            return True
        except Exception:
            seat.tries += 1
            if seat.tries >= 6 and seat.invested == 0 and seat.pending:
                print(f"blackjack: could not book {seat.pending} for {seat.pid}")
                seat.pending = 0
                return True
            return False   # the points service did not answer: tried again shortly

    def leave(self, pid: str) -> str | None:
        i = self.find(pid)
        if i < 0:
            return None
        seat = self.seats[i]
        if self.live() and seat.in_round:
            # the cards are on the table: the hand is played out standing, then the chips are paid
            seat.gone = seat.leaving = True
            seat.ins_asked = False if seat.ins_asked is None else seat.ins_asked
            if self.phase == "play" and self.turn and self.turn[0] == i:
                self._auto(i)
            return None
        if not self.cash(seat):
            seat.leaving = True
            return "Your chips are being paid out. Give it a moment."
        self.seats[i] = None
        self.balance_bots()
        return None

    # ----- betting -----
    def _open_bets(self, now: float) -> None:
        self.phase = "bet"
        self.dealer = []
        self.hide = True
        self.turn = None
        self.result = None
        self.deadline = now + BET_TIME
        for s in self.seats:
            if s:
                s.hands = []
                s.wager = 0
                s.ready = False
                s.in_round = False
                s.ins = 0
                s.ins_asked = None
                s.last = ""
        self.emit("bets")

    def bet(self, pid: str, amount: Any) -> str | None:
        i = self.find(pid)
        seat = self.seats[i] if i >= 0 else None
        if not seat:
            return "Take a seat first."
        if self.phase != "bet":
            return "Bets are closed. Wait for the next round."
        if isinstance(amount, bool) or not isinstance(amount, (int, float, str)):
            return "That is not a bet."
        try:
            amount = int(amount)
        except (TypeError, ValueError):
            return "That is not a bet."
        if amount % BET_STEP or not (MIN_BET <= amount <= MAX_BET):
            return f"Bets are {MIN_BET} to {MAX_BET}, in steps of {BET_STEP}."
        if amount > seat.stack:
            return "You do not have the chips for that bet."
        seat.wager = amount
        seat.ready = True
        seat.missed = 0
        seat.leaving = False
        self.emit("bet", s=i, a=amount)
        return None

    def _start_round(self, now: float) -> bool:
        for s in self.seats:
            if s and s.bot:
                s.wager = random.choice([20, 50, 50, 100])
                s.ready = True
        players = [i for i, s in enumerate(self.seats) if s and s.ready and not s.leaving and not s.gone and MIN_BET <= s.wager <= s.stack]
        if not any(not self.seats[i].bot for i in players):
            return False
        if len(self.shoe) < CUT:
            self.shoe = self.new_shoe()
            self.emit("shuffle")
        self.round += 1
        self.dealer = []
        self.hide = True
        self.result = None
        for i in players:
            s = self.seats[i]
            s.stack -= s.wager
            s.hands = [Hand(s.wager)]
            s.in_round = True
            s.ins = 0
            s.ins_asked = None
            s.net = 0
            s.last = ""
        for _ in range(2):
            for i in players:
                self.seats[i].hands[0].cards.append(self.draw())
            self.dealer.append(self.draw())
        for i in players:
            hand = self.seats[i].hands[0]
            if natural(hand.cards):
                hand.state = "bj"
        self.phase = "deal"
        self.turn = None
        self.until = now + 0.28 * (2 * len(players) + 2) + 0.7
        self.emit("deal", seats=players)
        return True

    def _after_deal(self, now: float) -> None:
        up = self.dealer[0]
        if up >> 2 == 12:
            self.phase = "insure"
            self.deadline = now + INSURE_TIME
            for s in self.seats:
                if s and s.in_round and (s.bot or s.gone or s.leaving or s.stack < s.hands[0].bet // 2):
                    s.ins_asked = False
            self.emit("insurance")
        elif card_value(up) == 10:
            self._peek(now)
        else:
            self._begin_play(now)

    def insure(self, pid: str, yes: Any) -> str | None:
        i = self.find(pid)
        seat = self.seats[i] if i >= 0 else None
        if self.phase != "insure" or not seat or not seat.in_round or seat.ins_asked is not None:
            return "Insurance is not on offer right now."
        if yes is True:
            cost = seat.hands[0].bet // 2
            if cost > seat.stack:
                return "You do not have the chips for insurance."
            seat.stack -= cost
            seat.ins = cost
            self.emit("insure", s=i, a=cost)
        seat.ins_asked = yes is True
        seat.missed = 0
        return None

    def _peek(self, now: float) -> None:
        self.phase = "peek"
        self.until = now + 1.1
        self.emit("peek")

    # ----- the players' turns -----
    def _begin_play(self, now: float) -> None:
        self.phase = "play"
        self.turn = None
        self._advance(now)

    def _advance(self, now: float) -> None:
        """Move to the first hand that still has a decision to make, or on to the dealer.
        Hands are played in seat order and a finished hand never reopens, so the first open
        hand is always the right one (a split puts its second hand straight after the first)."""
        for i, s in enumerate(self.seats):
            if not s or not s.in_round:
                continue
            for h, hand in enumerate(s.hands):
                if hand.state == "play":
                    self._turn(now, i, h)
                    return
        self.turn = None
        self._dealer_start(now)

    def _turn(self, now: float, i: int, h: int) -> None:
        self.turn = (i, h)
        start = max(now, self.until)
        self.deadline = start + TURN
        self.bot_at = start + 0.6 + random.random() * 0.7

    def legal(self) -> dict[str, bool] | None:
        if self.phase != "play" or not self.turn:
            return None
        s = self.seats[self.turn[0]]
        hand = s.hands[self.turn[1]]
        two = len(hand.cards) == 2
        return {
            "hit": True, "stand": True,
            "double": two and s.stack >= hand.bet,
            "split": two and card_value(hand.cards[0]) == card_value(hand.cards[1]) and len(s.hands) < MAX_HANDS and s.stack >= hand.bet and not hand.aces,
            "surrender": two and len(s.hands) == 1 and not hand.split,
        }

    def act(self, pid: str, kind: str) -> str | None:
        i = self.find(pid)
        if self.phase != "play" or not self.turn or i != self.turn[0]:
            return "It is not your turn."
        note = self._move(i, kind)
        if note is None:
            self.seats[i].missed = 0
        return note

    def _move(self, i: int, kind: str) -> str | None:
        now = self.clock()
        s = self.seats[i]
        h = self.turn[1]
        hand = s.hands[h]
        rules = self.legal()
        if kind not in ("hit", "stand", "double", "split", "surrender") or not rules[kind]:
            return "You cannot do that with this hand."
        s.last = kind
        if kind == "hit":
            card = self.draw()
            hand.cards.append(card)
            value = total(hand.cards)[0]
            self.emit("hit", s=i, h=h, c=card)
            if value > 21:
                hand.state = "bust"
                self.emit("bust", s=i, h=h)
            elif value == 21:
                hand.state = "stand"
        elif kind == "stand":
            hand.state = "stand"
            self.emit("stand", s=i, h=h)
        elif kind == "double":
            s.stack -= hand.bet
            hand.bet *= 2
            card = self.draw()
            hand.cards.append(card)
            hand.state = "bust" if total(hand.cards)[0] > 21 else "double"
            self.emit("double", s=i, h=h, c=card)
            if hand.state == "bust":
                self.emit("bust", s=i, h=h)
        elif kind == "split":
            s.stack -= hand.bet
            other = Hand(hand.bet)
            other.cards = [hand.cards.pop()]
            aces = hand.cards[0] >> 2 == 12
            for part in (hand, other):
                part.split = True
                part.aces = aces
                part.cards.append(self.draw())
                if aces or total(part.cards)[0] == 21:
                    part.state = "stand"
            s.hands.insert(h + 1, other)
            self.emit("split", s=i, h=h)
        else:
            hand.state = "surrender"
            self.emit("surrender", s=i, h=h)
        self.until = now + 0.5
        if hand.state == "play":
            self._turn(now, i, h)
        else:
            self._advance(now)
        return None

    def _auto(self, i: int) -> None:
        """Stand every open hand of a seat that is away or out of time."""
        while self.phase == "play" and self.turn and self.turn[0] == i:
            self._move(i, "stand")

    def _bot_move(self, i: int) -> str:
        s = self.seats[i]
        hand = s.hands[self.turn[1]]
        rules = self.legal()
        value, soft = total(hand.cards)
        up = card_value(self.dealer[0])
        if rules["split"] and hand.cards[0] >> 2 in (12, 6):   # aces and eights
            return "split"
        if rules["double"] and not soft and value in (10, 11) and up < 10:
            return "double"
        if soft:
            return "hit" if value <= 17 or (value == 18 and up >= 9) else "stand"
        if value <= 11:
            return "hit"
        if value <= 16:
            return "hit" if up >= 7 else "stand"
        return "stand"

    # ----- the dealer and the payout -----
    def _dealer_start(self, now: float) -> None:
        self.phase = "dealer"
        self.hide = False
        self.draws = any(h.state in ("stand", "double") for s in self.seats if s and s.in_round for h in s.hands)
        self.until = max(now, self.until) + 1.0
        self.emit("reveal", c=self.dealer[1])

    def _settle(self, now: float) -> None:
        self.hide = False
        house, _soft = total(self.dealer)
        house_bj = natural(self.dealer)
        rows = []
        for i, s in enumerate(self.seats):
            if not s or not s.in_round:
                continue
            staked = s.ins
            back = s.ins * 3 if house_bj else 0
            hands = []
            for hand in s.hands:
                staked += hand.bet
                value = total(hand.cards)[0]
                if hand.state == "surrender":
                    hand.result, hand.pay = "surrender", hand.bet // 2
                elif hand.state == "bust":
                    hand.result, hand.pay = "lose", 0
                elif house_bj:
                    hand.result, hand.pay = ("push", hand.bet) if hand.state == "bj" else ("lose", 0)
                elif hand.state == "bj":
                    hand.result, hand.pay = "bj", hand.bet + hand.bet * 3 // 2
                elif house > 21 or value > house:
                    hand.result, hand.pay = "win", hand.bet * 2
                elif value == house:
                    hand.result, hand.pay = "push", hand.bet
                else:
                    hand.result, hand.pay = "lose", 0
                back += hand.pay
                hands.append({"r": hand.result, "pay": hand.pay})
            s.stack += back
            s.net = back - staked
            rows.append({"s": i, "net": s.net, "hands": hands, "ins": s.ins})
        self.result = {"dealer": house, "bj": house_bj, "bust": house > 21, "seats": rows}
        self.phase = "done"
        self.turn = None
        self.emit("result", r=self.result)
        if self.free and self.reward:
            for row in rows:
                s = self.seats[row["s"]]
                if not s.bot and not s.gone and row["net"] > 0:
                    try:
                        paid = int(self.reward(s.pid) or 0)
                    except Exception:
                        paid = 0
                    self.emit("reward", s=row["s"], a=paid)
        self.until = now + 4.6 + 0.5 * max(0, max((len(self.seats[r["s"]].hands) for r in rows), default=1) - 1)

    def _after_round(self, now: float) -> None:
        for i, s in enumerate(self.seats):
            if not s:
                continue
            s.in_round = False
            if s.bot:
                continue
            if s.gone or s.leaving:
                if self.cash(s):
                    self.seats[i] = None
                else:
                    s.leaving = True
            elif s.stack < MIN_BET:
                if self.free:
                    s.stack = self.buy          # play chips are topped up for free
                    self.emit("rebuy", s=i)
                elif not s.bust_at:
                    s.bust_at = now
        self.balance_bots()
        if self.humans():
            self._open_bets(now)
        else:
            self.phase = "idle"
            self.dealer = []
            self.result = None

    # ----- the clock: deals, waits for players, plays the droids and the dealer -----
    def tick(self, now: float | None = None) -> None:
        now = self.clock() if now is None else now
        for i, s in enumerate(self.seats):
            if not s or s.bot:
                continue
            if not s.gone and now - s.seen > QUIET:
                s.leaving = True
            if self.live() and s.in_round:
                continue
            if s.gone or s.leaving or (s.stack < MIN_BET and s.bust_at and now - s.bust_at > BUST_WAIT):
                if now >= self.retry_at:
                    if self.cash(s):
                        self.seats[i] = None
                        self.balance_bots()
                    else:
                        self.retry_at = now + 5
        if self.phase == "idle":
            if any(s.stack >= MIN_BET for s in self.humans()):
                self._open_bets(now)
            return
        if self.phase == "bet":
            if not self.humans():
                self.phase = "idle"
                self.balance_bots()
                return
            able = [s for s in self.humans() if not s.leaving and s.stack >= MIN_BET]
            ready = [s for s in able if s.ready]
            if ready and (len(ready) == len(able) or now >= self.deadline) and now >= self.hold_until:
                if not self._start_round(now):
                    self.deadline = now + BET_TIME
            elif now >= self.deadline:
                self.deadline = now + BET_TIME
            return
        if self.phase == "deal":
            if now >= self.until:
                self._after_deal(now)
            return
        if self.phase == "insure":
            asked = [s for s in self.seats if s and s.in_round]
            if all(s.ins_asked is not None for s in asked) or now >= self.deadline:
                for s in asked:
                    if s.ins_asked is None:
                        s.ins_asked = False
                self._peek(now)
            return
        if self.phase == "peek":
            if now >= self.until:
                if natural(self.dealer):
                    self.emit("reveal", c=self.dealer[1])
                    self._settle(now)
                else:
                    self._begin_play(now)
            return
        if self.phase == "play":
            if not self.turn:
                self._advance(now)
                return
            i = self.turn[0]
            s = self.seats[i]
            if s.bot:
                if now >= self.bot_at:
                    if self._move(i, self._bot_move(i)):
                        self._move(i, "stand")
            elif s.gone or s.leaving:
                self._auto(i)
            elif now >= self.deadline + 0.6:
                # out of time: the hand stands. Twice in a row gives up the seat.
                s.missed += 1
                if s.missed >= 2:
                    s.leaving = True
                self._auto(i)
            return
        if self.phase == "dealer":
            if now < self.until:
                return
            if self.draws and total(self.dealer)[0] < 17:
                card = self.draw()
                self.dealer.append(card)
                self.emit("dcard", c=card)
                self.until = now + 0.85
            else:
                self._settle(now)
            return
        if self.phase == "done" and now >= self.until:
            self._after_round(now)

    def touch(self, pid: str) -> None:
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
            if not s or (s.gone and not s.in_round):
                seats.append(None)
                continue
            hands = []
            for hand in s.hands:
                value, soft = total(hand.cards)
                hands.append({"cards": list(hand.cards), "bet": hand.bet, "state": hand.state, "total": value, "soft": soft and value <= 21,
                              "result": hand.result, "pay": hand.pay})
            seats.append({
                "id": f"s{i}", "name": s.name, "bot": s.bot, "col": s.col, "av": "" if s.bot else s.avatar,
                "stack": s.stack, "wager": s.wager if self.phase == "bet" else 0, "ready": s.ready, "inRound": s.in_round,
                "out": s.leaving or s.gone, "last": s.last, "ins": s.ins, "net": s.net if self.phase == "done" and s.in_round else 0, "hands": hands,
            })
        mine = self.seats[you] if you >= 0 else None
        shown = [self.dealer[0], -1] if self.hide and len(self.dealer) == 2 else list(self.dealer)
        if self.phase == "play" and self.turn:
            left = self.deadline - now
        elif self.phase in ("bet", "insure"):
            left = self.deadline - now
        else:
            left = 0.0
        my_turn = self.phase == "play" and self.turn is not None and self.turn[0] == you
        view = {
            "ok": True, "server": True, "game": "blackjack", "mode": self.mode, "code": self.code, "round": self.round, "phase": self.phase,
            "min": MIN_BET, "max": MAX_BET, "step": BET_STEP, "buy": self.buy,
            "dealer": shown, "dealerTotal": total([c for c in shown if c >= 0])[0] if shown else 0,
            "turn": list(self.turn) if self.turn and self.phase == "play" else None,
            "left": int(max(0.0, left) * 1000),
            "turnMs": int((TURN if self.phase == "play" else INSURE_TIME if self.phase == "insure" else BET_TIME) * 1000),
            "L": self.legal() if my_turn else None,
            "ask": bool(mine and self.phase == "insure" and mine.in_round and mine.ins_asked is None),
            "seats": seats, "ev": self.events[-16:], "result": self.result if self.phase == "done" else None,
            "you": you, "droids": self.fill,
        }
        if mine and not self.free and self.limit is not None:
            view["limit"] = max(0, int(self.limit(pid)))
        return view

    def listing(self) -> dict[str, Any] | None:
        """How this table appears in the list of open tables, or None when nobody can join it."""
        humans = self.humans()
        if self.mode == "solo" or not humans or len(humans) >= SEATS:
            return None
        return {"code": self.code, "mode": self.mode, "host": self.host_name or humans[0].name, "players": len(humans),
                "max": SEATS, "droids": self.fill, "buy": 0 if self.free else self.buy, "bets": f"{MIN_BET}-{MAX_BET}"}

    def held(self) -> dict[str, int]:
        """Points to give back if the bot stops right now: every member's chips, the bets of a
        round in play, and a result that was not booked yet."""
        out: dict[str, int] = {}
        if self.free:
            return out
        for s in self.seats:
            if s and not s.bot:
                amount = s.stack + max(0, s.pending)
                if self.live() and s.in_round:
                    amount += s.ins + sum(h.bet for h in s.hands)
                if amount > 0:
                    out[s.pid] = out.get(s.pid, 0) + amount
        return out

    def close(self) -> None:
        """Orderly shutdown: a round in play is cancelled (bets go back) and everybody is paid out."""
        if self.live():
            for s in self.seats:
                if s and s.in_round:
                    s.stack += s.ins + sum(h.bet for h in s.hands)
                    s.hands = []
                    s.ins = 0
                    s.in_round = False
            self.phase = "idle"
            self.turn = None
            self.dealer = []
        for i, s in enumerate(self.seats):
            if s and not s.bot and self.cash(s):
                self.seats[i] = None
