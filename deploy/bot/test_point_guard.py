import unittest

import rarible_droid as bot


class PointGuardTest(unittest.TestCase):
    def setUp(self) -> None:
        bot._client_earns.clear()
        bot._run_stakes.clear()
        bot._run_paid.clear()
        bot._slot_spends.clear()
        bot._ttt_spends.clear()
        bot._exact_earn_at.clear()
        bot._refill_at.clear()

    def test_pinball_pays_ten_at_a_time(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("4", "earn", 11, "Pinball"))
        for _ in range(50):
            self.assertIsNone(bot.client_point_gate("4", "earn", 10, "Pinball"))

    def test_rejects_invented_scores(self) -> None:
        self.assertIsNone(bot.client_point_gate("1", "earn", 10000, "R-Stack"))
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 5000, "Daily Fortune wheel"))
        self.assertIsNotNone(bot.client_point_gate("1", "refund", 1000, "Raffle refund · x"))

    def test_r_stack_keeps_paying(self) -> None:
        for _ in range(30):
            self.assertIsNone(bot.client_point_gate("1", "earn", 20, "R-Stack"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 500, "R-Stack"))

    def test_rariman_keeps_paying(self) -> None:
        self.assertIsNone(bot.client_point_gate("1", "earn", 21, "Rariman"))
        for _ in range(30):
            self.assertIsNone(bot.client_point_gate("1", "earn", 20, "Rariman"))

    def test_volt_dodge_keeps_paying(self) -> None:
        self.assertIsNone(bot.client_point_gate("1", "earn", 21, "Volt Dodge"))
        for _ in range(30):
            self.assertIsNone(bot.client_point_gate("1", "earn", 20, "Volt Dodge"))

    def test_dump_guys_keeps_paying(self) -> None:
        for _ in range(20):
            self.assertIsNone(bot.client_point_gate("9", "earn", 20, "Dump Guys"))
        self.assertIsNone(bot.client_point_gate("8", "earn", 21, "Dump Guys"))

    def test_abyss_keeps_paying(self) -> None:
        self.assertIsNone(bot.client_point_gate("1", "earn", 21, "The Abyss"))
        for _ in range(30):
            self.assertIsNone(bot.client_point_gate("1", "earn", 20, "The Abyss"))

    def test_r_ari_keeps_paying(self) -> None:
        for _ in range(40):
            self.assertIsNone(bot.client_point_gate("3", "earn", 1, "R-Ari"))
        self.assertIsNone(bot.client_point_gate("3", "earn", 80, "R-Ari"))

    def test_table_wins_pay(self) -> None:
        self.assertIsNone(bot.client_point_gate("5", "earn", 25, "R-Pool"))
        self.assertIsNone(bot.client_point_gate("5", "earn", 200, "R-Snooker"))
        self.assertIsNone(bot.client_point_gate("6", "earn", 10, "Solvable"))
        self.assertIsNone(bot.client_point_gate("6", "earn", 25, "Solvable"))
        self.assertIsNotNone(bot.client_point_gate("5", "earn", 25, "Not a table"))

    def test_solitaire_clears_are_not_on_a_timer(self) -> None:
        self.assertIsNone(bot.client_point_gate("1", "earn", 60, "Klondike clear"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 60, "Klondike clear"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 80, "FreeCell clear"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 50, "TriPeaks clear"))
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 61, "Klondike clear"))

    def test_bust_requires_a_stake(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 10, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("1", "spend", -10, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 25, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 40, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("1", "spend", -10, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 10, "Bust-A-Bot"))

    def test_bust_sector_clears_keep_paying_until_the_cap(self) -> None:
        self.assertIsNone(bot.client_point_gate("2", "spend", -10, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("2", "earn", 200, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("2", "earn", 200, "Bust-A-Bot"))
        self.assertIsNotNone(bot.client_point_gate("2", "earn", 201, "Bust-A-Bot"))
        self.assertIsNone(bot.client_point_gate("2", "earn", 200, "Bust-A-Bot"))
        self.assertIsNotNone(bot.client_point_gate("2", "earn", 1, "Bust-A-Bot"))

    def test_slots_win_needs_a_spin(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 20, "Slots win"))
        self.assertIsNone(bot.client_point_gate("1", "spend", -20, "Slots spin"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 40, "Slots win"))

    def test_two_slots_wins_are_not_paused(self) -> None:
        for _ in range(2):
            self.assertIsNone(bot.client_point_gate("9", "spend", -20, "Slots spin"))
            self.assertIsNone(bot.client_point_gate("9", "earn", 260, "Slots win"))
        self.assertIsNone(bot.client_point_gate("9", "earn", 20, "Rariman"))


if __name__ == "__main__":
    unittest.main()
