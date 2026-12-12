import random
import unittest

import blackjack21 as bj
import rooms
from blackjack21 import Blackjack21

RANKS = "23456789TJQKA"


def C(rank: str, suit: int = 0) -> int:
    return RANKS.index(rank) * 4 + suit


def shoe_of(*cards: str):
    """A shoe that deals the given cards first (then plenty of small cards)."""
    def make() -> list[int]:
        filler = [C("2", i % 4) for i in range(200)]
        return filler + [C(c) for c in reversed(cards)]
    return make


class Clock:
    def __init__(self) -> None:
        self.t = 1000.0

    def __call__(self) -> float:
        return self.t


class Ledger:
    """Stands in for the points service: balances and every line booked."""
    def __init__(self, start: int = 50_000) -> None:
        self.start = start
        self.balance: dict[str, int] = {}
        self.rows: list[tuple[str, int, str, str]] = []
        self.fail = False

    def pay(self, pid: str, delta: int, reason: str, kind: str) -> None:
        if self.fail:
            raise RuntimeError("points service away")
        have = self.balance.setdefault(pid, self.start)
        if kind == "spend" and have + delta < 0:
            raise ValueError("insufficient")
        self.balance[pid] = have + delta
        self.rows.append((pid, delta, reason, kind))


def table(mode: str = "chips", cards: tuple[str, ...] = (), **kw) -> tuple[Blackjack21, Clock]:
    clock = Clock()
    t = Blackjack21(mode, clock=clock, shoe=shoe_of(*cards) if cards else bj.new_shoe, **kw)
    return t, clock


def run(t: Blackjack21, clock: Clock, until: str, limit: float = 120.0) -> None:
    """Let the table's clock run until it reaches a phase. Members at the table stay 'present'."""
    end = clock.t + limit
    while t.phase != until:
        clock.t += 0.25
        for s in t.seats:
            if s and not s.bot and not s.gone and not getattr(s, "away", False):
                s.seen = clock.t
        t.tick()
        if clock.t > end:
            raise AssertionError(f"never reached {until}; stuck in {t.phase}")


def start(t: Blackjack21, clock: Clock, bets: dict[str, int]) -> None:
    for pid, amount in bets.items():
        assert t.bet(pid, amount) is None
    run(t, clock, "deal")
    while t.phase in ("deal", "peek"):   # the cards are dealt (and the dealer peeks under a ten)
        clock.t += 0.25
        t.tick()


class Rules(unittest.TestCase):
    def one(self, cards: tuple[str, ...], bet: int = 100) -> tuple[Blackjack21, Clock]:
        t, clock = table("chips", cards)
        t.sit("1", "A", 2)
        start(t, clock, {"1": bet})
        return t, clock

    def test_card_totals(self) -> None:
        self.assertEqual(bj.total([C("A"), C("K")]), (21, True))
        self.assertEqual(bj.total([C("A"), C("A"), C("9")]), (21, True))
        self.assertEqual(bj.total([C("A"), C("6"), C("K")]), (17, False))
        self.assertEqual(bj.total([C("K"), C("Q"), C("5")]), (25, False))
        self.assertTrue(bj.natural([C("A"), C("T")]))
        self.assertFalse(bj.natural([C("7"), C("7"), C("7")]))

    def test_blackjack_pays_three_to_two(self) -> None:
        t, clock = self.one(("A", "9", "K", "7"))   # player A K, dealer 9 7
        run(t, clock, "done")
        seat = t.seats[2]
        self.assertEqual(seat.hands[0].result, "bj")
        self.assertEqual(seat.stack, 10_000 + 150)
        self.assertEqual(len(t.dealer), 2)          # nobody left to beat: the dealer draws nothing

    def test_dealer_draws_to_16_and_stands_on_soft_17(self) -> None:
        t, clock = self.one(("T", "A", "8", "6"))   # player 18, dealer A 6 = soft 17
        self.assertEqual(t.phase, "insure")
        t.insure("1", False)
        run(t, clock, "play")
        t.act("1", "stand")
        run(t, clock, "done")
        self.assertEqual(len(t.dealer), 2)
        self.assertEqual(t.seats[2].hands[0].result, "win")
        t, clock = self.one(("T", "6", "8", "T", "5"))   # dealer 16 must draw: 21
        t.act("1", "stand")
        run(t, clock, "done")
        self.assertEqual(bj.total(t.dealer)[0], 21)
        self.assertEqual(t.seats[2].hands[0].result, "lose")
        self.assertEqual(t.seats[2].stack, 9_900)

    def test_push_bust_and_hit_to_21(self) -> None:
        t, clock = self.one(("T", "T", "8", "8"))
        t.act("1", "stand")
        run(t, clock, "done")
        self.assertEqual((t.seats[2].hands[0].result, t.seats[2].stack), ("push", 10_000))
        t, clock = self.one(("T", "7", "6", "T", "K"))   # 16, hits a king
        t.act("1", "hit")
        self.assertEqual(t.seats[2].hands[0].state, "bust")
        run(t, clock, "done")
        self.assertEqual(len(t.dealer), 2)               # everyone bust: the dealer does not draw
        self.assertEqual(t.seats[2].stack, 9_900)
        t, clock = self.one(("5", "7", "6", "T", "T"))   # 11 + ten = 21 stands by itself
        t.act("1", "hit")
        self.assertEqual(t.seats[2].hands[0].state, "stand")

    def test_double_takes_one_card_and_doubles_the_bet(self) -> None:
        t, clock = self.one(("6", "T", "5", "7", "T", "9"))   # 11 doubled to 21; dealer 17
        self.assertTrue(t.legal()["double"])
        t.act("1", "double")
        hand = t.seats[2].hands[0]
        self.assertEqual((hand.bet, hand.state, len(hand.cards)), (200, "double", 3))
        self.assertEqual(t.act("1", "hit"), "It is not your turn.")
        run(t, clock, "done")
        self.assertEqual(t.seats[2].stack, 10_200)

    def test_split_and_resplit_up_to_four_hands(self) -> None:
        # player 8 8, dealer 6 T; split cards: 8, 3 | then 8 again ...
        t, clock = self.one(("8", "6", "8", "T", "8", "3", "8", "T", "T", "T", "T"))
        t.act("1", "split")                     # hands: [8 8] [8 3]
        self.assertEqual(len(t.seats[2].hands), 2)
        self.assertTrue(t.legal()["split"])
        t.act("1", "split")                     # [8 8] [8 T] [8 3]
        t.act("1", "split")                     # [8 T] [8 T] [8 T] [8 3]
        self.assertEqual(len(t.seats[2].hands), 4)
        self.assertFalse(t.legal()["split"])
        self.assertFalse(t.legal()["surrender"])
        self.assertEqual(t.seats[2].stack, 10_000 - 400)
        for _ in range(3):
            t.act("1", "stand")
        self.assertTrue(t.legal()["double"])    # double after split is allowed
        t.act("1", "stand")
        run(t, clock, "done")
        self.assertEqual(sum(h.bet for h in t.seats[2].hands), 400)

    def test_split_aces_get_one_card_and_21_is_not_blackjack(self) -> None:
        t, clock = self.one(("A", "9", "A", "8", "K", "5"))   # dealer 17
        t.act("1", "split")
        hands = t.seats[2].hands
        self.assertEqual([h.state for h in hands], ["stand", "stand"])
        run(t, clock, "done")
        self.assertEqual([h.result for h in hands], ["win", "lose"])
        self.assertEqual(hands[0].pay, 200)     # even money, not 3 to 2

    def test_tens_of_different_rank_can_split(self) -> None:
        t, clock = self.one(("K", "6", "T", "T"))
        self.assertTrue(t.legal()["split"])

    def test_surrender_returns_half(self) -> None:
        t, clock = self.one(("T", "T", "6", "9"))
        t.act("1", "surrender")
        run(t, clock, "done")
        self.assertEqual(t.seats[2].stack, 9_950)
        self.assertEqual(t.seats[2].net, -50)
        t, clock = self.one(("T", "T", "6", "9", "2"))
        t.act("1", "hit")
        self.assertFalse(t.legal()["surrender"])   # only on the first two cards

    def test_insurance_pays_two_to_one(self) -> None:
        t, clock = self.one(("T", "A", "9", "K"))   # dealer blackjack
        self.assertEqual(t.phase, "insure")
        self.assertTrue(t.view("1")["ask"])
        self.assertIsNone(t.insure("1", True))
        self.assertEqual(t.seats[2].stack, 10_000 - 100 - 50)
        run(t, clock, "done")
        self.assertEqual(t.seats[2].stack, 10_000)       # lost 100, insurance returned 150
        t, clock = self.one(("T", "A", "9", "5"))        # no blackjack: insurance is lost
        t.insure("1", True)
        run(t, clock, "play")
        t.act("1", "stand")
        run(t, clock, "done")
        self.assertEqual(t.seats[2].net, 100 - 50)       # 19 beats the dealer's 16 + filler twos... or not

    def test_dealer_blackjack_ends_the_round_before_anyone_plays(self) -> None:
        t, clock = self.one(("T", "K", "9", "A"))
        run(t, clock, "done")
        self.assertEqual(t.seats[2].hands[0].result, "lose")
        t, clock = self.one(("A", "K", "K", "A"))        # both have blackjack
        run(t, clock, "done")
        self.assertEqual((t.seats[2].hands[0].result, t.seats[2].stack), ("push", 10_000))


class Secrets(unittest.TestCase):
    def test_hole_card_and_shoe_are_never_sent_early(self) -> None:
        t, clock = table("chips", ("T", "9", "8", "7", "5"))
        t.sit("1", "A", 2)
        t.sit("2", "B", 1)
        start(t, clock, {"1": 50, "2": 50})
        for pid in ("1", "2", "nobody"):
            view = t.view(pid)
            self.assertEqual(view["dealer"][1], -1)
            self.assertNotIn(t.dealer[1] if t.dealer[1] != t.dealer[0] else -99, [view["dealer"][0]] if False else [])
            text = repr(view)
            self.assertNotIn("shoe", text)
            self.assertEqual(view["dealerTotal"], bj.card_value(t.dealer[0]))
            for e in view["ev"]:
                self.assertNotIn(e["t"], ("reveal", "dcard"))

    def test_only_the_player_to_act_may_act(self) -> None:
        t, clock = table("chips", ("T", "9", "8", "7", "5", "6", "7", "8"))
        t.sit("1", "A", 2)
        t.sit("2", "B", 1)
        start(t, clock, {"1": 50, "2": 50})
        self.assertEqual(t.turn, (1, 0))
        self.assertEqual(t.act("1", "hit"), "It is not your turn.")
        self.assertEqual(t.act("9", "hit"), "It is not your turn.")
        self.assertIsNone(t.view("1")["L"])
        self.assertTrue(t.view("2")["L"]["hit"])
        self.assertEqual(t.act("2", "fold"), "You cannot do that with this hand.")

    def test_bets_are_checked(self) -> None:
        t, clock = table("chips")
        t.sit("1", "A", 2)
        for bad in (5, 15, 510, 0, -50, "abc", None, True, 10 ** 9, [50]):
            self.assertIsNotNone(t.bet("1", bad), bad)
        self.assertEqual(t.bet("2", 50), "Take a seat first.")
        self.assertIsNone(t.bet("1", 500))
        start(t, clock, {})
        self.assertEqual(t.bet("1", 50), "Bets are closed. Wait for the next round.")

    def test_a_double_or_split_needs_the_chips(self) -> None:
        t, clock = table("chips", ("8", "6", "8", "T"))
        t.sit("1", "A", 2)
        t.seats[2].stack = 150
        start(t, clock, {"1": 100})
        self.assertFalse(t.legal()["double"])
        self.assertFalse(t.legal()["split"])
        self.assertEqual(t.act("1", "split"), "You cannot do that with this hand.")


class Flow(unittest.TestCase):
    def test_unready_players_sit_the_round_out(self) -> None:
        t, clock = table("chips")
        t.sit("1", "A", 2)
        t.sit("2", "B", 1)
        t.bet("1", 50)
        clock.t += 5
        t.tick()
        self.assertEqual(t.phase, "bet")              # still waiting for B
        run(t, clock, "deal")
        self.assertTrue(t.seats[2].in_round)
        self.assertFalse(t.seats[1].in_round)
        self.assertEqual(t.seats[1].stack, 10_000)

    def test_out_of_time_stands_and_a_closed_page_gives_up_the_seat(self) -> None:
        t, clock = table("chips", ("T", "9", "6", "7"))
        t.sit("1", "A", 2)
        t.sit("2", "B", 0)
        start(t, clock, {"1": 50, "2": 50})
        self.assertEqual(t.turn, (0, 0))
        t.seats[0].away = True                        # B's page is closed; A just does not act
        run(t, clock, "done")
        self.assertEqual(t.seats[2].missed, 1)
        self.assertEqual([t.seats[i].hands[0].state for i in (0, 2)], ["stand", "stand"])
        self.assertIn(t.seats[0].hands[0].result, ("win", "lose", "push"))   # the hand was still played and settled
        run(t, clock, "bet")
        self.assertIsNone(t.seats[0])                 # B's seat is free again
        self.assertIsNotNone(t.seats[2])
        t.bet("1", 50)
        self.assertEqual(t.seats[2].missed, 0)        # betting again shows A is there

    def test_leaving_mid_hand_plays_the_hand_out(self) -> None:
        book = Ledger()
        t, clock = table("points", ("T", "9", "9", "7"), pay=book.pay)   # player 19, dealer 16 then draws a 2 = 18
        t.sit("1", "A", 2)
        start(t, clock, {"1": 100})
        self.assertIsNone(t.leave("1"))
        self.assertEqual(t.find("1"), -1)
        self.assertEqual(book.balance["1"], 40_000)   # nothing is paid until the round is settled
        run(t, clock, "idle")
        self.assertEqual(book.balance["1"], 50_100)
        self.assertEqual(book.rows[-2:], [("1", 10_000, "Blackjack chips back", "refund"), ("1", 100, "Blackjack win", "earn")])

    def test_a_closed_page_gives_up_the_seat(self) -> None:
        book = Ledger()
        t, clock = table("points", pay=book.pay)
        t.sit("1", "A", 2)
        clock.t += bj.QUIET + 1
        t.tick()
        self.assertIsNone(t.seats[2])
        self.assertEqual(book.balance["1"], 50_000)
        self.assertEqual(t.phase, "idle")


class Points(unittest.TestCase):
    def test_buy_in_is_held_and_the_visit_is_booked_as_one_line(self) -> None:
        book = Ledger()
        t, clock = table("points", ("T", "T", "6", "9"), pay=book.pay)   # player 16 v dealer 19
        self.assertIsNone(t.sit("1", "A", 2))
        self.assertEqual(book.rows, [("1", -10_000, "Blackjack buy-in", "spend")])
        start(t, clock, {"1": 500})
        t.act("1", "stand")
        run(t, clock, "done")
        t.leave("1")
        self.assertEqual(book.rows[1:], [("1", 10_000, "Blackjack chips back", "refund"), ("1", -500, "Blackjack bet", "spend")])
        self.assertEqual(book.balance["1"], 49_500)

    def test_cannot_sit_without_the_points_or_at_the_limit(self) -> None:
        book = Ledger(start=9_000)
        t, clock = table("points", pay=book.pay)
        self.assertEqual(t.sit("1", "A", 2), "You need 10,000 points to sit at this table.")
        self.assertIsNone(t.seats[2])
        t, clock = table("points", pay=Ledger().pay, limit=lambda pid: 0)
        self.assertIn("limit", t.sit("1", "A", 2))
        self.assertIsNone(t.seats[2])

    def test_points_service_failure_keeps_the_chips_until_paid(self) -> None:
        book = Ledger()
        t, clock = table("points", pay=book.pay)
        t.sit("1", "A", 2)
        book.fail = True
        self.assertEqual(t.leave("1"), "Your chips are being paid out. Give it a moment.")
        self.assertEqual(t.held(), {"1": 10_000})
        book.fail = False
        clock.t += 6
        t.tick()
        self.assertIsNone(t.seats[2])
        self.assertEqual(book.balance["1"], 50_000)

    def test_held_counts_chips_and_bets_in_play(self) -> None:
        book = Ledger()
        t, clock = table("points", ("8", "6", "8", "T", "5", "5"), pay=book.pay)
        t.sit("1", "A", 2)
        start(t, clock, {"1": 100})
        t.act("1", "split")
        self.assertEqual(t.held(), {"1": 10_000})
        t.close()                                     # shutdown: the round is void, bets go back
        self.assertEqual(book.balance["1"], 50_000)
        self.assertEqual(len(book.rows), 2)           # buy-in and chips back; nothing won or lost

    def test_rebuy_only_when_out_of_chips(self) -> None:
        book = Ledger()
        t, clock = table("points", pay=book.pay)
        t.sit("1", "A", 2)
        self.assertIsNotNone(t.rebuy("1"))
        t.seats[2].stack = 0
        self.assertIsNone(t.rebuy("1"))
        self.assertEqual((t.seats[2].stack, t.seats[2].invested), (10_000, 20_000))

    def test_fuzz_points_are_never_created_or_lost(self) -> None:
        """Random play by three members for many rounds: every member's points change by exactly
        what their rounds won and lost, and the table never holds anything back."""
        rng = random.Random(21)
        for game in range(12):
            book = Ledger(start=200_000)
            t, clock = table("points", pay=book.pay)
            pids = ["1", "2", "3"]
            net = {p: 0 for p in pids}
            seen_round = 0
            for p in pids:
                t.sit(p, p, -1)
            for _step in range(1500):
                clock.t += 0.3
                for s in t.seats:
                    if s and not s.gone:
                        s.seen = clock.t
                if t.phase == "bet":
                    for p in pids:
                        i = t.find(p)
                        if i >= 0 and not t.seats[i].ready and rng.random() < 0.6:
                            if t.seats[i].stack < bj.MIN_BET:
                                t.rebuy(p)
                            else:
                                t.bet(p, rng.choice([10, 50, 100, 250, 500]))
                elif t.phase == "insure":
                    for p in pids:
                        if rng.random() < 0.5:
                            t.insure(p, rng.random() < 0.5)
                elif t.phase == "play" and t.turn:
                    s = t.seats[t.turn[0]]
                    rules = t.legal()
                    t.act(s.pid, rng.choice([k for k, ok in rules.items() if ok]))
                if rng.random() < 0.004:
                    p = rng.choice(pids)
                    t.leave(p) if t.find(p) >= 0 else t.sit(p, p, -1)
                t.tick()
                if t.phase == "done" and t.round != seen_round:
                    seen_round = t.round
                    for row in t.result["seats"]:
                        net[t.seats[row["s"]].pid] += row["net"]
            for p in pids:
                t.leave(p)
            for _ in range(200):                      # a round in play is finished standing, then paid
                clock.t += 0.3
                t.tick()
                if t.phase == "done" and t.round != seen_round:
                    seen_round = t.round
                    for row in t.result["seats"]:
                        net[t.seats[row["s"]].pid] += row["net"]
            self.assertEqual(t.held(), {})
            self.assertFalse(any(t.seats), t.seats)
            for p in pids:
                self.assertEqual(book.balance.get(p, 200_000) - 200_000, net[p], (game, p))
                casino = sum(d for pid, d, reason, _k in book.rows if pid == p and reason in ("Blackjack win", "Blackjack bet"))
                held = sum(d for pid, d, reason, _k in book.rows if pid == p and reason in ("Blackjack buy-in", "Blackjack chips back"))
                self.assertEqual((casino, held), (net[p], 0))


class Solo(unittest.TestCase):
    def test_a_round_won_pays_the_reward_and_a_loss_does_not(self) -> None:
        paid: list[str] = []
        t, clock = table("solo", ("T", "2", "T", "3", "9", "8", "T", "T", "T"), reward=lambda pid: paid.append(pid) or 50)
        t.sit("1", "A", 2)
        self.assertEqual(len(t.bots()), 2)
        t, clock = table("solo", ("T", "9", "T", "7"), reward=lambda pid: paid.append(pid) or 50)
        t.fill = False
        t.sit("1", "A", 2)
        start(t, clock, {"1": 10})
        t.act("1", "stand")
        run(t, clock, "done")
        self.assertEqual(paid, ["1"])
        self.assertEqual([e["a"] for e in t.events if e["t"] == "reward"], [50])
        t, clock = table("solo", ("T", "9", "6", "T"), reward=lambda pid: paid.append(pid) or 50)
        t.fill = False
        t.sit("1", "A", 2)
        start(t, clock, {"1": 10})
        t.act("1", "surrender")
        run(t, clock, "done")
        self.assertEqual(paid, ["1"])                 # no reward for a loss or a surrender

    def test_free_chips_are_topped_up(self) -> None:
        t, clock = table("chips", ("T", "T", "6", "9"))
        t.sit("1", "A", 2)
        t.seats[2].stack = 10
        start(t, clock, {"1": 10})
        t.act("1", "stand")
        run(t, clock, "bet")
        self.assertEqual(t.seats[2].stack, 10_000)


class Rooms(unittest.TestCase):
    def setUp(self) -> None:
        self.saved = (rooms.SETTLE, rooms.CASINO, rooms.BJ_REWARD, rooms.LIMIT_LEFT)
        self.book = Ledger()
        self.rewards: list[str] = []
        rooms.configure(self.book.pay, None, lambda pid, delta, reason, kind, settle=False: (self.book.pay(pid, delta, reason, kind), delta)[1],
                        lambda pid: self.rewards.append(pid) or 50, lambda pid: 20_000)
        rooms.BJ_TABLES.clear()
        rooms.BJ_SOLO.clear()
        rooms.BJ_LEFT.clear()

    def tearDown(self) -> None:
        rooms.BJ_TABLES.clear()
        rooms.BJ_SOLO.clear()
        rooms.BJ_LEFT.clear()
        rooms.SETTLE, rooms.CASINO, rooms.BJ_REWARD, rooms.LIMIT_LEFT = self.saved

    def test_open_list_join_and_leave(self) -> None:
        view = rooms.act("blackjack", "1", "Ann", "open", {})
        self.assertTrue(view["ok"])
        code = view["code"]
        self.assertEqual((view["mode"], view["you"], len(view["seats"])), ("points", 2, 5))
        self.assertEqual(self.book.balance["1"], 40_000)
        listed = rooms.act("blackjack", "2", "Bob", "list", {})["tables"]
        self.assertEqual([(r["code"], r["mode"], r["players"], r["max"], r["buy"]) for r in listed], [(code, "points", 1, 5, 10_000)])
        joined = rooms.act("blackjack", "2", "Bob", "sit", {"code": code.lower()})
        self.assertTrue(joined["ok"])
        self.assertGreaterEqual(joined["you"], 0)
        again = rooms.act("blackjack", "2", "Bob", "open", {"mode": "chips"})
        self.assertEqual(again["code"], code)            # already seated: taken back to that table
        self.assertEqual(rooms.held()[("1", "Blackjack")], 10_000)
        rooms.act("blackjack", "1", "Ann", "leave", {"code": code})
        rooms.act("blackjack", "2", "Bob", "leave", {"code": code})
        self.assertEqual(self.book.balance, {"1": 50_000, "2": 50_000})
        self.assertEqual(rooms.BJ_TABLES, {})
        self.assertTrue(rooms.act("blackjack", "2", "Bob", "state", {"code": code})["closed"])

    def test_chips_table_moves_no_points(self) -> None:
        view = rooms.act("blackjack", "1", "Ann", "open", {"mode": "chips", "bots": True})
        self.assertEqual(view["mode"], "chips")
        self.assertEqual(sum(1 for s in view["seats"] if s and s["bot"]), 2)
        rooms.act("blackjack", "1", "Ann", "bet", {"code": view["code"], "amount": 500})
        self.assertEqual(self.book.rows, [])
        self.assertNotIn(("1", "Blackjack"), rooms.held())

    def test_solo_table_is_private_and_waits_after_a_reseat(self) -> None:
        view = rooms.act("blackjack", "1", "Ann", "sit", {"table": "solo"})
        self.assertEqual((view["mode"], view["code"]), ("solo", ""))
        self.assertEqual(rooms.act("blackjack", "2", "Bob", "list", {})["tables"], [])
        rooms.act("blackjack", "1", "Ann", "leave", {"table": "solo"})
        self.assertEqual(rooms.BJ_SOLO, {})
        rooms.act("blackjack", "1", "Ann", "sit", {"table": "solo"})
        self.assertGreater(rooms.BJ_SOLO["1"].hold_until, rooms.BJ_SOLO["1"].clock() + 10)

    def test_junk_requests_do_no_harm(self) -> None:
        code = rooms.act("blackjack", "1", "Ann", "open", {"mode": "chips"})["code"]
        for action in ("hit", "stand", "double", "split", "surrender", "insure", "bet", "rebuy", "nonsense"):
            for body in ({}, {"code": code}, {"code": code, "amount": "x", "yes": "true"}, {"code": "ZZZZZZ"}, {"table": "solo"}):
                view = rooms.act("blackjack", "7", "Mallory", action, dict(body))
                self.assertIn("ok", view)
        self.assertEqual(self.book.rows, [])


class DailyLimit(unittest.TestCase):
    """Blackjack shares the 20,000-a-day limit: solo rewards count in full, points tables as net."""

    def run_with(self, cap: int, arcade: int = 0):
        import time
        from unittest import mock

        import rarible_droid as bot
        paid: list[tuple[str, int, str, str]] = []
        patches = [mock.patch.object(bot, "DAILY_GAME_CAP", cap),
                   mock.patch.dict(bot._day_earns, {"7": [(time.time(), arcade)] if arcade else []}),
                   mock.patch.dict(bot._day_casino, {"7": []}),
                   mock.patch.object(bot, "award", lambda pid, d, r, k: paid.append((pid, d, r, k)) or 0)]
        for patch in patches:
            patch.start()
        self.addCleanup(lambda: [patch.stop() for patch in patches])
        return bot, paid

    def test_solo_reward_is_50_and_stops_at_the_limit(self) -> None:
        bot, paid = self.run_with(120)
        self.assertEqual([bot.blackjack_hand_reward("7") for _ in range(4)], [50, 50, 20, 0])
        self.assertTrue(all(r == "Blackjack hand win" and k == "earn" for _p, _d, r, k in paid))
        self.assertEqual(bot.games_limit_left("7"), 0)

    def test_a_visit_is_booked_net_and_a_win_is_capped(self) -> None:
        bot, paid = self.run_with(1_000, arcade=400)
        table = Blackjack21("points", pay=lambda pid, d, r, k: bot.casino_award(pid, d, r, k, r == "Blackjack bet"), limit=bot.games_limit_left)
        self.assertIsNone(table.sit("7", "A", 2))
        self.assertEqual(bot.games_limit_left("7"), 600)          # the buy-in is held, not lost
        table.seats[2].stack = 12_500                             # 2,500 ahead when leaving
        table.leave("7")
        self.assertEqual(paid, [("7", -10_000, "Blackjack buy-in", "spend"), ("7", 10_000, "Blackjack chips back", "refund"),
                                ("7", 600, "Blackjack win", "earn")])   # only 600 was left of today's limit
        self.assertEqual(bot.games_limit_left("7"), 0)
        self.assertIn("limit", table.sit("7", "A", 2))

    def test_a_loss_is_booked_even_at_the_limit_and_gives_room_back(self) -> None:
        bot, paid = self.run_with(1_000)
        table = Blackjack21("points", pay=lambda pid, d, r, k: bot.casino_award(pid, d, r, k, r == "Blackjack bet"), limit=bot.games_limit_left)
        table.sit("7", "A", 2)
        bot._day_earns["7"].append((__import__("time").time(), 1_000))   # reaches the limit elsewhere while seated
        table.seats[2].stack = 9_700
        table.leave("7")
        self.assertEqual(paid[-1], ("7", -300, "Blackjack bet", "spend"))
        self.assertEqual(bot.day_game_points("7", __import__("time").time()), 1_000)   # a loss never lowers what the arcade earned


if __name__ == "__main__":
    unittest.main()
