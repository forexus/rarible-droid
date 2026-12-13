"""The shared roulette wheel: one 100-point chip per spot, every kind of bet, and the daily limit."""
import time
import unittest
from unittest import mock

import rooms
from rooms import BET, Roulette


class Book:
    """Stands in for the points service."""
    def __init__(self, start: int = 50_000) -> None:
        self.start = start
        self.balance: dict[str, int] = {}
        self.rows: list[tuple[str, int, str, str]] = []

    def pay(self, pid: str, delta: int, reason: str, kind: str) -> None:
        have = self.balance.setdefault(pid, self.start)
        if kind == "spend" and have + delta < 0:
            raise ValueError("insufficient")
        self.balance[pid] = have + delta
        self.rows.append((pid, delta, reason, kind))


class Wheel(unittest.TestCase):
    def setUp(self) -> None:
        self.saved = (rooms.SETTLE, rooms.CASINO, rooms.BJ_REWARD, rooms.LIMIT_LEFT, list(rooms.LEDGER))
        self.book = Book()
        rooms.configure(self.book.pay, None, lambda pid, delta, reason, kind, settle=False: (self.book.pay(pid, delta, reason, kind), delta)[1], None, None)
        self.wheel = Roulette()

    def tearDown(self) -> None:
        rooms.SETTLE, rooms.CASINO, rooms.BJ_REWARD, rooms.LIMIT_LEFT = self.saved[:4]
        rooms.LEDGER[:] = self.saved[4]

    def land(self, number: int) -> None:
        """Closes betting, lands the ball on the number and pays."""
        with mock.patch.object(rooms.secrets, "randbelow", lambda n: rooms.EURO.index(number)):
            self.wheel._spin()
        self.wheel._pay()

    def test_the_only_chip_is_100(self) -> None:
        self.assertEqual(BET, 100)
        for amount in (0, 10, 25, 50, 99, 101, 200, 1000, -100):
            self.assertEqual(self.wheel.place("1", "A", "n7", amount, 50_000), "Bad bet.", amount)
        self.assertIsNone(self.wheel.place("1", "A", "n7", 100, 50_000))
        self.assertEqual(self.wheel.players["1"]["bets"], {"n7": 100})
        self.assertEqual(self.book.balance["1"], 49_900)
        self.assertEqual(self.wheel.view("1", "A")["bet"], 100)

    def test_one_chip_on_a_spot_and_any_number_of_spots(self) -> None:
        self.assertIsNone(self.wheel.place("1", "A", "red", 100, 50_000))
        self.assertEqual(self.wheel.place("1", "A", "red", 100, 50_000), "You already have a chip there.")
        self.assertEqual(self.wheel.place("1", "A", "yellow", 100, 50_000), "You already have a chip there.")   # the same bet by its other name
        for spot in ("n0", "sp-8-11", "st-4", "cr-1", "sx-31", "ff", "d2", "c3", "odd", "high"):
            self.assertIsNone(self.wheel.place("1", "A", spot, 100, 50_000), spot)
        self.assertEqual(self.book.balance["1"], 50_000 - 11 * 100)
        self.assertIsNone(self.wheel.place("2", "B", "red", 100, 50_000))   # another member's chip on the same spot is fine
        self.assertEqual(self.wheel.place("1", "A", "n37", 100, 50_000), "Bad bet.")

    def test_a_chip_can_be_taken_back_while_betting_is_open(self) -> None:
        self.wheel.place("1", "A", "n7", 100, 50_000)
        self.wheel.place("1", "A", "black", 100, 50_000)
        self.assertIsNone(self.wheel.take("1", "A", "n7"))
        self.assertEqual(self.wheel.players["1"]["bets"], {"black": 100})
        self.assertEqual(self.book.balance["1"], 49_900)
        self.assertIsNone(self.wheel.take("1", "A", "n7"))          # nothing there: nothing paid
        self.assertEqual(self.book.balance["1"], 49_900)
        self.wheel.phase = "spinning"
        self.assertEqual(self.wheel.take("1", "A", "black"), "Betting is closed.")
        self.assertEqual(self.wheel.place("1", "A", "n1", 100, 50_000), "Betting is closed.")

    def test_every_kind_of_bet_pays_its_odds(self) -> None:
        # the ball lands on 8: black, even, low, first dozen, middle column
        bets = {"n8": 3500, "sp-8-11": 1700, "sp-7-8": 1700, "st-7": 1100, "cr-7": 800, "cr-4": 800, "sx-4": 500, "sx-7": 500,
                "d1": 200, "c2": 200, "black": 100, "even": 100, "low": 100,
                "n9": 0, "sp-9-12": 0, "st-10": 0, "cr-10": 0, "sx-10": 0, "d2": 0, "c1": 0, "red": 0, "odd": 0, "high": 0, "ff": 0, "st-0-1": 0}
        for spot in bets:
            self.assertIsNone(self.wheel.place("1", "A", spot, 100, 50_000), spot)
        self.land(8)
        winners = [s for s, win in bets.items() if win]
        result = self.wheel.view("1", "A")["result"]
        self.assertEqual(result, {"spin": 1, "number": 8, "staked": 100 * len(bets), "back": 100 * len(winners), "won": sum(bets.values()), "cut": 0})
        self.assertEqual(self.book.balance["1"], 50_000 - 100 * len(bets) + 100 * len(winners) + sum(bets.values()))
        self.assertEqual(self.wheel.history[0], 8)

    def test_zero_takes_everything_but_the_zero_bets(self) -> None:
        for spot in ("n0", "ff", "st-0-1", "st-0-2", "sp-0-2", "red", "black", "odd", "even", "low", "high", "d1", "c1"):
            self.wheel.place("1", "A", spot, 100, 50_000)
        self.land(0)
        result = self.wheel.view("1", "A")["result"]
        self.assertEqual(result["back"], 500)
        self.assertEqual(result["won"], 3500 + 800 + 1100 + 1100 + 1700)

    def test_repeat_puts_the_same_chips_down_again(self) -> None:
        self.wheel.place("1", "A", "n7", 100, 50_000)
        self.wheel.place("1", "A", "red", 100, 50_000)
        self.land(8)
        self.wheel.phase = "betting"
        self.assertEqual(self.book.balance["1"], 49_800)
        self.assertIsNone(self.wheel.place("1", "A", "red", 100, 50_000))
        self.assertIsNone(self.wheel.repeat("1", "A"))               # red is already down: only the 7 is added
        self.assertEqual(self.wheel.players["1"]["bets"], {"red": 100, "n7": 100})
        self.assertEqual(self.book.balance["1"], 49_600)
        self.assertEqual(self.wheel.repeat("1", "A"), "Those chips are already down.")
        self.assertEqual(self.wheel.repeat("2", "B"), "No previous bet.")

    def test_clear_and_leaving_give_the_chips_back(self) -> None:
        self.wheel.place("1", "A", "n7", 100, 50_000)
        self.wheel.place("1", "A", "red", 100, 50_000)
        self.wheel.clear("1", "A")
        self.assertEqual(self.book.balance["1"], 50_000)
        self.wheel.place("1", "A", "n7", 100, 50_000)
        self.wheel.away("1")
        self.assertEqual(self.book.balance["1"], 50_000)
        self.assertNotIn("1", self.wheel.players)

    def test_not_enough_points(self) -> None:
        self.book.start = 150
        self.assertIsNone(self.wheel.place("1", "A", "n7", 100, 150))
        self.assertEqual(self.wheel.place("1", "A", "n8", 100, 50), "Not enough points.")
        self.assertEqual(self.wheel.place("1", "A", "n8", 100, 50_000), "Not enough points.")   # the points service has the last word
        self.assertEqual(self.wheel.players["1"]["bets"], {"n7": 100})

    def test_the_clock_runs_bet_spin_pay(self) -> None:
        now = time.time()
        self.wheel.deadline = now - 1
        self.wheel.tick(now)                                         # nobody bet: the wheel waits
        self.assertEqual(self.wheel.phase, "betting")
        self.wheel.place("1", "A", "red", 100, 50_000)
        self.wheel.deadline = now - 1
        self.wheel.tick(now)
        view = self.wheel.view("1", "A")
        self.assertEqual((view["phase"], view["of"]), ("spinning", rooms.SPIN_SECONDS * 1000))
        self.assertIn(view["number"], rooms.EURO)
        self.assertGreater(view["ms"], (rooms.SPIN_SECONDS - 1) * 1000)
        self.wheel.deadline = now - 1
        self.wheel.tick(now)
        self.assertEqual(self.wheel.phase, "payout")
        self.assertEqual(self.wheel.view("1", "A")["result"]["spin"], 1)
        self.wheel.deadline = now - 1
        self.wheel.tick(now)
        self.assertEqual(self.wheel.phase, "betting")
        self.assertIsNone(self.wheel.view("1", "A")["number"])

    def test_the_room_door_takes_the_new_actions(self) -> None:
        saved = rooms.WHEEL
        rooms.WHEEL = self.wheel
        try:
            view = rooms.act("roulette", "9", "Nine", "bet", {"spot": "n17", "amount": 100, "points": 5000})
            self.assertTrue(view["ok"])
            self.assertEqual(view["bets"], {"n17": 100})
            view = rooms.act("roulette", "9", "Nine", "bet", {"spot": "n18", "amount": 50, "points": 5000})
            self.assertEqual((view["ok"], view["error"]), (False, "Bad bet."))
            view = rooms.act("roulette", "9", "Nine", "unbet", {"spot": "n17"})
            self.assertEqual(view["bets"], {})
            self.assertEqual(self.book.balance["9"], 50_000)
        finally:
            rooms.WHEEL = saved


class DailyLimit(unittest.TestCase):
    """Roulette shares the 20,000-a-day limit from games, counted as net winnings."""

    def run_with(self, cap: int, arcade: int = 0):
        import rarible_droid as bot
        paid: list[tuple[str, int, str, str]] = []
        patches = [mock.patch.object(bot, "DAILY_GAME_CAP", cap),
                   mock.patch.dict(bot._day_earns, {"7": [(time.time(), arcade)] if arcade else []}),
                   mock.patch.dict(bot._day_casino, {"7": []}),
                   mock.patch.object(bot, "award", lambda pid, d, r, k: paid.append((pid, d, r, k)) or 0),
                   mock.patch.object(rooms, "SETTLE", bot.award), mock.patch.object(rooms, "CASINO", bot.casino_award),
                   mock.patch.object(rooms, "LEDGER", [])]
        for patch in patches:
            patch.start()
        self.addCleanup(lambda: [patch.stop() for patch in patches])
        return bot, paid, Roulette()

    def land(self, wheel: Roulette, number: int) -> None:
        with mock.patch.object(rooms.secrets, "randbelow", lambda n: rooms.EURO.index(number)):
            wheel._spin()
        wheel._pay()

    def test_the_default_limit_is_20000(self) -> None:
        import rarible_droid as bot
        self.assertEqual(bot.DAILY_GAME_CAP, 20_000)
        self.assertLessEqual({"Roulette stake", "Roulette leave", "Roulette win"}, bot.CASINO_REASONS)
        self.assertIn("Roulette win", bot.CASINO_WINS)

    def test_a_win_pays_only_up_to_the_limit(self) -> None:
        bot, paid, wheel = self.run_with(20_000, arcade=18_000)
        self.assertIsNone(wheel.place("7", "A", "n7", 100, 50_000))
        self.land(wheel, 7)
        # 2,000 was left today; the lost-and-returned chip is not a gain, so 2,000 of the 3,500 is paid
        self.assertEqual(paid, [("7", -100, "Roulette stake", "spend"), ("7", 100, "Roulette stake", "refund"), ("7", 2_000, "Roulette win", "earn")])
        self.assertEqual(wheel.view("7", "A")["result"], {"spin": 1, "number": 7, "staked": 100, "back": 100, "won": 2_000, "cut": 1_500})
        self.assertEqual(bot.games_limit_left("7"), 0)

    def test_at_the_limit_a_bet_is_refused(self) -> None:
        bot, paid, wheel = self.run_with(20_000, arcade=20_000)
        note = wheel.place("7", "A", "red", 100, 50_000)
        self.assertIn("limit of 20,000 points", note)
        self.assertEqual(paid, [])
        self.assertEqual(wheel.players.get("7", {}).get("bets", {}), {})
        wheel.phase = "betting"
        wheel.players["7"] = {"name": "A", "chip": 100, "bets": {}, "seen": time.time(), "last": {"red": 100}}
        self.assertIn("limit", wheel.repeat("7", "A"))

    def test_losses_give_room_back_and_wins_use_it(self) -> None:
        bot, paid, wheel = self.run_with(1_000)
        for spot in ("n1", "n2", "n3", "n4", "n5"):
            wheel.place("7", "A", spot, 100, 50_000)
        self.land(wheel, 20)                                          # all five lose: 500 down
        wheel.phase = "betting"
        wheel.place("7", "A", "n7", 100, 50_000)
        self.land(wheel, 7)                                           # +3,500, but only 500 + 100 + 1,000 fits
        self.assertEqual(wheel.view("7", "A")["result"]["won"], 1_500)
        self.assertEqual(bot.games_limit_left("7"), 0)


if __name__ == "__main__":
    unittest.main()
