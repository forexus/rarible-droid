import unittest

import rarible_droid as bot


class PointGuardTest(unittest.TestCase):
    def setUp(self) -> None:
        bot._client_earns.clear()
        bot._run_stakes.clear()
        bot._slot_spends.clear()
        bot._ttt_spends.clear()
        bot._exact_earn_at.clear()
        bot._refill_at.clear()

    def test_rejects_invented_scores(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 10000, "R-Stack"))
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 5000, "Daily Fortune wheel"))
        self.assertIsNotNone(bot.client_point_gate("1", "refund", 1000, "Raffle refund · x"))

    def test_r_stack_drips_then_stops(self) -> None:
        for _ in range(20):
            self.assertIsNone(bot.client_point_gate("1", "earn", 20, "R-Stack"))
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 20, "R-Stack"))

    def test_bust_requires_a_stake(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 10, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("1", "spend", -10, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 100, "Bust-A-Bot"))
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 100, "Bust-A-Bot"))

    def test_slots_win_needs_a_spin(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 20, "Slots win"))
        self.assertIsNone(bot.client_point_gate("1", "spend", -20, "Slots spin"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 40, "Slots win"))


if __name__ == "__main__":
    unittest.main()
