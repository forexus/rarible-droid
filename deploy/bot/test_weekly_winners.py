import unittest
from datetime import datetime, timezone

import rarible_droid as bot

NOW = datetime(2026, 11, 9, 15, tzinfo=timezone.utc)


def at(day: int, hour: int = 12) -> float:
    return datetime(2026, 11, day, hour, tzinfo=timezone.utc).timestamp()


class WeeklyWinnerTest(unittest.TestCase):
    def test_week_key_matches_iso(self) -> None:
        for day in range(1, 28):
            moment = datetime(2026, 11, day, 8, tzinfo=timezone.utc)
            year, week, _ = moment.isocalendar()
            self.assertEqual(bot.week_key(moment), f"{year}-W{week:02d}")

    def test_finished_weeks_only(self) -> None:
        rows = [
            {"discord_id": "1", "delta": 10, "kind": "earn", "at": at(3)},
            {"discord_id": "2", "delta": 40, "kind": "earn", "at": at(4)},
            {"discord_id": "2", "delta": -5, "kind": "spend", "at": at(4, 13)},
            {"discord_id": "9", "delta": 80, "kind": "admin", "at": at(5)},
            {"discord_id": "1", "delta": 100, "kind": "earn", "at": at(9, 10)},
        ]
        winners = bot.winners_from_rows(rows, NOW, 25)
        self.assertEqual(len(winners), 25)
        self.assertEqual(winners[0]["week"], "2026-W45")
        self.assertEqual(winners[0]["discord_id"], "2")
        self.assertEqual(winners[0]["points"], 40)
        self.assertTrue(all(row["week"] != "2026-W46" for row in winners))
        self.assertEqual(winners[1]["points"], 0)

    def test_tie_goes_to_whoever_got_there_first(self) -> None:
        rows = [
            {"discord_id": "late", "delta": 20, "kind": "earn", "at": at(5, 18)},
            {"discord_id": "early", "delta": 20, "kind": "earn", "at": at(5, 9)},
        ]
        winners = bot.winners_from_rows(rows, NOW, 1)
        self.assertEqual(winners[0]["discord_id"], "early")
        self.assertEqual(winners[0]["points"], 20)
        self.assertEqual(winners[0]["tied"], 1)


if __name__ == "__main__":
    unittest.main()
