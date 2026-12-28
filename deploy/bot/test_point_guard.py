import unittest
from unittest import mock
import unittest.mock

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
        # These tests cover the per-claim rules; run tickets have their own tests.
        self._runs = unittest.mock.patch.object(bot, "run_budget_problem", lambda *_a: (None, None))
        self._runs.start()

    def tearDown(self) -> None:
        self._runs.stop()

    def test_pinball_pays_ten_at_a_time(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("4", "earn", 11, "Pinball"))
        for _ in range(50):
            self.assertIsNone(bot.client_point_gate("4", "earn", 10, "Pinball"))

    def test_rejects_invented_scores(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 10000, "R-Stack"))
        self.assertIsNone(bot.client_point_gate("1", "earn", 400, "R-Stack"))
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 5000, "Daily Fortune wheel"))
        self.assertIsNotNone(bot.client_point_gate("1", "refund", 1000, "Raffle refund · x"))

    def test_r_stack_keeps_paying(self) -> None:
        for _ in range(30):
            self.assertIsNone(bot.client_point_gate("1", "earn", 20, "R-Stack"))
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 500, "R-Stack"))

    def test_rariman_keeps_paying(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("1", "earn", 21, "Rariman"))
        for _ in range(30):
            self.assertIsNone(bot.client_point_gate("1", "earn", 20, "Rariman"))

    def test_removed_games_no_longer_pay(self) -> None:
        for reason in ("Volt Dodge", "The Abyss", "R-Hunt", "R-Hunt +", "Hex & Match", "Mint Rush+", "Mint Rush+ +"):
            self.assertIsNotNone(bot.client_point_gate("4", "earn", 1, reason), reason)
        self.assertIsNotNone(bot.client_point_gate("4", "spend", -10, "R-Hunt"))
        self.assertIsNotNone(bot.client_point_gate("4", "spend", -10, "Mint Rush+"))

    def test_dump_guys_keeps_paying(self) -> None:
        for _ in range(20):
            self.assertIsNone(bot.client_point_gate("9", "earn", 100, "Dump Guys"))
        self.assertIsNotNone(bot.client_point_gate("8", "earn", 101, "Dump Guys"))

    def test_r_ari_keeps_paying(self) -> None:
        for _ in range(40):
            self.assertIsNone(bot.client_point_gate("3", "earn", 1, "R-Ari"))
        self.assertIsNone(bot.client_point_gate("3", "earn", 80, "R-Ari"))
        self.assertIsNotNone(bot.client_point_gate("3", "earn", 1001, "R-Ari"))

    def test_table_wins_pay(self) -> None:
        self.assertIsNone(bot.client_point_gate("5", "earn", 200, "R-Pool"))      # a win
        self.assertIsNone(bot.client_point_gate("5", "earn", 200, "R-Snooker"))
        self.assertIsNotNone(bot.client_point_gate("5", "earn", 201, "R-Snooker"))
        self.assertIsNotNone(bot.client_point_gate("15", "earn", 25, "R-Pool"))     # the old prizes are gone
        self.assertIsNotNone(bot.client_point_gate("6", "earn", 26, "Solvable"))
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



    def test_no_limit_on_how_often_valid_scores_pay(self) -> None:
        for _ in range(500):
            self.assertIsNone(bot.client_point_gate("7", "earn", 400, "R-Stack"))

    def test_stake_games_cannot_bank_more_than_one_run(self) -> None:
        self.assertIsNone(bot.client_point_gate("8", "spend", -10, "Orbit Rush"))
        self.assertIsNotNone(bot.client_point_gate("8", "earn", 501, "Orbit Rush"))
        self.assertIsNone(bot.client_point_gate("8", "earn", 500, "Orbit Rush"))
        self.assertIsNone(bot.client_point_gate("8", "spend", -10, "R-Snakes"))
        self.assertIsNotNone(bot.client_point_gate("8", "earn", 201, "R-Snakes"))

    def test_a_pinball_game_pays_at_most_500(self) -> None:
        # one game's payout arrives in steps of 10 when it ends: 50 steps fit, the 51st does not
        for _ in range(50):
            self.assertIsNone(bot.client_point_gate("12", "earn", 10, "Pinball"))
        self.assertIn("at most 500", bot.client_point_gate("12", "earn", 10, "Pinball"))
        self.assertIsNotNone(bot.client_point_gate("12", "earn", 20, "Pinball"))
        # the next game, after the window, pays again
        later = bot.time.time() + bot.PINBALL_GAME_GAP + 1
        with mock.patch.object(bot.time, "time", return_value=later):
            self.assertIsNone(bot.client_point_gate("12", "earn", 10, "Pinball"))

    def test_pool_and_snooker_pay_200_for_a_win_and_50_for_a_loss(self) -> None:
        for game in ("R-Pool", "R-Snooker", "Curling Legends"):
            for bad in (25, 100, 150, 201, 49):
                self.assertIsNotNone(bot.client_point_gate("13", "earn", bad, game), (game, bad))
            self.assertIsNone(bot.client_point_gate("13", "earn", 200, game))
            self.assertIsNotNone(bot.client_point_gate("13", "earn", 50, game))   # a second game cannot end within two minutes
            later = bot.time.time() + bot.CUE_GAME_GAP + 1
            with mock.patch.object(bot.time, "time", return_value=later):
                self.assertIsNone(bot.client_point_gate("13", "earn", 50, game))

    def test_rarible_golf_never_pays_points(self) -> None:
        bot.start_run("15", "Rarible Golf")
        for delta in (1, 10, 200):
            self.assertIsNotNone(bot.client_point_gate("15", "earn", delta, "Rarible Golf"), delta)

    def test_trickmaster_never_pays_points(self) -> None:
        bot.start_run("17", "Trickmaster")
        for delta in (1, 50, 500):
            self.assertIsNotNone(bot.client_point_gate("17", "earn", delta, "Trickmaster"), delta)

    def test_rarible_boxing_stars_never_pays_points(self) -> None:
        bot.start_run("17", "Rarible Boxing Stars")
        for delta in (1, 50, 500):
            self.assertIsNotNone(bot.client_point_gate("17", "earn", delta, "Rarible Boxing Stars"), delta)

    def test_a_round_of_golf_survives_a_look_at_another_tab(self) -> None:
        bot.start_run("16", "Rarible Golf", 1000)
        bot.start_run("16", "Rarible Golf", 1400)        # the page asks again when the player comes back
        self.assertEqual(bot._runs["16"]["current"]["started"], 1000)
        bot.start_run("16", "Pinball", 1500)
        bot.start_run("16", "Rarible Golf", 1600)
        self.assertEqual(bot._runs["16"]["current"]["started"], 1600)

    def test_r_snakes_run_pays_up_to_200(self) -> None:
        self.assertIsNone(bot.client_point_gate("14", "spend", -10, "R-Snakes"))
        self.assertIsNotNone(bot.client_point_gate("14", "earn", 201, "R-Snakes"))
        self.assertIsNone(bot.client_point_gate("14", "earn", 200, "R-Snakes"))

    def test_orbit_rush_pays_wave_by_wave_up_to_its_cap(self) -> None:
        # The 3D Orbit Rush banks after each cleared wave: several payments in one paid run are fine,
        # up to 500 in total; after that, or with no paid run open, payment is refused.
        self.assertIsNotNone(bot.client_point_gate("11", "earn", 3, "Orbit Rush"))
        self.assertIsNone(bot.client_point_gate("11", "spend", -10, "Orbit Rush"))
        for delta in (2, 3, 5, 40, 150):
            self.assertIsNone(bot.client_point_gate("11", "earn", delta, "Orbit Rush"), delta)
        self.assertIsNone(bot.client_point_gate("11", "earn", 300, "Orbit Rush"))       # 500 in all: the run is closed
        self.assertIsNotNone(bot.client_point_gate("11", "earn", 1, "Orbit Rush"))
        self.assertIsNone(bot.client_point_gate("11", "spend", -10, "Orbit Rush"))      # a new run opens a new 500
        self.assertIsNone(bot.client_point_gate("11", "earn", 4, "Orbit Rush"))
        self.assertIsNotNone(bot.client_point_gate("11", "earn", 497, "Orbit Rush"))



    def test_browser_can_no_longer_claim_slots_or_table_wins(self) -> None:
        self.assertIsNotNone(bot.client_point_gate("9", "spend", -20, "Slots spin"))
        self.assertIsNotNone(bot.client_point_gate("9", "earn", 2240, "Slots win"))
        self.assertIsNotNone(bot.client_point_gate("9", "spend", -25, "Tic Tac Toe"))
        self.assertIsNotNone(bot.client_point_gate("9", "earn", 75, "Tic Tac Toe win"))


if __name__ == "__main__":
    unittest.main()
