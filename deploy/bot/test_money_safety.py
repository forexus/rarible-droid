"""Points are never lost, paid twice or paid past the daily limit when things overlap or break off.

Run:  cd deploy/bot && python -m pytest -q test_money_safety.py
"""
from __future__ import annotations

import asyncio
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from typing import Any
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

import game_boards
import house_games
import offload
import rarible_droid as bot
import rooms
from test_loop_safety import SlowSupabase, bot_with, signed
from test_security_review import FakeSupabase, run
from test_security_review import setUpModule, tearDownModule  # noqa: F401  (offline guard)

ME = "740000000000000001"
OTHER = "740000000000000002"


class Away(RuntimeError):
    pass


class ShakyDb(FakeSupabase):
    """A database that can go away. `script` names the calls that break: ("insert", "lost") carries the
    call out and loses the reply, ("insert", "failed") does nothing. After it the database is away
    until `back` is set."""

    def __init__(self, call: str = "", how: str = "") -> None:
        super().__init__()
        self.call, self.how, self.away = call, how, False
        self.balances.update({ME: 1_000, OTHER: 1_000})
        self.tables["profiles"] = [{"discord_id": ME, "username": "me"}, {"discord_id": OTHER, "username": "other"}]
        self.tables["raffles"] = [{"id": "r", "title": "R", "status": "open", "role_id": "cap:5|", "ends_at": "2099-01-01T00:00:00+00:00"}]

    def _shaky(self, query: Any, name: Any) -> Any:
        real = query.execute

        def execute() -> Any:
            if self.away:
                raise Away("database away")
            if self.call and name() == self.call:
                self.away, self.call = True, ""
                if self.how == "lost":
                    real()
                raise Away("reply lost")
            return real()

        query.execute = execute
        return query

    def table(self, name: str) -> Any:
        query = super().table(name)
        return self._shaky(query, lambda: query.mode if name == "raffle_tickets" else "")

    def rpc(self, name: str, params: dict[str, Any]) -> Any:
        return self._shaky(super().rpc(name, params), lambda: params.get("p_kind", ""))


class RaffleSalesInAnOutage(unittest.TestCase):
    def setUp(self) -> None:
        patch = mock.patch.dict(bot._open_sales, clear=True)
        patch.start()
        self.addCleanup(patch.stop)

    def state(self, db: FakeSupabase) -> tuple[int, int]:
        return db.balances[ME], len([t for t in db.tables.get("raffle_tickets", []) if t["discord_id"] == ME])

    def buy(self, db: FakeSupabase, count: int = 2, who: str = ME) -> tuple[str, int, int, int]:
        with bot_with(db):
            return run(bot.buy_raffle_tickets(who, "r", count))

    def settle(self, db: FakeSupabase) -> None:
        with bot_with(db):
            run(bot.settle_open_sales())

    def test_points_come_back_when_the_check_fails_too(self) -> None:
        db = ShakyDb("insert", "failed")
        problem, status, *_ = self.buy(db)
        self.assertEqual(status, 503)
        self.assertIn("will not lose points", problem)
        self.settle(db)                                  # still away: nothing is lost, nothing is guessed
        self.assertEqual(self.state(db), (800, 0))
        db.away = False
        for _ in range(3):
            self.settle(db)
        self.assertEqual(self.state(db), (1_000, 0))
        self.assertFalse(bot._open_sales)

    def test_saved_tickets_are_kept_and_not_refunded(self) -> None:
        db = ShakyDb("insert", "lost")
        self.assertEqual(self.buy(db)[1], 503)
        db.away = False
        self.settle(db)
        self.assertEqual(self.state(db), (800, 2))

    def test_a_payment_whose_reply_was_lost_comes_back(self) -> None:
        for how in ("lost", "failed"):
            with self.subTest(how):
                db = ShakyDb("spend", how)
                self.assertEqual(self.buy(db)[1], 503)
                db.away = False
                self.settle(db)
                self.assertEqual(self.state(db), (1_000, 0))

    def test_a_refund_whose_reply_was_lost_is_not_paid_again(self) -> None:
        db = ShakyDb("insert", "failed")
        self.buy(db)
        db.away, db.call, db.how = False, "refund", "lost"
        self.settle(db)
        db.away = False
        self.settle(db)
        self.assertEqual(self.state(db), (1_000, 0))

    def test_buying_again_waits_for_the_open_sale_and_others_are_not_held_up(self) -> None:
        db = ShakyDb("insert", "failed")
        self.buy(db)
        broken, db._shaky = db._shaky, lambda query, _name: query
        with mock.patch.object(bot, "settle_sale", side_effect=Away("still away")):
            self.assertEqual(self.buy(db)[1], 503)
            self.assertEqual(self.buy(db, who=OTHER)[1], 200)    # takes the numbers the lost sale had in mind
        db._shaky, db.away = broken, False
        self.assertEqual(self.buy(db, 3)[0], "")                 # settles the first sale, then sells
        self.assertEqual(self.state(db), (700, 3))
        numbers = [t["ticket"] for t in db.tables["raffle_tickets"]]
        self.assertEqual(len(numbers), len(set(numbers)))

    def test_an_earlier_refund_for_the_same_raffle_does_not_hide_a_new_one(self) -> None:
        db = ShakyDb()
        for _ in range(3):
            db.call, db.how = "insert", "failed"
            self.buy(db)
            db.away = False
            self.settle(db)
        self.assertEqual(self.state(db), (1_000, 0))

    def test_too_few_points(self) -> None:
        db = ShakyDb()
        db.balances[ME] = 100
        problem, status, *_ = self.buy(db)
        self.assertEqual((problem, status, self.state(db)), ("100 points buys one ticket.", 400, (100, 0)))


class DailyLimitUnderLoad(unittest.TestCase):
    def setUp(self) -> None:
        self.db = SlowSupabase(0.03)
        self.db.balances[ME] = 0
        stack = bot_with(self.db)
        stack.__enter__()
        self.addCleanup(stack.__exit__, None, None, None)
        patch = mock.patch.dict(bot._day_casino, clear=True)
        patch.start()
        self.addCleanup(patch.stop)
        now = time.time()
        bot._day_earns[ME], bot._day_casino[ME] = [(now, bot.DAILY_GAME_CAP - 1_000)], []

    def together(self, *jobs: Any) -> list[Any]:
        gate = threading.Barrier(len(jobs))

        def go(job: Any) -> Any:
            gate.wait()
            try:
                return job()
            except Exception as exc:
                return exc
        with ThreadPoolExecutor(len(jobs)) as pool:
            return list(pool.map(go, jobs))

    def test_three_wins_at_once_stay_inside_the_limit(self) -> None:
        paid = self.together(*(lambda r=r: bot.casino_award(ME, 1_000, r, "earn") for r in ("Slots win", "Roulette win", "Blackjack win")))
        self.assertEqual((sum(paid), self.db.balances[ME]), (1_000, 1_000))

    def test_the_first_read_of_the_day_is_shared_too(self) -> None:
        bot._day_earns.clear(); bot._day_casino.clear()
        self.db.tables["point_ledger"] = [{"discord_id": ME, "delta": bot.DAILY_GAME_CAP - 1_000, "reason": "R-Stack", "kind": "earn",
                                           "created_at": bot.datetime.now(bot.timezone.utc).isoformat()}]
        self.together(*(lambda r=r: bot.casino_award(ME, 1_000, r, "earn") for r in ("Slots win", "Roulette win", "Blackjack win")))
        self.assertEqual(self.db.balances[ME], 1_000)

    def test_arcade_tables_and_rewards_together(self) -> None:
        bot.start_run(ME, "R-Stack", now=time.time() - 3_000)
        with mock.patch.object(bot, "client_point_gate", lambda *a: None):   # past the gate, where the race is
            self.together(*[lambda: bot.settle_client_points(ME, "earn", 400, "R-Stack")] * 3,
                          *[lambda: bot.casino_award(ME, 700, "Roulette win", "earn")] * 2,
                          *[lambda: bot.poker_hand_reward(ME)] * 3)
        self.assertLessEqual(self.db.balances[ME], 1_000)
        self.assertGreater(self.db.balances[ME], 600)
        self.assertEqual(bot.day_game_points(ME, time.time()), bot.DAILY_GAME_CAP - 1_000 + self.db.balances[ME])

    def test_a_failed_payment_gives_its_room_back(self) -> None:
        with mock.patch.object(bot, "award", side_effect=Away("away")):
            with self.assertRaises(Away):
                bot.casino_award(ME, 1_000, "Slots win", "earn")
            with self.assertRaises(Away):
                bot.casino_award(ME, -500, "Slots spin", "spend")
            bot.start_run(ME, "R-Stack", now=time.time() - 3_000)
            with mock.patch.object(bot, "client_point_gate", lambda *a: None):
                self.assertIsNotNone(bot.settle_client_points(ME, "earn", 400, "R-Stack")[0])
        self.assertEqual(bot.games_limit_left(ME), 1_000)


class StoppingWhileTablesRun(unittest.TestCase):
    def setUp(self) -> None:
        self.db = SlowSupabase(0.05)
        self.db.balances[ME] = 100_000
        self.db.tables["profiles"] = [{"discord_id": ME, "username": "me", "points": 100_000}]
        for name, value in {"_tables_closed": False, "_stakes_ready": True, "_stakes_written": {}, "_tables_stopped": False}.items():
            patch = mock.patch.object(bot, name, value, create=True); patch.start(); self.addCleanup(patch.stop)
        for tables in (rooms.TABLES, rooms.DROID_TABLES, rooms.BJ_TABLES, rooms.BJ_SOLO, house_games.OPEN_TABLES):
            patch = mock.patch.dict(tables, clear=True); patch.start(); self.addCleanup(patch.stop)
        patch = mock.patch.object(rooms, "WHEEL", rooms.Roulette()); patch.start(); self.addCleanup(patch.stop)

    def stop_during_a_payout(self, game: str) -> dict[str, Any]:
        """ME presses Leave and the bot is told to stop while that payout is still in the database.
        OTHER stays seated. The tables tick all along."""
        self.db.balances[OTHER] = 100_000
        self.db.tables["profiles"].append({"discord_id": OTHER, "username": "other", "points": 100_000})
        paying, answered = threading.Event(), threading.Event()
        self.closed_on: set[str] = set()

        def award(pid: str, delta: int, reason: str, kind: str) -> int:
            if delta > 0 and pid == ME and not paying.is_set():
                paying.set()
                answered.wait(5)
            return bot.award(pid, delta, reason, kind)

        async def go() -> dict[str, Any]:
            app = web.Application()
            app.router.add_post("/v1/rooms", bot.http_room)
            async with TestClient(TestServer(app)) as http:
                async def ask(who: str, **body: Any) -> dict[str, Any]:
                    return await (await http.post("/v1/rooms", json=signed(who, game=game, **body))).json()
                table = await ask(ME, action="open", seat=0)
                self.assertTrue(table["ok"], table)
                self.assertTrue((await ask(OTHER, action="sit", code=table["code"], seat=2))["ok"])
                self.assertLess(self.db.balances[ME], 100_000)
                await bot.save_stakes_once()
                self.assertEqual(len(self.db.tables["open_stakes"]), 2)
                for held in [*rooms.TABLES.values(), *rooms.BJ_TABLES.values()]:
                    real = held.close
                    held.close = lambda real=real: (self.closed_on.add(threading.current_thread().name), real())
                leaving = asyncio.create_task(ask(ME, action="leave", code=table["code"]))
                await offload.off(paying.wait, 5)
                threading.Timer(0.3, answered.set).start()
                ticking = asyncio.create_task(bot.room_loop())
                await bot.stop_cleanly()
                await leaving
                self.after = (self.db.balances[ME], self.db.balances[OTHER])
                late = await ask(ME, action="open", seat=0)
                ticking.cancel()
                return late

        with bot_with(self.db), mock.patch.object(bot.client, "close", mock.AsyncMock()), mock.patch.object(rooms, "SETTLE", award), \
                mock.patch.object(rooms, "CASINO", None):
            return run(go())

    def test_a_seat_is_paid_once_and_nothing_moves_afterwards(self) -> None:
        for game in ("poker", "blackjack"):
            with self.subTest(game):
                self.setUp()
                late = self.stop_during_a_payout(game)
                self.assertEqual(self.after, (100_000, 100_000))
                self.assertEqual(self.db.tables.get("open_stakes", []), [], "the next start would pay them again")
                self.assertFalse(late["ok"], "a table opened after the bot had paid everybody out")
                self.assertTrue(self.closed_on and all(name.startswith("tables") for name in self.closed_on), self.closed_on)


class ScoresKeepTheLoopFree(unittest.TestCase):
    def test_posting_and_removing_scores(self) -> None:
        seen: dict[str, bool] = {}

        async def go() -> tuple[list[int], float]:
            loop_thread = threading.get_ident()

            def slow_signature(*_a: Any) -> bool:
                seen["on the loop"] = seen.get("on the loop", False) or threading.get_ident() == loop_thread
                time.sleep(0.4)
                return True
            app = web.Application()
            game_boards.register(app, signature_ok=slow_signature, staff_request=mock.AsyncMock(return_value=True), supabase=lambda: None,
                                 runs={ME: {"current": {"game": "R-Stack", "started": time.time() - 600}}}, shared_read=bot.shared_read,
                                 forget=lambda _k: None, mem=lambda: {})
            worst = 0.0
            async with TestClient(TestServer(app)) as http:
                jobs = [asyncio.create_task(http.post("/v1/scores", json={"discord_id": ME, "game": "r-stack", "score": 500})),
                        asyncio.create_task(http.post("/v1/scores/reset", json={"discord_id": ME, "target": ME, "game": "r-stack"}))]
                while not all(job.done() for job in jobs):
                    started = time.perf_counter()
                    await asyncio.sleep(0.02)
                    worst = max(worst, time.perf_counter() - started - 0.02)
                return [job.result().status for job in jobs], worst

        game_boards._last.clear()
        statuses, worst = run(go())
        self.assertEqual(statuses, [200, 200])
        self.assertFalse(seen["on the loop"])
        self.assertLess(worst, 0.2)


if __name__ == "__main__":
    unittest.main()
