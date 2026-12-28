"""H2, whole bot: no database call may run on the event loop (see offload.py).

One event loop carries Discord, every web request and every timer. The static test reads the
source, so a new handler that calls the database directly fails here. The live test serves the
real handlers over a slow fake database. The race tests cover what the single loop used to
guarantee for free: one member's claims, and one raffle's sales, never interleave.

Run:  cd deploy/bot && python -m pytest -q test_loop_safety.py
"""
from __future__ import annotations

import ast
import asyncio
import contextlib
import hashlib
import hmac
import threading
import time
import unittest
from pathlib import Path
from typing import Any
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

import house_games
import offload
import rarible_droid as bot
import rooms
from test_security_review import FakeSupabase, fake_db, run
from test_security_review import setUpModule, tearDownModule  # noqa: F401  (offline guard)

HERE = Path(__file__).parent
SECRET = "loop-safety-test-secret"


def signed(discord_id: str, **extra: Any) -> dict[str, Any]:
    stamp = str(int(time.time()))
    digest = hmac.new(SECRET.encode(), f"{discord_id}.{stamp}".encode(), hashlib.sha256).hexdigest()
    return {"discord_id": discord_id, "t": stamp, "s": digest, **extra}


# ------------------------------------------------------------------------------- static

MODULES = ("rarible_droid.py", "house_games.py", "daily_fortune_http.py", "game_boards.py")
OFFLOADERS = {"off", "at_tables", "shared_read"}   # their arguments run in a worker thread


def direct_calls(func: ast.AST) -> list[tuple[str, int]]:
    """Calls made by this function itself: not by functions nested in it, and not handed to a worker."""
    found: list[tuple[str, int]] = []

    def visit(node: ast.AST, top: bool) -> None:
        if not top and isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
            return
        if isinstance(node, ast.Call):
            fn = node.func
            if isinstance(fn, ast.Name):
                if fn.id in OFFLOADERS:
                    return
                found.append((fn.id, node.lineno))
            elif isinstance(fn, ast.Attribute):
                if fn.attr == "execute":
                    found.append((".execute", node.lineno))
                elif isinstance(fn.value, ast.Name) and fn.value.id == "rooms" and fn.attr in {"act", "tick", "held"}:
                    found.append((".rooms", node.lineno))   # table state belongs to the table thread
        for child in ast.iter_child_nodes(node):
            visit(child, False)

    visit(func, True)
    return found


def blocking_calls(sources: dict[str, str]) -> list[str]:
    """Every place async code reaches the database, or the game tables, on the event loop."""
    sync: dict[str, list[ast.AST]] = {}
    awaited: list[tuple[str, ast.AsyncFunctionDef]] = []
    for name, source in sources.items():
        for node in ast.walk(ast.parse(source)):
            if isinstance(node, ast.FunctionDef):
                sync.setdefault(node.name, []).append(node)
            elif isinstance(node, ast.AsyncFunctionDef):
                awaited.append((name, node))
    reach = {".execute", ".rooms"}
    grew = True
    while grew:
        grew = False
        for name, nodes in sync.items():
            if name not in reach and any(call in reach for node in nodes for call, _line in direct_calls(node)):
                reach.add(name)
                grew = True
    return [f"{file}:{line} {node.name} calls {call}"
            for file, node in awaited for call, line in direct_calls(node) if call in reach]


class StaticLoopSafety(unittest.TestCase):
    def test_no_handler_calls_the_database_on_the_loop(self) -> None:
        found = blocking_calls({name: (HERE / name).read_text(encoding="utf-8") for name in MODULES})
        self.assertEqual(found, [], "use `await off(fn, ...)`:\n" + "\n".join(found))

    def test_the_scan_catches_direct_and_indirect_calls(self) -> None:
        source = (
            "def read(): return db.table('x').select('y').execute()\n"
            "def wrapper(): return read()\n"
            "async def direct(): db.table('x').execute()\n"
            "async def indirect(): return wrapper()\n"
            "async def table(): rooms.tick()\n"
            "async def fine(): return await off(wrapper)\n"
            "async def fine_too(): return await off(lambda: db.table('x').execute())\n"
        )
        hits = " ".join(blocking_calls({"sample.py": source}))
        for name in ("direct", "indirect", "table"):
            self.assertIn(f" {name} calls", hits)
        self.assertNotIn("fine", hits)


# --------------------------------------------------------------------------------- live

class SlowSupabase(FakeSupabase):
    """Every call takes `delay` seconds and records the thread it ran on."""

    def __init__(self, delay: float) -> None:
        super().__init__()
        self.delay = delay
        self.threads: list[int] = []

    def _slow(self, query: Any) -> Any:
        real = query.execute

        def execute() -> Any:
            self.threads.append(threading.get_ident())
            time.sleep(self.delay)
            return real()

        query.execute = execute
        return query

    def table(self, name: str) -> Any:
        return self._slow(super().table(name))

    def rpc(self, name: str, params: dict[str, Any]) -> Any:
        return self._slow(super().rpc(name, params))


@contextlib.contextmanager
def bot_with(db: FakeSupabase):
    """The real handlers on a fake database: signed links work, Discord answers nothing."""
    with contextlib.ExitStack() as stack:
        stack.enter_context(fake_db(db))
        for name, value in {
            "VERIFY_SECRET": SECRET,
            "_proof_columns_ready": True,
            "member_is_staff": mock.AsyncMock(return_value=True),
            "discord_json": mock.AsyncMock(return_value=(404, {})),
            "discord_member_role_ids": mock.AsyncMock(return_value=set()),
            "set_discord_role": mock.AsyncMock(return_value=""),
        }.items():
            stack.enter_context(mock.patch.object(bot, name, value))
        for cache in ("_shared_reads", "_revoked_cache", "_name_cache", "_runs", "_run_stakes", "_run_paid",
                      "_client_earns", "_day_earns", "_buckets", "_member_buckets", "_ip_recent", "_ip_seen"):
            stack.enter_context(mock.patch.dict(getattr(bot, cache), clear=True))
        stack.enter_context(mock.patch.object(rooms, "SETTLE", bot.award))
        yield db


class LiveLoopSafety(unittest.TestCase):
    """Every kind of handler at once on a database that takes half a second per call."""

    MEMBERS = [str(700000000000000000 + i) for i in range(12)]

    def requests(self) -> list[tuple[str, dict[str, Any]]]:
        m = iter(self.MEMBERS * 4)
        wallet = {"wallet_evm": "0x" + "a" * 40, "country": "SG"}
        return [
            ("/v1/access", signed(next(m))),
            ("/v1/join", signed(next(m), **wallet)),
            ("/v1/roles/check", signed(next(m), **wallet)),
            ("/v1/points", signed(next(m), kind="spend", delta=-10, reason="Bust-A-Bot")),
            ("/v1/points/adjust", signed(next(m), target=self.MEMBERS[0], delta=5)),
            ("/v1/avatar", signed(next(m), avatar_url="https://example.com/a.png")),
            ("/v1/raffles/buy", signed(next(m), raffle_id="r1", count=1)),
            ("/v1/raffles/draw", signed(next(m), raffle_id="missing")),
            ("/v1/raffles/remove", signed(next(m), raffle_id="missing")),
            ("/v1/roles/save", signed(next(m), role={})),
            ("/v1/roles/delete", signed(next(m), role_id="none")),
            ("/v1/stage/claim", signed(next(m), event_id="123")),
            ("/v1/rooms", signed(next(m), game="poker", action="state")),
            ("/v1/audience/draws", signed(next(m))),
            ("/v1/weekly-winners", signed(next(m))),
            ("/v1/ip-log", signed(next(m))),
            ("/v1/bans/set", signed(next(m), target="1", days=1)),
            ("/v1/bans/lift", signed(next(m), target="1")),
            ("/v1/games/reels", signed(next(m), action="spin")),
            ("/v1/games/table", signed(next(m), action="deal", stake=10)),
        ]

    def test_nothing_stalls_the_loop(self) -> None:
        db = SlowSupabase(0.5)
        db.balances.update({m: 5_000 for m in self.MEMBERS})
        db.tables["profiles"] = [{"discord_id": m, "username": f"m{m[-2:]}", "points": 5_000, "country": "SG"} for m in self.MEMBERS]
        db.tables["raffles"] = [{"id": "r1", "title": "R", "status": "open", "role_id": "", "ends_at": "2099-01-01T00:00:00+00:00"}]

        async def scenario() -> tuple[int, float, float, dict[str, int]]:
            loop_thread = threading.get_ident()
            app = web.Application(middlewares=[bot.rate_mw, bot.visit_mw])
            app.router.add_get("/health", bot.health)
            for path, handler in {
                "/v1/access": bot.http_access, "/v1/join": bot.http_join, "/v1/roles/check": bot.http_roles_check,
                "/v1/points": bot.http_points, "/v1/points/adjust": bot.http_points_adjust, "/v1/avatar": bot.http_avatar,
                "/v1/raffles/buy": bot.http_raffles_buy, "/v1/raffles/draw": bot.http_raffles_draw,
                "/v1/raffles/remove": bot.http_raffles_remove, "/v1/roles/save": bot.http_roles_save,
                "/v1/roles/delete": bot.http_roles_delete, "/v1/stage/claim": bot.http_stage_claim,
                "/v1/rooms": bot.http_room, "/v1/audience/draws": bot.http_audience_draws,
                "/v1/weekly-winners": bot.http_weekly_winners, "/v1/ip-log": bot.http_ip_log,
                "/v1/bans/set": bot.http_ban_set, "/v1/bans/lift": bot.http_ban_lift,
            }.items():
                app.router.add_post(path, handler)
            house_games.register(app, bot.signature_ok, bot.award, bot.profile_row, bot.check_recorded_game_roles)
            worst_lag = 0.0
            done = False

            async def heartbeat() -> None:      # what Discord's keep-alive needs: the loop on time
                nonlocal worst_lag
                while not done:
                    started = time.perf_counter()
                    await asyncio.sleep(0.02)
                    worst_lag = max(worst_lag, time.perf_counter() - started - 0.02)

            async with TestClient(TestServer(app)) as http:
                beat = asyncio.create_task(heartbeat())
                jobs = [asyncio.create_task(http.post(path, json=body)) for path, body in self.requests()]
                await asyncio.sleep(0.3)
                started = time.perf_counter()
                async with http.get("/health") as res:
                    await res.read()
                health = time.perf_counter() - started
                statuses = {}
                for (path, _body), job in zip(self.requests(), jobs):
                    statuses[path] = (await job).status
                done = True
                await beat
            return loop_thread, health, worst_lag, statuses

        with bot_with(db):
            loop_thread, health, lag, statuses = run(scenario())
        print(f"\n[H2] {len(db.threads)} slow database calls; health {health * 1000:.0f} ms; worst loop delay {lag * 1000:.0f} ms")
        self.assertNotIn(500, statuses.values(), statuses)
        self.assertNotIn(401, statuses.values(), statuses)
        self.assertGreater(len(db.threads), 20, "the requests never reached the database")
        self.assertNotIn(loop_thread, db.threads, "a database call ran on the event loop")
        self.assertLess(health, 0.2)
        self.assertLess(lag, 0.2, "the loop stalled, so Discord would too")


# -------------------------------------------------------------------------------- races

class RaceSafety(unittest.TestCase):
    """The database pauses a handler now, so other requests run in the middle of it."""

    def post_together(self, db: FakeSupabase, path: str, handler: Any, bodies: list[dict[str, Any]]) -> list[int]:
        async def go() -> list[int]:
            app = web.Application()
            app.router.add_post(path, handler)
            async with TestClient(TestServer(app)) as http:
                replies = await asyncio.gather(*(http.post(path, json=body) for body in bodies))
                return [res.status for res in replies]

        with bot_with(db):
            return run(go())

    def test_one_paid_run_is_banked_once(self) -> None:
        member = "710000000000000001"
        db = SlowSupabase(0.05)
        db.balances[member] = 100

        async def go() -> list[int]:
            app = web.Application()
            app.router.add_post("/v1/points", bot.http_points)
            # One paid R-Snakes run, open long enough for its top payout (80), claimed ten times at once.
            bot.start_run(member, "R-Snakes", now=time.time() - 600)
            bot._run_stakes[f"{member}|R-Snakes"] = [time.time() - 600]
            async with TestClient(TestServer(app)) as http:
                body = signed(member, kind="earn", delta=80, reason="R-Snakes")
                replies = await asyncio.gather(*(http.post("/v1/points", json=body) for _ in range(10)))
                return [res.status for res in replies]

        with bot_with(db):
            statuses = run(go())
        self.assertEqual(statuses.count(200), 1, statuses)
        self.assertEqual(db.balances[member], 180)
        self.assertEqual(len(offload.member_locks), 0, "locks are dropped when nobody holds them")

    def test_a_role_pays_once(self) -> None:
        member = "710000000000000002"
        db = SlowSupabase(0.05)
        db.balances[member] = 0
        db.tables["profiles"] = [{"discord_id": member, "username": "m", "wallet_evm": "0x" + "b" * 40,
                                  "wallet_evm_proved_at": "2026-12-01T00:00:00+00:00"}]
        db.tables["roles"] = [{"id": "holder", "name": "Holder", "discord_role_id": "",
                               "rule": {"type": "nft", "chain": "ethereum", "collection": "0x" + "c" * 40, "min": 1, "points": 500}}]
        body = signed(member, wallet_evm="0x" + "b" * 40)
        with mock.patch.object(bot, "holding_count", mock.AsyncMock(return_value=3)):
            statuses = self.post_together(db, "/v1/roles/check", bot.http_roles_check, [body] * 5)
        self.assertEqual(set(statuses), {200})
        self.assertEqual(db.balances[member], 500, "the role was paid more than once")

    def test_raffle_tickets_stay_unique_and_capped(self) -> None:
        members = [str(720000000000000000 + i) for i in range(6)]
        db = SlowSupabase(0.02)
        db.balances.update({m: 100_000 for m in members})
        db.tables["profiles"] = [{"discord_id": m, "username": m} for m in members]
        db.tables["raffles"] = [{"id": "r9", "title": "R", "status": "open", "role_id": "", "ends_at": "2099-01-01T00:00:00+00:00"}]
        with bot_with(db):
            cap, _roles = bot._unpack_gate("")
        bodies = [signed(m, raffle_id="r9", count=cap) for m in members for _ in range(2)]
        statuses = self.post_together(db, "/v1/raffles/buy", bot.http_raffles_buy, bodies)
        numbers = [row["ticket"] for row in db.tables["raffle_tickets"]]
        self.assertEqual(statuses.count(200), len(members), "each member can fill the cap once")
        self.assertEqual(len(numbers), len(set(numbers)), "two members hold the same ticket number")
        self.assertEqual(len(numbers), cap * len(members))


if __name__ == "__main__":
    unittest.main()
