import asyncio
import json
import unittest
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

import house_games as hg
import rarible_droid as bot


class RunTicketTest(unittest.TestCase):
    def setUp(self) -> None:
        bot._runs.clear()

    def test_no_run_no_points(self) -> None:
        problem, _run = bot.run_budget_problem("1", "R-Stack", 10, 1000.0)
        self.assertIn("Open the game", problem)

    def test_points_cannot_outpace_the_game(self) -> None:
        bot.start_run("1", "Klondike clear", now=1000.0)
        problem, _ = bot.run_budget_problem("1", "Klondike clear", 60, 1010.0)
        self.assertIsNotNone(problem, "a 60-point clear after 10 seconds is not real")
        problem, run = bot.run_budget_problem("1", "Klondike clear", 60, 1060.0)
        self.assertIsNone(problem)
        run["paid"] += 60
        problem, _ = bot.run_budget_problem("1", "Klondike clear", 60, 1070.0)
        self.assertIsNotNone(problem, "a second clear 10 seconds later is not real")
        problem, _ = bot.run_budget_problem("1", "Klondike clear", 60, 1125.0)
        self.assertIsNone(problem)

    def test_no_total_cap_for_long_play(self) -> None:
        bot.start_run("1", "R-Stack", now=0.0)
        problem, _ = bot.run_budget_problem("1", "R-Stack", 100_000, 10 * 3600.0)
        self.assertIsNone(problem)

    def test_one_game_at_a_time(self) -> None:
        bot.start_run("1", "R-Stack", now=0.0)
        bot.start_run("1", "Pinball", now=600.0)
        # The run just left can still settle queued claims for a moment, for the time it was open.
        problem, _ = bot.run_budget_problem("1", "R-Stack", 400, 620.0)
        self.assertIsNone(problem)
        problem, _ = bot.run_budget_problem("1", "R-Stack", 5000, 620.0)
        self.assertIsNotNone(problem)
        problem, _ = bot.run_budget_problem("1", "R-Stack", 10, 600.0 + bot.RUN_GRACE + 1)
        self.assertIsNotNone(problem)

    def test_gate_uses_the_run(self) -> None:
        for store in (bot._client_earns, bot._run_stakes, bot._run_paid):
            store.clear()
        self.assertIsNotNone(bot.client_point_gate("2", "earn", 20, "Rariman"))
        bot.start_run("2", "Rariman", now=bot.time.time() - 60)
        self.assertIsNone(bot.client_point_gate("2", "earn", 20, "Rariman"))


class SlotsServerTest(unittest.TestCase):
    def test_holds_only_after_a_losing_spin(self) -> None:
        state = hg.fresh_slots()
        self.assertEqual(hg.quote_spin(state, 1)["used"], 0)
        state = {"stops": [3, 3, 3], "holdsAllowed": True, "holdLock": False}
        quote = hg.quote_spin(state, 0b11)
        self.assertEqual(quote["used"], 0b11)
        self.assertEqual(quote["cost"], hg.BASE_BET + 2 * hg.HOLD_FEE)
        self.assertEqual(hg.sanitize_hold(0b111), 0b11)

    def test_top_prize_is_within_the_old_limit(self) -> None:
        top = max(hg.THREE) * hg.BASE_BET + 2 * max(hg.EDGE3) * hg.BASE_BET
        self.assertEqual(top, 2240)


class TableServerTest(unittest.TestCase):
    def test_view_hides_face_down_cards_and_bot_hands(self) -> None:
        table = hg.deal(25)
        view = hg.table_view(table)
        self.assertEqual(view["cells"], [None] * 9)
        self.assertEqual(view["seats"][1]["hole"], [None, None])
        self.assertEqual(view["seats"][0]["hole"], table["seats"][0]["hole"])
        done = hg.apply_fold(table)
        self.assertEqual(hg.table_view(done)["seats"][1]["hole"], table["seats"][1]["hole"])

    def test_hand_plays_to_the_end(self) -> None:
        for _ in range(200):
            table = hg.deal(10)
            while table["phase"] != "done":
                table = hg.apply_call(table) if table["phase"] == "reply" else hg.apply_check(table)
            self.assertLessEqual(table["payout"], table["pot"])
            self.assertEqual(table["open"] if table["seats"][0]["folded"] else 9, table["open"])


class HouseEndpointTest(unittest.TestCase):
    """Drives the real HTTP handlers with a fake ledger."""

    def setUp(self) -> None:
        self.balance = {"1": 1000}
        self.ledger: list[tuple[str, int, str, str]] = []

    def award(self, uid: str, delta: int, reason: str, kind: str) -> int:
        if kind == "spend" and self.balance[uid] + delta < 0:
            raise ValueError("insufficient")
        self.balance[uid] += delta
        self.ledger.append((uid, delta, reason, kind))
        return self.balance[uid]

    async def call(self, client: TestClient, path: str, **body) -> tuple[int, dict]:
        res = await client.post(path, json={"discord_id": "1", "t": "1", "s": "x", **body})
        return res.status, await res.json()

    def run_with_client(self, scenario) -> None:
        async def go() -> None:
            app = web.Application()
            roles = mock.AsyncMock()
            hg.register(app, lambda *_a: True, self.award, lambda uid: {"points": self.balance.get(uid, 0)}, roles)
            async with TestClient(TestServer(app)) as client:
                await scenario(client)

        asyncio.run(go())

    def test_slots_spin_charges_and_pays_on_the_server(self) -> None:
        async def scenario(client: TestClient) -> None:
            for _ in range(30):
                status, body = await self.call(client, "/v1/games/reels", action="spin", hold=0)
                self.assertEqual(status, 200)
                self.assertEqual(body["points"], self.balance["1"])
            spent = sum(-d for _u, d, r, _k in self.ledger if r == "Slots spin")
            won = sum(d for _u, d, r, _k in self.ledger if r == "Slots win")
            self.assertEqual(self.balance["1"], 1000 - spent + won)
            self.assertEqual(spent, 30 * hg.BASE_BET)

        self.run_with_client(scenario)

    def test_slots_refuse_when_broke(self) -> None:
        self.balance["1"] = 5

        async def scenario(client: TestClient) -> None:
            status, body = await self.call(client, "/v1/games/reels", action="spin")
            self.assertEqual(status, 400)
            self.assertEqual(self.balance["1"], 5)

        self.run_with_client(scenario)

    def test_table_hand_is_paid_by_the_server(self) -> None:
        async def scenario(client: TestClient) -> None:
            status, body = await self.call(client, "/v1/games/table", action="deal", stake=25)
            self.assertEqual(status, 200)
            self.assertEqual(body["table"]["cells"], [None] * 9)
            status, _ = await self.call(client, "/v1/games/table", action="deal", stake=25)
            self.assertEqual(status, 400, "cannot deal over an open hand")
            table = body["table"]
            while table["phase"] != "done":
                action = "call" if table["phase"] == "reply" else "check"
                status, body = await self.call(client, "/v1/games/table", action=action)
                self.assertEqual(status, 200)
                table = body["table"]
            paid = sum(d for _u, d, r, _k in self.ledger if r == "Tic Tac Toe win")
            self.assertEqual(paid, table["payout"])
            status, _ = await self.call(client, "/v1/games/table", action="bet")
            self.assertEqual(status, 400, "no moves after the hand ends")

        self.run_with_client(scenario)


class FakeQuery:
    def __init__(self, db, table):
        self.db, self.table, self.filters, self.rows = db, table, [], None

    def select(self, *_a, **_k):
        return self

    def eq(self, key, value):
        self.filters.append((key, value))
        return self

    def limit(self, _n):
        return self

    def upsert(self, row, **_k):
        self.rows = ("upsert", row)
        return self

    def insert(self, rows):
        self.rows = ("insert", rows)
        return self

    def execute(self):
        store = self.db.setdefault(self.table, [])
        if self.rows and self.rows[0] == "insert":
            for row in self.rows[1]:
                if any(r["raffle_id"] == row["raffle_id"] and r["ticket"] == row["ticket"] for r in store):
                    raise ValueError("duplicate ticket")
            store.extend(self.rows[1])
            return mock.Mock(data=self.rows[1])
        if self.rows:
            return mock.Mock(data=[self.rows[1]])
        found = [r for r in store if all(str(r.get(k)) == str(v) for k, v in self.filters)]
        return mock.Mock(data=found, count=len(found))


class RaffleRulesTest(unittest.TestCase):
    def setUp(self) -> None:
        self.db = {"raffles": [{"id": "r1", "title": "Prize", "role_id": None, "ends_at": "2999-01-01T00:00:00+00:00", "status": "open"}],
                   "profiles": [], "raffle_tickets": []}
        fake = mock.Mock()
        fake.table = lambda name: FakeQuery(self.db, name)
        self.balance = 1000
        self.patches = [
            mock.patch.object(bot, "supabase", lambda: fake),
            mock.patch.object(bot, "award", self.award),
        ]
        for patch in self.patches:
            patch.start()

    def tearDown(self) -> None:
        for patch in self.patches:
            patch.stop()

    def award(self, _uid, delta, _reason, kind):
        if kind == "spend" and self.balance + delta < 0:
            raise ValueError("insufficient")
        self.balance += delta
        return self.balance

    def test_tickets_cost_100_everywhere(self) -> None:
        status, body = asyncio.run(bot.buy_raffle_tickets("7", "r1", 3, "Ana"))
        self.assertEqual(status, 200)
        self.assertEqual(self.balance, 700)
        self.assertEqual((body["first"], body["last"]), (1, 3))

    def test_closed_raffle_and_ticket_limit(self) -> None:
        self.db["raffles"][0]["ends_at"] = "2000-01-01T00:00:00+00:00"
        status, _ = asyncio.run(bot.buy_raffle_tickets("7", "r1", 1))
        self.assertEqual(status, 400)
        self.db["raffles"][0]["ends_at"] = "2999-01-01T00:00:00+00:00"
        status, _ = asyncio.run(bot.buy_raffle_tickets("7", "r1", 21))
        self.assertEqual(status, 400)
        self.assertEqual(self.balance, 1000)

    def test_not_enough_points(self) -> None:
        self.balance = 50
        status, _ = asyncio.run(bot.buy_raffle_tickets("7", "r1", 1))
        self.assertEqual(status, 400)
        self.assertEqual(self.db["raffle_tickets"], [])


if __name__ == "__main__":
    unittest.main()
