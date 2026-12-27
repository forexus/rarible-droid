import threading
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

    def test_casino_counts_as_net_from_w50(self) -> None:
        now = datetime(2026, 12, 15, 12, tzinfo=timezone.utc)
        day = lambda d, h=12: datetime(2026, 12, d, h, tzinfo=timezone.utc).timestamp()
        rows = [
            # W50: big gross roulette wins but only +300 net
            {"discord_id": "gambler", "delta": -1000, "kind": "spend", "reason": "Roulette stake", "at": day(8, 10)},
            {"discord_id": "gambler", "delta": 1200, "kind": "earn", "reason": "Roulette win", "at": day(8, 11)},
            {"discord_id": "gambler", "delta": 100, "kind": "refund", "reason": "Roulette stake", "at": day(8, 11)},
            {"discord_id": "gambler", "delta": 50, "kind": "earn", "reason": "Pinball", "at": day(8, 12)},
            {"discord_id": "player", "delta": 400, "kind": "earn", "reason": "Pinball", "at": day(9)},
            # a casino loser keeps his game points, never goes below them
            {"discord_id": "loser", "delta": -900, "kind": "spend", "reason": "Slots spin", "at": day(9)},
            {"discord_id": "loser", "delta": 200, "kind": "earn", "reason": "Rariman", "at": day(9)},
            # W49 keeps the old rule: gross wins
            {"discord_id": "old", "delta": -1000, "kind": "spend", "reason": "Roulette stake", "at": day(1)},
            {"discord_id": "old", "delta": 3000, "kind": "earn", "reason": "Roulette win", "at": day(1)},
        ]
        winners = {row["week"]: row for row in bot.winners_from_rows(rows, now, 2)}
        self.assertEqual(winners["2026-W50"]["discord_id"], "player")
        self.assertEqual(winners["2026-W50"]["points"], 400)
        self.assertEqual(winners["2026-W49"]["points"], 3000)

    def test_memory_award_uses_casino_net(self) -> None:
        mem = bot.Memory.__new__(bot.Memory)
        mem.lock = threading.RLock()
        mem.data = {"profiles": {}, "ledger": []}
        mem.save = lambda: None
        mem.profile("5")["points"] = 10_000
        mem.award("5", -1000, "Roulette stake", "spend")
        mem.award("5", 700, "Roulette win", "earn")
        self.assertEqual(mem.data["profiles"]["5"]["weekly_points"], 0)
        mem.award("5", 500, "Roulette win", "earn")
        mem.award("5", 100, "Roulette stake", "refund")
        self.assertEqual(mem.data["profiles"]["5"]["weekly_points"], 300)
        mem.award("5", -200, "Roulette stake", "spend")
        mem.award("5", 40, "Pinball", "earn")
        self.assertEqual(mem.data["profiles"]["5"]["weekly_points"], 140)
        self.assertEqual(mem.data["profiles"]["5"]["weekly_casino_net"], 100)


if __name__ == "__main__":
    unittest.main()
