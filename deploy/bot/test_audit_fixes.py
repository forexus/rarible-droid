"""Regression tests for the December 2026 security audit."""
import random
import unittest

import house_games as h
import rooms


def play_table(strategy: str, hands: int, seed: int) -> float:
    rnd = random.Random(seed)
    net = 0
    for _ in range(hands):
        t = h.deal(100, lambda k: rnd.randrange(k))
        while t["phase"] != "done":
            mine = t["seats"][0]["hole"]
            made = h.best_line(mine, t["cells"], t["open"])
            strong = (made and made["name"] != "High card") or (not made and h._hole_strength(mine) >= 30)
            if t["phase"] == "you":
                bet = strategy == "bet" or (strategy == "smart" and strong)
                t = h.apply_bet(t) if bet else h.apply_check(t)
            elif strategy == "smart" and not strong:
                t = h.apply_fold(t)
            else:
                t = h.apply_call(t)
        net += t["payout"] - t["seats"][0]["put"]
    return net / hands


class CardTableEdgeTest(unittest.TestCase):
    def test_no_simple_strategy_wins(self) -> None:
        for strategy in ("bet", "check", "smart"):
            self.assertLess(play_table(strategy, 8000, 11), 0, strategy)


class TableLeaveTest(unittest.TestCase):
    def setUp(self) -> None:
        self.paid: list[tuple[str, int, str, str]] = []
        rooms.configure(lambda pid, delta, reason, kind: self.paid.append((pid, delta, reason, kind)) or 0)

    def tearDown(self) -> None:
        rooms.configure(None)

    def test_blackjack_leave_mid_hand_keeps_bet_on_the_table(self) -> None:
        table = rooms.Blackjack21("points", pay=lambda pid, delta, reason, kind: self.paid.append((pid, delta, reason, kind)))
        table.sit("42", "Me", 2)
        table.bet("42", 50)
        now = table.clock()
        for step in range(40):
            table.touch("42")
            table.tick(now + step * 0.25)
            if table.phase in ("play", "insure"):
                break
        table.leave("42")
        # walking away does not take the bet back: the hand stands and is settled with the rest
        self.assertFalse([row for row in self.paid if row[3] == "refund"])

    def test_poker_leave_mid_hand_forfeits_pot_share(self) -> None:
        table = rooms.Poker()
        import holdem
        table.sit("42", "Me", 0)
        other = holdem.Seat("77", "Other", False, "#ffffff")
        other.stack, other.in_hand = 10_000, True
        table.seats[1] = other
        seat = table.seats[0]
        seat.stack, seat.put, seat.in_hand = 9400, 600, True
        table.street = "flop"
        table.leave("42")
        back = sum(row[1] for row in self.paid if row[0] == "42" and row[1] > 0)
        self.assertEqual(back, 9400)   # only what was still in front of the player


class RouletteSpotTest(unittest.TestCase):
    def test_only_table_spots(self) -> None:
        wheel = rooms.Roulette()
        for bad in ("sp-a-b", "sp-1-36", "n99", "st-35", "cr-36", "sx-34", "", "x" * 40):
            self.assertEqual(wheel.place("1", "A", bad, 100, 1000), "Bad bet.", bad)
        for good in ("n0", "red", "sp-0-3", "sp-1-2", "sp-1-4", "cr-1", "st-34", "sx-31", "ff"):
            self.assertIn(good, rooms.SPOTS)

    def test_settle_never_crashes(self) -> None:
        wheel = rooms.Roulette()
        for n in range(37):
            wheel.player("1", "A")["bets"] = {"sp-a-b": 10, "red": 10}
            wheel.number = n
            wheel._pay()   # a stray spot from before the fix must not stop the wheel
            self.assertEqual(wheel.phase, "payout")


class FloorRushTest(unittest.TestCase):
    def test_removed(self) -> None:
        self.assertFalse(hasattr(rooms, "Rush"))
        view = rooms.act("rush", "1", "A", "move", {"x": 100})
        self.assertFalse(view["ok"])


if __name__ == "__main__":
    unittest.main()


import rarible_droid as bot  # noqa: E402


class WalletHandoffTest(unittest.TestCase):
    def test_code_works_once_and_expires(self) -> None:
        code = bot.handoff_new("123456789012345678", "100", "abc", now=1000.0)
        self.assertNotIn("abc", code)
        self.assertIsNotNone(bot.handoff_take(code, now=1001.0))
        self.assertIsNone(bot.handoff_take(code, now=1002.0))   # second use fails
        late = bot.handoff_new("123456789012345678", "100", "abc", now=1000.0)
        self.assertIsNone(bot.handoff_take(late, now=1000.0 + bot.HANDOFF_TTL + 1))


class PlayCountTest(unittest.TestCase):
    def test_spam_claims_count_once(self) -> None:
        self.assertEqual(bot.play_slots([1000.0 + i for i in range(500)]), 5)   # 500 claims in ~8 minutes
        self.assertEqual(bot.play_slots([10.0, 310.0, 610.0]), 3)


class StaffIdentityTest(unittest.TestCase):
    def test_fixed_ids_replace_username(self) -> None:
        saved = bot.STAFF_DISCORD_IDS
        try:
            bot.STAFF_DISCORD_IDS = set()
            self.assertTrue(bot.staff_by_identity("1", "rarible"))
            bot.STAFF_DISCORD_IDS = {"42"}
            self.assertFalse(bot.staff_by_identity("1", "rarible"))
            self.assertTrue(bot.staff_by_identity("42", "anyone"))
        finally:
            bot.STAFF_DISCORD_IDS = saved


class RaffleWalletTest(unittest.TestCase):
    def test_public_list_hides_wallets(self) -> None:
        rows = [{"id": "r1", "entries": [{"ticket": 1, "discord_id": "1", "name": "A", "wallet_evm": "0xabc", "wallet_sol": "So1", "disqualified": False}]}]
        public = bot.without_wallets(rows)
        self.assertNotIn("wallet_evm", public[0]["entries"][0])
        self.assertNotIn("wallet_sol", public[0]["entries"][0])
        self.assertEqual(public[0]["entries"][0]["name"], "A")
        self.assertEqual(rows[0]["entries"][0]["wallet_evm"], "0xabc")   # staff copy untouched
