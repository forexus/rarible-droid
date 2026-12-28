"""Daily boards: the 23:00 UTC day change, the ranking, and the prizes for the top three."""
import asyncio
import time
import unittest
from datetime import datetime, timezone
from unittest import mock

from aiohttp import web

import game_boards as gb


def at(text: str) -> float:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc).timestamp()


class Days(unittest.TestCase):
    def test_the_day_changes_at_23_utc(self) -> None:
        self.assertEqual(gb.board_day(at("2026-12-12 22:59:59")), "2026-12-12")
        self.assertEqual(gb.board_day(at("2026-12-12 23:00:00")), "2026-12-13")
        self.assertEqual(gb.board_day(at("2026-12-31 23:30:00")), "2027-01-01")
        self.assertEqual(gb.day_ends("2026-12-13"), "2026-12-13T23:00:00+00:00")

    def test_only_recent_real_days_can_be_asked_for(self) -> None:
        now = at("2026-12-12 12:00:00")
        self.assertEqual(gb.valid_day("2026-12-12", now), "2026-12-12")
        self.assertEqual(gb.valid_day("2026-11-01", now), "2026-11-01")
        for bad in ("2026-12-13", "2026-01-01", "2026-13-40", "yesterday", None, 20261212, "2026-12-12; drop"):
            self.assertIsNone(gb.valid_day(bad, now), repr(bad))


class Boards(unittest.TestCase):
    def setUp(self) -> None:
        self.mem = {"profiles": {str(i): {"username": f"m{i}"} for i in range(1, 7)}}
        self.paid: list[tuple] = []

    def award(self, who: str, points: int, reason: str, kind: str) -> None:
        self.paid.append((who, points, reason, kind))

    def play(self, who: str, game: str, score: int, when: str, win: bool = False) -> None:
        gb._mem_record(self.mem, who, game, score, win, at(when))

    def test_a_score_counts_for_its_own_day_and_for_all_time(self) -> None:
        self.play("1", "pinball", 500, "2026-12-11 10:00:00")
        self.play("1", "pinball", 300, "2026-12-11 23:10:00")      # already the 12th
        self.play("2", "pinball", 400, "2026-12-12 09:00:00")
        self.assertEqual([(r["discord_id"], r["best"]) for r in gb.board(None, self.mem, "pinball", "2026-12-11")], [("1", 500)])
        self.assertEqual([(r["discord_id"], r["best"]) for r in gb.board(None, self.mem, "pinball", "2026-12-12")], [("2", 400), ("1", 300)])
        self.assertEqual([(r["discord_id"], r["best"]) for r in gb.board(None, self.mem, "pinball")], [("1", 500), ("2", 400)])

    def test_the_top_three_are_paid_once(self) -> None:
        for who, score, when in (("1", 500, "10:00"), ("2", 900, "11:00"), ("3", 700, "12:00"), ("4", 100, "13:00"), ("5", 700, "14:00"), ("1", 800, "15:00")):
            self.play(who, "r-snakes", score, f"2026-12-10 {when}:00")
        self.mem["profiles"]["2"]["banned_until"] = time.time() + 3600          # paused: no prize
        with mock.patch.object(gb, "board_day", return_value="2026-12-12"):
            paid = gb.settle(None, self.mem, "2026-12-10", self.award)
            again = gb.settle(None, self.mem, "2026-12-10", self.award)
        self.assertEqual([(p["place"], p["discord_id"], p["points"]) for p in paid], [(1, "1", 5000), (2, "3", 2500), (3, "5", 1250)])   # 3 reached 700 before 5
        self.assertEqual(again, [])
        self.assertEqual(self.paid, [("1", 5000, "Daily prize: R-Snakes", "earn"), ("3", 2500, "Daily prize: R-Snakes", "earn"), ("5", 1250, "Daily prize: R-Snakes", "earn")])
        self.assertEqual([(p["place"], p["username"], p["score"]) for p in gb.prizes(None, self.mem, "r-snakes", "2026-12-10")], [(1, "m1", 800), (2, "m3", 700), (3, "m5", 700)])

    def test_every_game_pays_its_own_prizes_and_dump_guys_counts_wins(self) -> None:
        self.play("1", "pinball", 5000, "2026-12-10 10:00:00")
        for who in ("2", "2", "3"):
            self.play(who, "dump-guys", 0, "2026-12-10 11:00:00", win=True)
        with mock.patch.object(gb, "board_day", return_value="2026-12-11"):
            paid = gb.settle(None, self.mem, "2026-12-10", self.award)
        self.assertEqual(sorted((p["game"], p["place"], p["discord_id"], p["score"]) for p in paid), [("dump-guys", 1, "2", 2), ("dump-guys", 2, "3", 1), ("pinball", 1, "1", 5000)])

    def test_curling_legends_has_no_leaderboard(self) -> None:
        # no board, daily or all time, and so no daily prize: its scores are not kept at all
        self.assertNotIn("curling-legends", gb.GAMES)
        self.assertEqual(gb.check("1", "curling-legends", 13350, False, {}, time.time()), "Unknown game.")

    def test_trickmaster_has_a_board_and_no_prizes(self) -> None:
        for who, score in (("1", 9_400), ("2", 61_250), ("3", 30_000), ("1", 44_100)):
            self.play(who, "trickmaster", score, "2026-12-28 10:00:00")
        self.assertEqual([(r["discord_id"], r["best"]) for r in gb.board(None, self.mem, "trickmaster")], [("2", 61_250), ("1", 44_100), ("3", 30_000)])
        with mock.patch.object(gb, "board_day", return_value="2026-12-30"):
            self.assertEqual(gb.settle(None, self.mem, "2026-12-28", self.award), [])
        self.assertEqual(self.paid, [])

    def test_rarible_boxing_stars_has_a_board_and_no_prizes(self) -> None:
        for who, score in (("1", 9_400), ("2", 61_250), ("3", 30_000), ("1", 44_100)):
            self.play(who, "rarible-boxing-stars", score, "2026-12-28 10:00:00")
        self.assertEqual([(r["discord_id"], r["best"]) for r in gb.board(None, self.mem, "rarible-boxing-stars")], [("2", 61_250), ("1", 44_100), ("3", 30_000)])
        with mock.patch.object(gb, "board_day", return_value="2026-12-30"):
            self.assertEqual(gb.settle(None, self.mem, "2026-12-28", self.award), [])
        self.assertEqual(self.paid, [])

    def test_rarible_golf_has_a_board_and_no_prizes(self) -> None:
        for who, strokes in (("1", 40), ("2", 33), ("3", 36), ("1", 35)):
            self.play(who, "rarible-golf", 200 - strokes, "2026-12-10 10:00:00")
        self.assertEqual([(r["discord_id"], 200 - r["best"]) for r in gb.board(None, self.mem, "rarible-golf")], [("2", 33), ("1", 35), ("3", 36)])
        self.assertEqual(len(gb.board(None, self.mem, "rarible-golf", "2026-12-10")), 3)
        with mock.patch.object(gb, "board_day", return_value="2026-12-12"):
            self.assertEqual(gb.settle(None, self.mem, "2026-12-10", self.award), [])
        self.assertEqual(self.paid, [])

    def test_an_open_day_is_never_paid(self) -> None:
        self.play("1", "pinball", 5000, "2026-12-10 10:00:00")
        with mock.patch.object(gb, "board_day", return_value="2026-12-10"):
            self.assertEqual(gb.settle(None, self.mem, "2026-12-10", self.award), [])
        self.assertEqual(self.paid, [])

    def test_a_removed_score_leaves_the_daily_board_too(self) -> None:
        self.play("1", "pinball", 5000, "2026-12-10 10:00:00")
        gb.reset(None, self.mem, "1", "pinball")
        self.assertEqual(gb.board(None, self.mem, "pinball", "2026-12-10"), [])
        self.assertEqual(gb.board(None, self.mem, "pinball"), [])

    def test_the_prize_does_not_count_as_a_timed_game(self) -> None:
        # the 20,000 a day limit is for points earned by playing; a prize must not be read as a game run
        self.assertNotIn(gb.PRIZE_REASON + "Pinball", {spec["run"] for spec in gb.GAMES.values()})


class Http(unittest.IsolatedAsyncioTestCase):
    async def test_the_daily_board_answer_and_the_payout_task(self) -> None:
        mem = {"profiles": {"1": {"username": "ann"}, "2": {"username": "bo"}}}
        paid: list[tuple] = []
        cache: dict = {}

        async def shared_read(key, ttl, compute):
            if key not in cache:
                cache[key] = compute()
            return cache[key]

        app = web.Application()
        gb.register(app, signature_ok=lambda *a: True, staff_request=None, supabase=lambda: None, runs={}, shared_read=shared_read,
                    forget=lambda key: cache.pop(key, None), mem=lambda: mem, award=lambda *a: paid.append(a))
        today = gb.board_day()
        yesterday = gb.board_day(time.time() - 86400)
        gb._mem_record(mem, "1", "pinball", 700, False, time.time() - 86400)
        gb._mem_record(mem, "2", "pinball", 900, False, time.time() - 86400)
        gb._mem_record(mem, "1", "pinball", 50, False)
        await app[gb.PAY_KEY]()          # the bot's own task may have paid first; either way it is paid once
        self.assertEqual(await app[gb.PAY_KEY](), [])
        self.assertEqual([p[:2] for p in paid], [("2", 5000), ("1", 2500)])

        handler = next(r.handler for r in app.router.routes() if r.resource.canonical == "/v1/game-board")

        class Req:
            def __init__(self, body): self.body = body
            async def json(self): return self.body

        import json
        answer = json.loads((await handler(Req({"game": "pinball", "period": "daily"}))).text)
        self.assertEqual((answer["period"], answer["day"], answer["open"], answer["prizes"]), ("daily", today, True, [5000, 2500, 1250]))
        self.assertEqual([r["best"] for r in answer["rows"]], [50])

        # prizes switched off: the board is still shown, nobody is paid and no prizes are advertised
        quiet = web.Application()
        gb.register(quiet, signature_ok=lambda *a: True, staff_request=None, supabase=lambda: None, runs={}, shared_read=shared_read,
                    forget=lambda key: cache.pop(key, None), mem=lambda: mem, award=None)
        before = len(paid)
        self.assertEqual(await quiet[gb.PAY_KEY](), [])
        self.assertEqual(len(paid), before)
        handler = next(r.handler for r in quiet.router.routes() if r.resource.canonical == "/v1/game-board")
        answer = json.loads((await handler(Req({"game": "pinball", "period": "daily"}))).text)
        self.assertEqual((answer["prizes"], [r["best"] for r in answer["rows"]]), ([], [50]))
        self.assertEqual((answer["paid_day"], [(p["place"], p["username"], p["points"]) for p in answer["paid"]]), (yesterday, [(1, "bo", 5000), (2, "ann", 2500)]))
        past = json.loads((await handler(Req({"game": "pinball", "period": "daily", "day": yesterday}))).text)
        self.assertEqual((past["open"], [r["best"] for r in past["rows"]], len(past["paid"])), (False, [900, 700], 2))
        self.assertEqual((await handler(Req({"game": "pinball", "period": "daily", "day": "1999-01-01"}))).status, 400)
        everything = json.loads((await handler(Req({"game": "pinball"}))).text)
        self.assertEqual((everything["period"], [r["best"] for r in everything["rows"]]), ("all", [900, 700]))


if __name__ == "__main__":
    unittest.main()
