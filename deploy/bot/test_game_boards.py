"""Per-game boards: which scores are accepted, and how the boards rank."""
import unittest

import game_boards as gb


def runs_for(game: str, started: float, ended: float | None = None, key: str = "current"):
    run = {"game": game, "started": started, "paid": 0}
    if ended is not None:
        run["ended"] = ended
    return {"1": {key: run}}


class Checks(unittest.TestCase):
    def setUp(self) -> None:
        gb._last.clear()

    def test_needs_the_game_open(self) -> None:
        self.assertIsNotNone(gb.check("1", "pinball", 5_000, None, {}, 1000))
        self.assertIsNotNone(gb.check("1", "pinball", 5_000, None, runs_for("Rariman", 0), 1000))
        self.assertIsNone(gb.check("1", "pinball", 5_000, None, runs_for("Pinball", 0), 1000))

    def test_unknown_games_and_bad_scores(self) -> None:
        runs = runs_for("Rariman", 0)
        self.assertIsNotNone(gb.check("1", "the-abyss", 10, None, runs, 1000))
        for bad in (0, -5, 3.5, "100", True, None, [100], {"score": 1}):
            self.assertIsNotNone(gb.check("1", "rariman", bad, None, runs, 1000), repr(bad))

    def test_short_games_and_impossible_scores(self) -> None:
        self.assertIsNotNone(gb.check("1", "rariman", 50, None, runs_for("Rariman", 995), 1000))      # 5 seconds
        self.assertIsNone(gb.check("1", "rariman", 500 * 60, None, runs_for("Rariman", 940), 1000))   # 60 s at the limit
        self.assertIsNotNone(gb.check("1", "rariman", 500 * 60 + 1, None, runs_for("Rariman", 940), 1000))
        self.assertIsNotNone(gb.check("1", "rariman", 2_000_001, None, runs_for("Rariman", -10**6), 1000))   # above the ceiling

    def test_play_time_is_capped(self) -> None:
        runs = runs_for("R-Snakes", -10**7)                                      # a page left open for months
        self.assertIsNotNone(gb.check("1", "r-snakes", 300 * gb.LONGEST + 1, None, runs, 0))

    def test_a_score_just_after_switching_games_still_counts(self) -> None:
        runs = runs_for("Pinball", 0, ended=500, key="previous")
        self.assertIsNone(gb.check("1", "pinball", 1_000, None, runs, 560))
        self.assertIsNotNone(gb.check("1", "pinball", 1_000, None, runs, 500 + gb.RUN_GRACE + 1))

    def test_one_score_per_game_end(self) -> None:
        runs = runs_for("Pinball", 0)
        self.assertIsNone(gb.check("1", "pinball", 1_000, None, runs, 1000))
        gb.accepted("1", "pinball", 1000)
        self.assertIsNotNone(gb.check("1", "pinball", 1_000, None, runs, 1005))
        self.assertIsNone(gb.check("1", "pinball", 1_000, None, runs, 1000 + gb.GAP))
        self.assertIsNone(gb.check("1", "rariman", 1_000, None, runs_for("Rariman", 0), 1005))   # other games are separate

    def test_a_golf_round_is_a_number_of_strokes_and_takes_minutes(self) -> None:
        runs = runs_for("Rarible Golf", 0)
        for strokes in (18, 28, 36, 81):
            self.assertIsNone(gb.check("1", "rarible-golf", 200 - strokes, None, runs, 1000), strokes)
        for strokes in (17, 9, 1, 82, 120, 199):
            self.assertIsNotNone(gb.check("1", "rarible-golf", 200 - strokes, None, runs, 1000), strokes)
        self.assertIsNotNone(gb.check("1", "rarible-golf", 164, None, runs, 149))       # nine holes in two and a half minutes
        self.assertIsNone(gb.check("1", "rarible-golf", 164, None, runs, 150))
        gb.accepted("1", "rarible-golf", 1000)
        self.assertIsNotNone(gb.check("1", "rarible-golf", 170, None, runs, 1149))      # and so does the next round
        self.assertIsNone(gb.check("1", "rarible-golf", 170, None, runs, 1150))

    def test_a_trickmaster_run_lasts_as_long_as_its_clock(self) -> None:
        runs = runs_for("Trickmaster", 0)
        self.assertIsNone(gb.check("1", "trickmaster", 999_900, None, runs, 128))        # the best run of the test player
        self.assertIsNone(gb.check("1", "trickmaster", 45_000, None, runs, 122))
        self.assertIsNotNone(gb.check("1", "trickmaster", 45_000, None, runs, 60))       # the clock had not run out
        self.assertIsNotNone(gb.check("1", "trickmaster", 2_500_000, None, runs, 125))   # faster than anyone can ride
        self.assertIsNotNone(gb.check("1", "trickmaster", 4_000_001, None, runs, 9_000))
        self.assertIsNotNone(gb.check("1", "trickmaster", 45_000, None, runs_for("Rarible Golf", 0), 300))

    def test_a_boxing_run_cannot_score_faster_than_it_can_be_fought(self) -> None:
        runs = runs_for("Rarible Boxing Stars", 0)
        self.assertIsNone(gb.check("1", "rarible-boxing-stars", 5_600, None, runs, 30))        # a perfect first fight
        self.assertIsNone(gb.check("1", "rarible-boxing-stars", 62_000, None, runs, 900))      # a title won
        self.assertIsNotNone(gb.check("1", "rarible-boxing-stars", 62_000, None, runs, 120))
        self.assertIsNotNone(gb.check("1", "rarible-boxing-stars", 300, None, runs, 19))
        self.assertIsNotNone(gb.check("1", "rarible-boxing-stars", 3_000_001, None, runs, 14_000))
        self.assertIsNotNone(gb.check("1", "rarible-boxing-stars", 5_000, None, runs_for("Rarible Golf", 0), 300))

    def test_dump_guys_counts_wins_only_and_not_too_fast(self) -> None:
        runs = runs_for("Dump Guys", 0)
        self.assertIsNotNone(gb.check("1", "dump-guys", 0, False, runs, 1000))
        self.assertIsNotNone(gb.check("1", "dump-guys", 0, "true", runs, 1000))
        self.assertIsNone(gb.check("1", "dump-guys", 0, True, runs, 1000))
        gb.accepted("1", "dump-guys", 1000)
        self.assertIsNotNone(gb.check("1", "dump-guys", 0, True, runs, 1000 + gb.WIN_GAP - 1))
        self.assertIsNone(gb.check("1", "dump-guys", 0, True, runs, 1000 + gb.WIN_GAP))


class Boards(unittest.TestCase):
    def test_best_scores_and_wins(self) -> None:
        mem = {"profiles": {"1": {"username": "Ann"}, "2": {"username": "Bo", "avatar_url": "javascript:x"}, "3": {"username": "Cy", "banned_until": 10**12}}}
        self.assertTrue(gb.record(None, mem, "1", "pinball", 500, False)["new_best"])
        self.assertFalse(gb.record(None, mem, "1", "pinball", 300, False)["new_best"])
        gb.record(None, mem, "2", "pinball", 900, False)
        gb.record(None, mem, "3", "pinball", 99_999, False)                  # paused: not shown
        rows = gb.board(None, mem, "pinball")
        self.assertEqual([(r["username"], r["best"], r["plays"]) for r in rows], [("Bo", 900, 1), ("Ann", 500, 2)])
        self.assertEqual(rows[0]["avatar_url"], "")
        for _ in range(3):
            gb.record(None, mem, "2", "dump-guys", 0, True)
        gb.record(None, mem, "1", "dump-guys", 0, True)
        self.assertEqual([(r["username"], r["wins"]) for r in gb.board(None, mem, "dump-guys")], [("Bo", 3), ("Ann", 1)])
        self.assertEqual(gb.board(None, mem, "rariman"), [])

    def test_staff_reset(self) -> None:
        mem = {"profiles": {"1": {"username": "Ann"}}}
        gb.record(None, mem, "1", "pinball", 500, False)
        gb.record(None, mem, "1", "rariman", 500, False)
        gb.reset(None, mem, "1", "pinball")
        self.assertEqual([r["game"] for r in mem["game_records"].values()], ["rariman"])
        gb.reset(None, mem, "1", "all")
        self.assertEqual(mem["game_records"], {})


if __name__ == "__main__":
    unittest.main()
