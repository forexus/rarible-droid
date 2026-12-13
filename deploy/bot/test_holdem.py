"""The server-run poker table: rules, hidden cards, and that points cannot be created or lost."""
import random
import unittest

import holdem
from holdem import Holdem, evaluate

BUY = 500   # the tests use a small table: blinds 5/10, buy-in 500

RANKS, SUITS = "23456789TJQKA", "shdc"


def H(text: str) -> list[int]:
    return [RANKS.index(c[0]) * 4 + SUITS.index(c[1]) for c in text.split()]


def stacked(order: list[int]):
    def deck() -> list[int]:
        rest = [c for c in holdem.new_deck() if c not in order]
        return rest + order[::-1]
    return deck


class Bank:
    """Stands in for the points ledger: balances, and every payment that was made."""

    def __init__(self, **start: int) -> None:
        self.balance = dict(start)
        self.rows: list[tuple[str, int, str, str]] = []
        self.fail = False

    def pay(self, pid: str, delta: int, reason: str, kind: str) -> None:
        if self.fail:
            raise RuntimeError("points service away")
        if kind == "spend" and self.balance.get(pid, 0) + delta < 0:
            raise ValueError("insufficient")
        self.balance[pid] = self.balance.get(pid, 0) + delta
        self.rows.append((pid, delta, reason, kind))


def table(bank: Bank, humans: int = 0, mode: str = "points", **kw) -> Holdem:
    now = [1000.0]
    t = Holdem(mode, pay=bank.pay, clock=lambda: now[0], sb=5, bb=10, buy=BUY, **kw)
    t.now = now
    for i in range(humans):
        assert t.sit(str(i + 1), f"P{i + 1}", i) is None
    return t


def run(t: Holdem, seconds: float, step: float = 0.25, keep: tuple[str, ...] = ()) -> None:
    for _ in range(int(seconds / step)):
        t.now[0] += step
        for pid in keep:
            t.touch(pid)
        t.tick()


def play_out(t: Holdem) -> None:
    """Everybody checks or calls until the hand is over."""
    while t.street != "done":
        if t.pending:
            t.advance()
        else:
            t.act(t.seats[t.to_act].pid, "check" if t.legal()["check"] else "call")


class Ranking(unittest.TestCase):
    def test_order_and_names(self) -> None:
        ladder = ["As Ks Qs Js Ts 2d 3c", "9h 8h 7h 6h 5h Ad Ac", "Kd Kc Kh Ks 2d 3c 4s", "Qd Qc Qh 2s 2d 3c 4s", "Ah 9h 7h 4h 2h Kd Kc",
                  "9d 8c 7h 6s 5d Ac Ad", "7d 7c 7h As Kd 3c 4s", "Jd Jc 4h 4s Ad 3c 2s", "Td Tc Ah Ks 2d 3c 4s", "Ad Kc Jh 9s 7d 3c 2s"]
        scores = [evaluate(H(x))[0] for x in ladder]
        self.assertEqual(scores, sorted(scores, reverse=True))
        self.assertEqual(evaluate(H(ladder[0]))[1], "Royal Flush")
        self.assertEqual(evaluate(H("As 2d 3c 4h 5s Kd Qc"))[1], "Straight, Five high")
        self.assertEqual(evaluate(H("Qs Ks As 2d 3c 9h 8h"))[1], "Ace high")          # no wrap-around straight
        self.assertEqual(evaluate(H("As Kd 9c 8h 7s 6d 5c"))[0], evaluate(H("2s 3d 9c 8h 7s 6d 5c"))[0])


class Rules(unittest.TestCase):
    def test_blinds_button_and_big_blind_option(self) -> None:
        t = table(Bank(**{"1": 9999, "2": 9999, "3": 9999, "4": 9999}), 4)
        self.assertTrue(t.start_hand())
        self.assertEqual((t.button, t.sb_seat, t.bb_seat, t.to_act), (0, 1, 2, 3))
        for pid in ("4", "1", "2"):
            self.assertIsNone(t.act(pid, "call"))
        self.assertTrue(t.legal()["check"] and t.legal()["raise"])
        self.assertIsNone(t.act("3", "check"))
        self.assertEqual(t.advance(), "flop")
        self.assertEqual(t.to_act, 1)

    def test_heads_up_button_is_small_blind(self) -> None:
        t = table(Bank(**{"1": 9999, "2": 9999}), 2)
        t.start_hand()
        self.assertEqual(t.sb_seat, t.button)
        self.assertEqual(t.to_act, t.button)

    def test_min_raise_and_short_all_in_does_not_reopen(self) -> None:
        t = table(Bank(**{"1": 9999, "2": 9999, "3": 9999}), 3)
        t.seats[2].stack = 45
        t.start_hand()                                     # button 0, sb 1, bb 2 (short)
        self.assertEqual(t.legal()["minTo"], 20)
        self.assertIsNotNone(t.act("1", "raise", 15))
        self.assertIsNone(t.act("1", "raise", 30))
        self.assertEqual(t.legal()["minTo"], 50)
        self.assertIsNone(t.act("2", "call"))
        self.assertIsNone(t.act("3", "raise", 45))        # all-in, only 15 more: not a full raise
        self.assertEqual(t.to_act, 0)
        self.assertFalse(t.legal()["raise"])
        self.assertIsNotNone(t.act("1", "raise", 200))

    def test_side_pot_short_stack_wins_main_only(self) -> None:
        order = H("Kd 2c As Kc 3d Ah") + H("9s") + H("Qs 7h 4d") + H("9c") + H("8s") + H("9d") + H("5c")
        t = table(Bank(**{"1": 9999, "2": 9999, "3": 9999}), 3, deck=stacked(order))
        t.seats[0].stack = 100
        t.start_hand()
        t.act("1", "raise", 100); t.act("2", "raise", 300); t.act("3", "call")
        for _ in range(3):
            t.advance(); t.act("2", "check"); t.act("3", "check")
        self.assertEqual(t.advance(), "showdown")
        self.assertEqual([p["amt"] for p in t.result["pots"]], [300, 400])
        self.assertEqual(t.result["pots"][0]["wins"], [{"s": 0, "a": 300}])
        self.assertEqual(t.result["pots"][1]["wins"], [{"s": 1, "a": 400}])

    def test_bad_actions_are_refused(self) -> None:
        t = table(Bank(**{"1": 9999, "2": 9999, "3": 9999}), 3)
        t.start_hand()                                     # seat 0 (pid 1) acts first
        self.assertIsNotNone(t.act("2", "call"))           # not your turn
        self.assertIsNotNone(t.act("999", "fold"))         # not at the table
        self.assertIsNotNone(t.act("1", "check"))          # there is a bet to call
        for bad in (10**12, -5, 0, 19, "400", 30.5, True, None, [], {}):
            self.assertIsNotNone(t.act("1", "raise", bad), repr(bad))
        self.assertIsNotNone(t.act("1", "steal"))
        self.assertEqual(t.to_act, 0)
        self.assertEqual(sum(s.stack + s.put for s in t.seats if s), 3 * BUY)


class Secrets(unittest.TestCase):
    def test_nobody_is_sent_another_players_cards_or_the_deck(self) -> None:
        t = table(Bank(**{"1": 9999, "2": 9999}), 2)
        run(t, 6, keep=("1", "2"))
        self.assertTrue(t.live())
        mine = t.view("1")
        self.assertEqual(mine["my"], t.seats[0].cards)
        self.assertEqual(len(mine["my"]), 2)
        for pid in ("1", "2", "777", ""):
            v = t.view(pid)
            text = repr(v)
            self.assertNotIn("deck", text)
            for i, s in enumerate(v["seats"]):
                if s:
                    self.assertIsNone(s["cards"], f"{pid} was sent seat {i}'s cards")
                    self.assertNotIn("pid", s)
            if pid != "1":
                for c in t.seats[0].cards:
                    self.assertNotIn(c, v["my"] or [])
        self.assertIsNone(t.view("777")["my"])

    def test_folded_hands_are_never_shown(self) -> None:
        t = table(Bank(**{"1": 9999, "2": 9999, "3": 9999}), 3)
        t.start_hand()
        t.act("1", "fold"); t.act("2", "call"); t.act("3", "check")
        for _ in range(3):
            t.advance(); t.act("2", "check"); t.act("3", "check")
        t.advance()
        v = t.view("2")
        self.assertIsNone(v["seats"][0]["cards"])
        self.assertIsNotNone(v["seats"][2]["cards"])
        self.assertNotIn("0", v["result"]["hands"])


class Points(unittest.TestCase):
    def test_sit_costs_the_buy_in_and_needs_the_points(self) -> None:
        bank = Bank(**{"1": BUY - 1, "2": BUY})
        t = table(bank)
        self.assertIsNotNone(t.sit("1", "Poor", 0))
        self.assertEqual(t.find("1"), -1)
        self.assertIsNone(t.sit("2", "Ok", 0))
        self.assertEqual(bank.balance["2"], 0)
        self.assertIsNone(t.sit("2", "Ok", 3))              # sitting twice does nothing and costs nothing
        self.assertEqual(bank.balance["2"], 0)
        self.assertEqual(len([s for s in t.seats if s and s.pid == "2"]), 1)

    def test_no_droids_ever_sit_at_a_points_table(self) -> None:
        t = table(Bank(**{"1": 9999}), 1)
        run(t, 30, keep=("1",))
        self.assertEqual(t.bots(), [])
        self.assertFalse(t.live(), "one member alone must not be dealt a hand")

    def test_leave_pays_chips_back_never_as_earnings(self) -> None:
        bank = Bank(**{"1": 1000})
        t = table(bank, 1)
        t.seats[0].stack = 800                               # 300 won from another member
        t.leave("1")
        self.assertEqual(bank.balance["1"], 1300)
        self.assertEqual([(d, k) for _p, d, _r, k in bank.rows], [(-BUY, "spend"), (BUY, "refund"), (300, "refund")])
        self.assertEqual(t.find("1"), -1)

    def test_leaving_mid_hand_forfeits_what_is_in_the_pot(self) -> None:
        bank = Bank(**{"1": 1000, "2": 1000, "3": 1000})
        t = table(bank, 3)
        t.start_hand()
        t.act("1", "raise", 100)
        t.leave("1")                                        # folds out of turn
        self.assertEqual(bank.balance["1"], 1000 - 100)
        self.assertEqual(t.find("1"), -1)
        self.assertIsNone(t.view("2")["seats"][0])
        t.act("2", "call"); t.act("3", "call")
        play_out(t)
        self.assertEqual(sum(s.stack for s in t.seats if s and not s.gone), 2 * BUY + 100)

    def test_all_in_player_who_leaves_is_paid_when_the_hand_ends(self) -> None:
        bank = Bank(**{"1": 1000, "2": 1000})
        t = table(bank, 2)
        t.start_hand()
        first = t.seats[t.to_act].pid
        other = "2" if first == "1" else "1"
        t.act(first, "raise", BUY); t.act(other, "call")
        t.leave(first)
        self.assertGreaterEqual(t.find(first), 0)           # still in for the pot
        while t.street != "done":
            t.advance()
        self.assertEqual(t.find(first), -1)
        self.assertEqual(sum(bank.balance.values()) + sum(s.stack for s in t.seats if s), 2000)

    def test_a_failed_payment_keeps_the_chips_and_retries(self) -> None:
        bank = Bank(**{"1": 1000})
        t = table(bank, 1)
        bank.fail = True
        self.assertIsNotNone(t.leave("1"))
        self.assertEqual(t.seats[0].stack, BUY)
        bank.fail = False
        run(t, 8)
        self.assertEqual(bank.balance["1"], 1000)
        self.assertEqual(t.find("1"), -1)

    def test_rebuy_only_at_zero_between_hands(self) -> None:
        bank = Bank(**{"1": 2000})
        t = table(bank, 1)
        self.assertIsNotNone(t.rebuy("1"))
        t.seats[0].stack = 0
        self.assertIsNone(t.rebuy("1"))
        self.assertEqual((t.seats[0].stack, t.seats[0].invested, bank.balance["1"]), (BUY, 2 * BUY, 1000))

    def test_orderly_shutdown_cancels_the_hand_and_pays_everyone(self) -> None:
        bank = Bank(**{"1": 1000, "2": 1000})
        t = table(bank, 2)
        run(t, 6, keep=("1", "2"))
        self.assertTrue(t.live())
        t.close()
        self.assertEqual(bank.balance, {"1": 1000, "2": 1000})
        self.assertEqual(t.humans(), [])

    def test_many_hands_points_are_never_created(self) -> None:
        random.seed(7)
        bank = Bank(**{"1": 100_000, "2": 100_000, "3": 100_000})
        t = table(bank, 3)
        for step in range(40_000):
            t.now[0] += 0.5
            for pid in ("1", "2", "3"):
                t.touch(pid)
                i = t.find(pid)
                if i < 0:
                    t.sit(pid, pid, 0)
                    continue
                s = t.seats[i]
                if t.to_act == i and t.now[0] >= t.deal_until:
                    L, x = t.legal(), random.random()
                    if L["raise"] and x < 0.2:
                        t.act(pid, "raise", L["maxTo"] if x < 0.04 else min(L["maxTo"], L["minTo"] + random.randrange(0, 60)))
                    elif L["check"]:
                        t.act(pid, "check")
                    else:
                        t.act(pid, "call" if x < 0.75 else "fold")
                elif s.stack == 0 and not t.live():
                    t.rebuy(pid)
                elif random.random() < 0.002:
                    t.leave(pid)                             # sometimes mid-hand
            t.tick()
            on_table = sum(s.stack + (s.put if t.live() else 0) for s in t.seats if s)
            self.assertEqual(sum(bank.balance.values()) + on_table, 300_000, f"step {step}")
            # what a crash would refund is never more than what the table took in
            self.assertLessEqual(sum(t.held().values()), on_table)
        self.assertGreater(t.hand, 300)
        self.assertFalse([row for row in bank.rows if row[3] == "earn"], "a points table must never book earnings")
        self.assertTrue(all(d == -BUY for _p, d, _r, k in bank.rows if k == "spend"))


class Droids(unittest.TestCase):
    """One member against seven droids, free chips; a hand won pays the reward."""

    def droid_table(self, reward=None, **kw) -> tuple[Holdem, Bank, list[str]]:
        bank, paid = Bank(**{"1": 0}), []
        t = table(bank, 1, "droids", reward=reward or (lambda pid: paid.append(pid) or 200), **kw)
        return t, bank, paid

    def test_chips_are_free_and_worth_nothing(self) -> None:
        t, bank, _ = self.droid_table()
        self.assertEqual(len(t.bots()), 7)
        t.seats[0].stack = 999_999
        t.leave("1")
        self.assertEqual(bank.rows, [])
        self.assertEqual(t.held(), {})

    def test_winning_a_hand_pays_the_reward_once(self) -> None:
        # the member (seat 0) is dealt aces; every droid is dealt rags; the board helps nobody
        hole = {0: H("As Ah")}
        rags = [H("7c 2d"), H("8c 3d"), H("9c 4d"), H("Tc 2h"), H("Jc 3h"), H("8d 4h"), H("9d 2s")]
        t, _bank, paid = self.droid_table()
        order_of_deal = None

        def deck() -> list[int]:
            # deal order starts at the small blind; build the deck to match whatever the button is
            seats = [(t.sb_guess + k) % 8 for k in range(8)]
            cards = {s: (hole[0] if s == 0 else rags[(s - 1) % 7]) for s in seats}
            order = [cards[s][0] for s in seats] + [cards[s][1] for s in seats] + H("5s") + H("Kd Qh 6s") + H("5h") + H("6h") + H("5d") + H("3s")
            rest = [c for c in range(52) if c not in order]
            return rest + order[::-1]

        t.new_deck = deck
        t.sb_guess = (t.next_seat(t.button, lambda i: True) + 1) % 8   # eight players: sb is left of the button
        t.start_hand()
        self.assertEqual(sorted(c >> 2 for c in t.seats[0].cards), [12, 12])
        play_out(t)
        self.assertEqual(t.result["pots"][0]["wins"], [{"s": 0, "a": 80}])
        self.assertEqual(paid, ["1"])
        self.assertEqual([e for e in t.events if e["t"] == "reward"][-1]["a"], 200)

    def test_taking_only_the_blinds_pays_nothing(self) -> None:
        t, _bank, paid = self.droid_table()
        t.start_hand()
        while t.street != "done":                            # every droid folds; the member raises when asked
            if t.pending:
                t.advance()
                continue
            s = t.seats[t.to_act]
            if s.bot:
                t.act(s.pid, "check" if t.legal()["check"] and s is t.seats[t.bb_seat] and False else "fold")
            else:
                L = t.legal()
                t.act("1", "raise", L["minTo"]) if L["raise"] else t.act("1", "check")
        won = sum(w["a"] for p in t.result["pots"] for w in p["wins"] if w["s"] == 0)
        if won:
            self.assertLess(won - t.seats[0].put, 3 * t.bb)
        self.assertEqual(paid, [])

    def test_at_the_daily_limit_the_hand_still_plays_but_pays_nothing(self) -> None:
        t, _bank, _ = self.droid_table(reward=lambda pid: 0)
        t.seats[0].put = 0
        t.start_hand()
        me = t.seats[0]
        me.stack -= 40 - me.put; me.put = 40
        # hand the member the pot directly: everyone else folds after putting chips in
        for i in t.bots():
            t.seats[i].put += 40; t.seats[i].stack -= 40; t.seats[i].folded = True
        t.to_act = -1; t.pending = "fold"; t.advance()
        self.assertEqual([e["a"] for e in t.events if e["t"] == "reward"], [0])

    def test_droids_start_every_hand_with_one_buy_in_and_busted_member_is_topped_up(self) -> None:
        t, bank, _ = self.droid_table()
        for i in t.bots():
            t.seats[i].stack = 50_000
        t.seats[0].stack = 0
        t.start_hand()
        self.assertTrue(all(s.stack + s.put == BUY for s in t.seats))
        self.assertEqual(bank.rows, [])

    def test_a_reward_callback_that_fails_does_not_break_the_table(self) -> None:
        def boom(pid: str) -> int:
            raise RuntimeError("ledger away")
        t, _bank, _ = self.droid_table(reward=boom)
        t.start_hand()
        for i in t.bots():
            t.seats[i].put += 40; t.seats[i].stack -= 40; t.seats[i].folded = True
        t.to_act = -1; t.pending = "fold"
        self.assertEqual(t.advance(), "fold")
        self.assertEqual(t.street, "done")


class Clock(unittest.TestCase):
    def test_a_player_who_never_acts_loses_the_seat_and_only_their_own_bets(self) -> None:
        bank = Bank(**{"1": 1000, "2": 1000})
        t = table(bank, 2)
        for _ in range(4000):
            run(t, 0.25, keep=("1", "2"))
            if t.to_act >= 0 and t.seats[t.to_act].pid == "2" and t.now[0] >= t.deal_until:
                t.act("2", "check" if t.legal()["check"] else "call")
            if t.find("1") < 0:
                break
        self.assertEqual(t.find("1"), -1, "a player who never acts must lose the seat")
        self.assertGreaterEqual(bank.balance["1"], 1000 - BUY)
        self.assertEqual(sum(bank.balance.values()) + sum(s.stack for s in t.seats if s), 2000)

    def test_a_page_that_goes_quiet_is_stood_up_and_paid_in_full(self) -> None:
        bank = Bank(**{"1": 1000})
        t = table(bank, 1)
        run(t, 60)                                          # never polls
        self.assertEqual(t.find("1"), -1)
        self.assertEqual(bank.balance["1"], 1000)

    def test_the_turn_clock_is_the_servers(self) -> None:
        t = table(Bank(**{"1": 1000, "2": 1000}), 2)
        run(t, 6, keep=("1", "2"))
        actor = t.seats[t.to_act]
        hand = t.hand
        run(t, holdem.TURN + 3, keep=("1", "2"))
        self.assertTrue(t.hand != hand or t.to_act < 0 or t.seats[t.to_act] is not actor or actor.missed >= 1)
        self.assertGreaterEqual(actor.missed, 1)


class Tables(unittest.TestCase):
    """The dispatcher the website talks to: private points tables by code, one droid table each."""

    def setUp(self) -> None:
        import rooms
        self.rooms = rooms
        self.bank = Bank(**{"1": 50_000, "2": 50_000, "3": 5})
        self.saved = (rooms.SETTLE, rooms.REWARD, dict(rooms.TABLES), dict(rooms.DROID_TABLES))
        rooms.TABLES.clear(); rooms.DROID_TABLES.clear()
        rooms.configure(lambda pid, d, r, k: self.bank.pay(pid, d, r, k) or 0, lambda pid: 200)

    def tearDown(self) -> None:
        r = self.rooms
        r.SETTLE, r.REWARD = self.saved[0], self.saved[1]
        r.TABLES.clear(); r.TABLES.update(self.saved[2]); r.DROID_TABLES.clear(); r.DROID_TABLES.update(self.saved[3])

    def act(self, pid: str, action: str, **body):
        return self.rooms.act("poker", pid, "N" + pid, action, body)

    def test_open_join_by_code_and_close_when_empty(self) -> None:
        v = self.act("1", "open")
        code = v["code"]
        self.assertTrue(v["ok"] and len(code) == 6 and v["you"] == 0)
        self.assertEqual(self.bank.balance["1"], 40_000)
        self.assertEqual(self.act("1", "open")["code"], code)           # opening again returns the same table, no second charge
        self.assertEqual(self.bank.balance["1"], 40_000)
        self.assertFalse(self.act("2", "sit", code="NOPE22")["ok"])
        self.assertEqual(self.bank.balance["2"], 50_000)
        j = self.act("2", "sit", code=code.lower())
        self.assertTrue(j["ok"] and j["you"] >= 0)
        self.assertFalse(self.act("3", "sit", code=code)["ok"])         # cannot afford the buy-in
        self.assertEqual(self.act("3", "state", code=code)["you"], -1)
        self.act("1", "leave", code=code); self.act("2", "leave", code=code)
        self.assertEqual(self.bank.balance, {"1": 50_000, "2": 50_000, "3": 5})
        self.assertEqual(self.rooms.TABLES, {})
        self.assertTrue(self.act("2", "state", code=code).get("closed"))

    def test_one_points_table_at_a_time(self) -> None:
        a = self.act("1", "open")["code"]
        b = self.act("2", "open")["code"]
        self.assertNotEqual(a, b)
        self.assertFalse(self.act("1", "sit", code=b)["ok"])
        self.assertEqual(self.bank.balance["1"], 40_000)

    def test_droid_table_is_private_and_free(self) -> None:
        v = self.act("1", "sit", table="droids")
        self.assertEqual((v["mode"], v["you"], len([s for s in v["seats"] if s and s["bot"]])), ("droids", 0, 7))
        self.assertEqual(self.bank.balance["1"], 50_000)
        self.assertTrue(self.act("2", "state", table="droids").get("closed"))    # nobody can look at another member's table
        self.act("1", "leave", table="droids")
        self.assertEqual(self.rooms.DROID_TABLES, {})

    def test_leaving_and_sitting_back_down_does_not_deal_faster(self) -> None:
        self.act("1", "sit", table="droids")
        self.act("1", "leave", table="droids")
        self.act("1", "sit", table="droids")
        t = self.rooms.DROID_TABLES["1"]
        self.assertGreater(t.next_at - t.clock(), 10)

    def test_junk_input_never_crashes_or_pays(self) -> None:
        code = self.act("1", "open")["code"]
        self.act("2", "sit", code=code)
        before = dict(self.bank.balance)
        for action in ("raise", "call", "fold", "check", "rebuy", "nonsense", "", "void", "sit"):
            for body in ({"amount": "9" * 40}, {"amount": {"a": 1}}, {"amount": -1}, {"seat": "x"}, {"seat": 10**9}, {"code": ["a"]}, {"table": 5}, {}):
                view = self.rooms.act("poker", "2", "N2", action, {"code": code, **body})
                self.assertIn("seats", view)
        self.assertEqual({k: v for k, v in self.bank.balance.items()}, before)
        self.assertEqual(self.rooms.held(), {("1", "Poker"): 10_000, ("2", "Poker"): 10_000})


class ChipsTables(unittest.TestCase):
    """Members playing each other for free chips: nothing is ever paid in or out."""

    def setUp(self) -> None:
        import rooms
        self.rooms = rooms
        self.bank = Bank(**{"1": 50_000, "2": 50_000, "3": 0})
        self.saved = (rooms.SETTLE, rooms.REWARD, dict(rooms.TABLES), dict(rooms.DROID_TABLES))
        rooms.TABLES.clear(); rooms.DROID_TABLES.clear()
        rooms.configure(lambda pid, d, r, k: self.bank.pay(pid, d, r, k) or 0, lambda pid: 200)

    def tearDown(self) -> None:
        r = self.rooms
        r.SETTLE, r.REWARD = self.saved[0], self.saved[1]
        r.TABLES.clear(); r.TABLES.update(self.saved[2]); r.DROID_TABLES.clear(); r.DROID_TABLES.update(self.saved[3])

    def act(self, pid: str, action: str, **body):
        return self.rooms.act("poker", pid, "N" + pid, action, body)

    def test_open_join_play_leave_costs_nothing(self) -> None:
        v = self.act("1", "open", mode="chips")
        self.assertEqual((v["mode"], v["you"], v["buy"]), ("chips", 0, 10_000))
        code = v["code"]
        self.assertEqual(self.act("3", "sit", code=code)["you"], 1)          # no points needed
        t = self.rooms.TABLES[code]
        self.assertEqual(t.bots(), [])
        t.start_hand()
        play_out(t)
        self.act("1", "leave", code=code); self.act("3", "leave", code=code)
        self.assertEqual(self.bank.rows, [])
        self.assertEqual(self.rooms.held(), {})

    def test_droids_fill_and_give_their_chair_to_a_member(self) -> None:
        code = self.act("1", "open", mode="chips", bots=True)["code"]
        t = self.rooms.TABLES[code]
        self.assertEqual(len(t.bots()), 7)
        self.assertEqual(self.act("2", "sit", code=code)["you"] >= 0, True)   # between hands: takes a droid's chair
        self.assertEqual(len(t.bots()), 6)
        t.start_hand()
        v = self.act("3", "sit", code=code)                                  # mid-hand and full: waits
        self.assertTrue(v["ok"] and v["queued"] and v["you"] == -1)
        play_out(t)
        v = self.act("3", "state", code=code)
        self.assertGreaterEqual(v["you"], 0)
        self.assertEqual(len(t.bots()), 5)
        self.assertEqual(self.bank.rows, [])

    def test_the_open_list(self) -> None:
        a = self.act("1", "open", mode="chips", bots=True)["code"]
        b = self.act("2", "open")["code"]
        self.act("3", "sit", table="droids")                                 # private: never listed
        rows = self.act("3", "list")["tables"]
        self.assertEqual({r["code"] for r in rows}, {a, b})
        by = {r["code"]: r for r in rows}
        self.assertEqual((by[a]["mode"], by[a]["host"], by[a]["players"], by[a]["droids"]), ("chips", "N1", 1, True))
        self.assertEqual((by[b]["mode"], by[b]["buy"]), ("points", 10_000))
        for r in rows:
            self.assertEqual(set(r), {"code", "mode", "host", "players", "max", "droids", "buy", "blinds"})
        self.assertEqual(self.act("1", "list")["seatedAt"], a)
        self.act("2", "leave", code=b)
        self.assertEqual([r["code"] for r in self.act("3", "list")["tables"]], [a])

    def test_mode_and_droid_flag_only_take_exact_values(self) -> None:
        for body in ({"mode": "CHIPS"}, {"mode": ["chips"]}, {"mode": "droids"}, {"mode": 1}):
            v = self.act("1", "open", **body)
            self.assertEqual(v["mode"], "points")
            self.act("1", "leave", code=v["code"])
        v = self.act("2", "open", mode="chips", bots="yes")
        self.assertFalse(v["droids"])


class DailyLimit(unittest.TestCase):
    """The 200 points for a hand share the daily limit for games."""

    def test_reward_stops_at_the_limit_and_a_failed_payment_uses_none_of_it(self) -> None:
        from unittest import mock

        import rarible_droid as bot
        paid: list[tuple[str, int, str, str]] = []
        with mock.patch.object(bot, "DAILY_GAME_CAP", 500), mock.patch.dict(bot._day_earns, {"9": []}, clear=False), \
                mock.patch.object(bot, "award", lambda pid, d, r, k: paid.append((pid, d, r, k)) or 0):
            self.assertEqual([bot.poker_hand_reward("9") for _ in range(4)], [200, 200, 100, 0])
            self.assertEqual(sum(d for _p, d, _r, _k in paid), 500)
            self.assertTrue(all(k == "earn" and r == bot.POKER_HAND_REASON for _p, _d, r, k in paid))
        with mock.patch.object(bot, "DAILY_GAME_CAP", 500), mock.patch.dict(bot._day_earns, {"9": []}, clear=False), \
                mock.patch.object(bot, "award", mock.Mock(side_effect=RuntimeError("database away"))):
            self.assertEqual(bot.poker_hand_reward("9"), 0)
            self.assertEqual(bot.day_game_points("9", __import__("time").time()), 0)



class CasinoLimit(unittest.TestCase):
    """Blackjack, Roulette, Slots and Tic-Tac-Toe winnings share the daily limit, counted net."""

    def run_with(self, cap: int, arcade: int = 0):
        from unittest import mock

        import rarible_droid as bot
        paid: list[tuple[str, int, str, str]] = []
        patches = [mock.patch.object(bot, "DAILY_GAME_CAP", cap),
                   mock.patch.dict(bot._day_earns, {"7": [(__import__("time").time(), arcade)] if arcade else []}),
                   mock.patch.dict(bot._day_casino, {"7": []}),
                   mock.patch.object(bot, "award", lambda pid, d, r, k: paid.append((pid, d, r, k)) or 0)]
        for p in patches:
            p.start()
        self.addCleanup(lambda: [p.stop() for p in patches])
        return bot, paid

    def test_winning_back_your_own_bet_is_not_a_gain(self) -> None:
        bot, paid = self.run_with(1000)
        for _ in range(20):                                   # bet 100, get 100 back: net zero
            bot.casino_award("7", -100, "Roulette stake", "spend")
            bot.casino_award("7", 100, "Roulette stake", "refund")
        self.assertEqual(bot.day_game_points("7", __import__("time").time()), 0)

    def test_wins_stop_at_the_limit_and_then_bets_are_refused(self) -> None:
        bot, paid = self.run_with(1000, arcade=900)
        bot.casino_award("7", -100, "Blackjack bet", "spend")
        bot.casino_award("7", 100, "Blackjack stake", "refund")
        self.assertEqual(bot.casino_award("7", 400, "Blackjack win", "earn"), 100)   # only 100 was left
        self.assertEqual(bot.day_game_points("7", __import__("time").time()), 1000)
        with self.assertRaises(bot.DailyLimitReached):
            bot.casino_award("7", -10, "Slots spin", "spend")
        self.assertEqual(bot.casino_award("7", 50, "Slots win", "earn"), 0)
        self.assertEqual(sum(d for _p, d, _r, _k in paid if _r.endswith("win")), 100)

    def test_losses_can_be_won_back_but_no_more(self) -> None:
        bot, paid = self.run_with(1000, arcade=1000)          # arcade games already at the limit
        bot._day_casino["7"].append((__import__("time").time(), -300))   # 300 lost at the tables earlier today
        self.assertEqual(bot.casino_award("7", 500, "Tic Tac Toe win", "earn"), 300)

    def test_casino_wins_use_up_the_limit_for_arcade_games_and_poker(self) -> None:
        bot, paid = self.run_with(1000)
        bot.casino_award("7", -100, "Slots spin", "spend")
        bot.casino_award("7", 1100, "Slots win", "earn")
        self.assertIsNotNone(bot.client_point_gate("7", "earn", 20, "Rariman"))
        self.assertEqual(bot.poker_hand_reward("7"), 0)

    def test_other_payments_pass_straight_through(self) -> None:
        bot, paid = self.run_with(0)
        self.assertEqual(bot.casino_award("7", -10_000, "Poker buy-in", "spend"), -10_000)
        self.assertEqual(paid[-1], ("7", -10_000, "Poker buy-in", "spend"))

    def test_a_refused_roulette_bet_explains_why(self) -> None:
        import rooms
        bot, paid = self.run_with(0)
        saved = (rooms.SETTLE, rooms.REWARD, rooms.CASINO, rooms.WHEEL)
        self.addCleanup(lambda: setattr(rooms, "WHEEL", saved[3]) or rooms.configure(saved[0], saved[1], saved[2]))
        rooms.configure(lambda *a: 0, None, bot.casino_award)
        rooms.WHEEL = rooms.Roulette()
        rooms.WHEEL.phase = "betting"
        note = rooms.WHEEL.place("7", "Me", "red", 100, 1000)
        self.assertIn("limit", str(note))


if __name__ == "__main__":
    unittest.main()
