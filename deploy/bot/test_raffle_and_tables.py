"""Raffle tickets follow one set of rules everywhere, and tables never take unprotected stakes."""
from __future__ import annotations

import time
import unittest
from types import SimpleNamespace
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

import house_games
import rarible_droid as bot
import rooms
from test_loop_safety import bot_with, signed
from test_security_review import FakeSupabase, run
from test_security_review import setUpModule, tearDownModule  # noqa: F401  (offline guard)

ME = "730000000000000001"
LATER = "2099-01-01T00:00:00+00:00"
BANK = 100_000   # enough for a buy-in at a poker and a blackjack points table


class RaffleRules(unittest.TestCase):
    def setUp(self) -> None:
        self.db = FakeSupabase()
        self.db.balances[ME] = 1_000
        self.db.tables["profiles"] = [{"discord_id": ME, "username": "me"}]

    def raffle(self, **changes) -> None:
        self.db.tables["raffles"] = [{"id": "r", "title": "R", "status": "open", "role_id": "cap:5|", "ends_at": LATER, **changes}]

    def buy_in_discord(self, count: int) -> str:
        said: list[str] = []
        async def send(text, ephemeral=False): said.append(text)
        talk = SimpleNamespace(user=SimpleNamespace(id=int(ME), display_name="me"),
                               response=SimpleNamespace(defer=mock.AsyncMock(), send_message=send),
                               followup=SimpleNamespace(send=send))
        with bot_with(self.db), mock.patch.object(bot, "limited", lambda *a, **k: True):
            run(bot.raffle_buy.callback(talk, "r", count))
        return said[-1]

    def tickets(self) -> int:
        return len(self.db.tables.get("raffle_tickets", []))

    def test_discord_charges_the_website_price(self) -> None:
        self.raffle()
        self.assertIn("Tickets 1–2", self.buy_in_discord(2))
        self.assertEqual((self.db.balances[ME], self.tickets()), (800, 2))

    def test_buying_then_removing_makes_no_profit(self) -> None:
        self.raffle()
        self.buy_in_discord(3)
        bot_db = self.db
        with bot_with(bot_db):
            self.assertTrue(bot.remove_raffle(bot_db, "r"))
        self.assertEqual(self.db.balances[ME], 1_000)

    def test_discord_follows_limit_role_closing_and_status(self) -> None:
        for changes, count in (({}, 6), ({"role_id": "cap:5|vip"}, 1), ({"ends_at": "2020-01-01T00:00:00+00:00"}, 1), ({"status": "drawn"}, 1)):
            with self.subTest(changes=changes, count=count):
                self.raffle(**changes)
                self.buy_in_discord(count)
                self.assertEqual((self.db.balances[ME], self.tickets()), (1_000, 0))

    def test_points_come_back_when_tickets_cannot_be_saved(self) -> None:
        self.raffle()
        real = self.db.table
        def table(name):
            query = real(name)
            if name == "raffle_tickets":
                query.insert = mock.Mock(side_effect=RuntimeError("database away"))
            return query
        self.db.table = table
        self.assertIn("returned", self.buy_in_discord(2))
        self.assertEqual((self.db.balances[ME], self.tickets()), (1_000, 0))


class TablesNeedProtection(unittest.TestCase):
    def setUp(self) -> None:
        self.db = FakeSupabase()
        self.db.balances[ME] = BANK
        self.db.tables["profiles"] = [{"discord_id": ME, "username": "me", "points": BANK}]
        for name, value in {"_tables_closed": False, "_stakes_failing_since": 0.0, "_stakes_error": "", "_staff_told_closed": False,
                            "_stakes_ready": False, "_stakes_written": {}}.items():
            patch = mock.patch.object(bot, name, value); patch.start(); self.addCleanup(patch.stop)
        for tables in (rooms.TABLES, rooms.DROID_TABLES, rooms.BJ_TABLES, rooms.BJ_SOLO):
            patch = mock.patch.dict(tables, clear=True); patch.start(); self.addCleanup(patch.stop)
        patch = mock.patch.object(rooms, "WHEEL", rooms.Roulette()); patch.start(); self.addCleanup(patch.stop)
        patch = mock.patch.dict(house_games.OPEN_TABLES, clear=True); patch.start(); self.addCleanup(patch.stop)

    def ask(self, *asks):
        async def go():
            app = web.Application()
            app.router.add_post("/v1/rooms", bot.http_room)
            house_games.register(app, bot.signature_ok, bot.award, bot.profile_row, bot.check_recorded_game_roles, bot.tables_closed)
            async with TestClient(TestServer(app)) as http:
                return [await (await http.post(path, json=signed(ME, points=BANK, **body))).json() for path, body in asks]
        with bot_with(self.db):
            return run(go())

    STAKES = (("/v1/rooms", {"game": "poker", "action": "open", "seat": 0}),
              ("/v1/rooms", {"game": "blackjack", "action": "open", "seat": 0}),
              ("/v1/rooms", {"game": "roulette", "action": "bet", "spot": "red", "amount": rooms.BET}),
              ("/v1/games/table", {"action": "deal", "stake": 10}))

    def test_closed_tables_take_nothing(self) -> None:
        bot.stakes_failed(RuntimeError("no table open_stakes"), grace=0)
        for reply in self.ask(*self.STAKES):
            self.assertFalse(reply["ok"])
            self.assertIn("closed for now", reply["error"])
        self.assertEqual(self.db.balances[ME], BANK)

    def test_open_tables_take_stakes(self) -> None:
        for reply in self.ask(*self.STAKES):
            self.assertTrue(reply["ok"], reply.get("error"))
        self.assertLess(self.db.balances[ME], BANK)

    def test_a_seated_player_can_leave_with_their_chips(self) -> None:
        code = self.ask(self.STAKES[0])[0]["code"]
        self.assertLess(self.db.balances[ME], BANK)
        bot.stakes_failed(RuntimeError("away"), grace=0)
        self.ask(("/v1/rooms", {"game": "poker", "action": "leave", "code": code}))
        self.assertEqual(self.db.balances[ME], BANK)

    def test_closes_after_the_grace_period_and_reopens_by_itself(self) -> None:
        async def failing_then_working():
            with mock.patch.object(bot, "refund_left_stakes", side_effect=RuntimeError("missing")):
                await bot.save_stakes_once()
                self.assertFalse(bot._tables_closed, "one failure is not enough")
                bot._stakes_failing_since = time.time() - bot.STAKES_GRACE
                await bot.save_stakes_once()
                self.assertTrue(bot._tables_closed)
            await bot.save_stakes_once()
            self.assertFalse(bot._tables_closed)
        with bot_with(self.db):
            run(failing_then_working())

    def test_staff_are_told_once_each_way(self) -> None:
        channel = SimpleNamespace(send=mock.AsyncMock())
        async def go():
            for closed in (True, True, False, False):
                bot._tables_closed = closed
                await bot.tell_staff_about_tables()
        with mock.patch.object(bot.client, "is_ready", lambda: True), \
                mock.patch.object(bot, "audience_admin_channel", mock.AsyncMock(return_value=channel)):
            run(go())
        self.assertEqual(channel.send.await_count, 2)
        self.assertIn("open-stakes.sql", channel.send.await_args_list[0].args[0])


if __name__ == "__main__":
    unittest.main()
