"""Acceptance tests for docs/security/FINDINGS.md (review of 2026-12-11).

One test (or group) per finding, written from its "Verified fixed when" line. Everything runs
offline: Supabase is a fake in this file, clocks are patched, and any socket that is not on this
machine is refused, so a test can never reach the live site, Heroku, Supabase, Discord, a wallet
or the Rarible API.

Run:  cd deploy/bot && python -m pytest -q test_security_review.py -s
The C2 simulation prints the average profit per hand for each strategy (use -s to see it).
"""
from __future__ import annotations

import asyncio
import contextlib
import io
import ipaddress
import random
import socket
import time
import unittest
from datetime import datetime, timezone
from typing import Any
from unittest import mock

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

import house_games as hg
import rarible_droid as bot
import rooms

# ----------------------------------------------------------------------------- offline guard

_real_connect = socket.socket.connect


def _local_only(self, address):  # type: ignore[no-untyped-def]
    host = address[0] if isinstance(address, tuple) else address
    try:
        if ipaddress.ip_address(host).is_loopback:
            return _real_connect(self, address)
    except ValueError:
        if host in {"localhost"}:
            return _real_connect(self, address)
    raise ConnectionRefusedError(f"test_security_review is offline-only; blocked connection to {host!r}")


def setUpModule() -> None:
    socket.socket.connect = _local_only  # type: ignore[method-assign]
    bot.MEM.save = lambda: None  # never write deploy/bot/local-store.json from these tests


def tearDownModule() -> None:
    socket.socket.connect = _real_connect  # type: ignore[method-assign]


# ----------------------------------------------------------------------------- fake Supabase

class _Result:
    def __init__(self, data: Any, count: int | None = None) -> None:
        self.data = data
        self.count = count


class _Query:
    def __init__(self, db: "FakeSupabase", table: str) -> None:
        self.db, self.table, self.filters, self.mode = db, table, [], "select"
        self.payload: Any = None
        self.count_mode: str | None = None
        self.limit_n: int | None = None
        self.order_key: tuple[str, bool] | None = None

    # building
    def select(self, _cols: str = "*", count: str | None = None) -> "_Query":
        self.count_mode = count
        return self

    def eq(self, col: str, val: Any) -> "_Query":
        self.filters.append(lambda r: str(r.get(col)) == str(val))
        return self

    def neq(self, col: str, val: Any) -> "_Query":
        self.filters.append(lambda r: str(r.get(col)) != str(val))
        return self

    def in_(self, col: str, vals: list[Any]) -> "_Query":
        keep = {str(v) for v in vals}
        self.filters.append(lambda r: str(r.get(col)) in keep)
        return self

    def ilike(self, col: str, pattern: str) -> "_Query":
        needle = pattern.strip("%").lower()
        self.filters.append(lambda r: needle in str(r.get(col, "")).lower())
        return self

    @property
    def not_(self) -> Any:
        query = self

        class _Not:
            def is_(self, col: str, _null: str) -> "_Query":
                query.filters.append(lambda r: r.get(col) is not None)
                return query

        return _Not()

    def lte(self, col: str, val: Any) -> "_Query":
        self.filters.append(lambda r: str(r.get(col)) <= str(val))
        return self

    def gte(self, col: str, val: Any) -> "_Query":
        self.filters.append(lambda r: str(r.get(col)) >= str(val))
        return self

    def order(self, col: str, desc: bool = False) -> "_Query":
        self.order_key = (col, desc)
        return self

    def limit(self, n: int) -> "_Query":
        self.limit_n = n
        return self

    def update(self, payload: dict[str, Any]) -> "_Query":
        self.mode, self.payload = "update", payload
        return self

    def upsert(self, rows: Any, on_conflict: str = "") -> "_Query":
        self.mode, self.payload = "upsert", (rows if isinstance(rows, list) else [rows], on_conflict)
        return self

    def insert(self, rows: Any) -> "_Query":
        self.mode, self.payload = "insert", rows if isinstance(rows, list) else [rows]
        return self

    def delete(self) -> "_Query":
        self.mode = "delete"
        return self

    # running
    def _match(self) -> list[dict[str, Any]]:
        rows = [r for r in self.db.tables.setdefault(self.table, []) if all(f(r) for f in self.filters)]
        if self.order_key:
            rows.sort(key=lambda r: str(r.get(self.order_key[0])), reverse=self.order_key[1])
        return rows

    def execute(self) -> _Result:
        rows = self.db.tables.setdefault(self.table, [])
        if self.mode == "select":
            found = self._match()
            total = len(found)
            if self.limit_n is not None:
                found = found[: self.limit_n]
            return _Result([dict(r) for r in found], total if self.count_mode else None)
        if self.mode == "update":
            hit = self._match()
            for r in hit:
                r.update(self.payload)
            return _Result([dict(r) for r in hit])
        if self.mode == "delete":
            hit = self._match()
            for r in hit:
                rows.remove(r)
            return _Result([dict(r) for r in hit])
        if self.mode == "insert":
            for r in self.payload:
                rows.append(dict(r))
            return _Result([dict(r) for r in self.payload])
        if self.mode == "upsert":
            new, conflict = self.payload
            keys = [k.strip() for k in conflict.split(",") if k.strip()]
            for r in new:
                old = next((x for x in rows if keys and all(str(x.get(k)) == str(r.get(k)) for k in keys)), None)
                if old is None:
                    rows.append(dict(r))
                else:
                    old.update(r)
            return _Result([dict(r) for r in new])
        raise AssertionError(self.mode)


class FakeSupabase:
    """Just enough of supabase-py for these tests. Points live in `balances`."""

    def __init__(self) -> None:
        self.tables: dict[str, list[dict[str, Any]]] = {}
        self.balances: dict[str, int] = {}

    def table(self, name: str) -> _Query:
        return _Query(self, name)

    def rpc(self, name: str, params: dict[str, Any]) -> Any:
        db = self

        class _Call:
            def execute(self) -> _Result:
                if name == "award_points":
                    who, delta, kind = params["p_discord"], int(params["p_delta"]), params["p_kind"]
                    bal = db.balances.get(who, 0)
                    if kind == "spend" and bal + delta < 0:
                        raise ValueError("insufficient")
                    db.balances[who] = bal + delta
                    db.tables.setdefault("point_ledger", []).append(
                        {"discord_id": who, "delta": delta, "reason": params["p_reason"], "kind": kind,
                         "created_at": datetime.now(timezone.utc).isoformat()})
                    return _Result(db.balances[who])
                if name == "refund_open_stakes":   # mirrors deploy/supabase/open-stakes.sql
                    rows = list(db.tables.get("open_stakes", []))
                    db.tables["open_stakes"] = []
                    for r in rows:
                        db.balances[r["discord_id"]] = db.balances.get(r["discord_id"], 0) + int(r["amount"])
                    return _Result(len(rows))
                raise AssertionError(f"unexpected rpc {name}")

        return _Call()


@contextlib.contextmanager
def fake_db(db: FakeSupabase):
    saved = bot.sb
    bot.sb = db
    try:
        yield db
    finally:
        bot.sb = saved


@contextlib.contextmanager
def fresh_memory():
    saved = bot.MEM.data
    bot.MEM.data = {"profiles": {}, "ledger": [], "raffles": [], "tickets": [], "channels": {}, "events": [],
                    "attendance": [], "audience_draws": []}
    try:
        yield bot.MEM
    finally:
        bot.MEM.data = saved


class Clock:
    """A fake time.time() the test moves by hand."""

    def __init__(self, start: float = 1_000_000.0) -> None:
        self.now = start

    def __call__(self) -> float:
        return self.now


def run(coro):  # type: ignore[no-untyped-def]
    return asyncio.new_event_loop().run_until_complete(coro)


# ============================================================================ Critical

class C1_IdleFarming(unittest.TestCase):
    """Verified fixed when: a test starts a run, jumps the clock forward 24 hours, and a large claim
    is refused. A daily cap test refuses claims past the cap."""

    GAME = "R-Ari"   # the game named in the finding

    def setUp(self) -> None:
        bot._runs.clear()
        bot._client_earns.clear()

    def test_c1_large_claim_after_24h_idle_is_refused(self) -> None:
        bot.start_run("1", self.GAME, now=0.0)
        a_day = int(bot.RUN_RATES[self.GAME] * 24 * 3600)   # what 24 idle hours would "earn"
        problem, _ = bot.run_budget_problem("1", self.GAME, a_day, 24 * 3600.0)
        self.assertIsNotNone(problem, f"a {a_day:,}-point claim after 24 idle hours was accepted")

    def _idle_day(self, clock: Clock, member: str, until: float) -> tuple[int, int]:
        """The exploit from the finding, through the real /v1/points handler: open the run once,
        never play, and claim the largest accepted amount whenever the run budget allows."""
        claim = bot._CLAIM_MAX[self.GAME]
        step = claim / bot.RUN_RATES[self.GAME]      # seconds until the run budget allows another claim
        total = refused = 0
        while clock.now + step <= until:
            clock.now += step
            body = {"discord_id": member, "t": "1", "s": "x", "kind": "earn", "delta": claim, "reason": self.GAME}
            res = run(bot.http_points(mock.Mock(json=mock.AsyncMock(return_value=body))))
            if res.status == 200:
                total += claim
            else:
                refused += 1
        return total, refused

    def _patches(self, clock: Clock):  # type: ignore[no-untyped-def]
        stack = contextlib.ExitStack()
        stack.enter_context(fresh_memory())
        stack.enter_context(fake_db(None))   # type: ignore[arg-type]
        stack.enter_context(mock.patch.object(bot.time, "time", clock))
        stack.enter_context(mock.patch.object(bot, "signature_ok", lambda *a: True))
        stack.enter_context(mock.patch.object(bot, "check_recorded_game_roles", mock.AsyncMock(return_value=None)))
        getattr(bot, "_day_earns", {}).clear()
        return stack

    def test_c1_daily_cap_refuses_claims_past_the_cap(self) -> None:
        clock = Clock(1_000_000.0)
        with self._patches(clock):
            bot.MEM.profile("9001", "Idle")
            bot.start_run("9001", self.GAME, now=clock.now)
            total, refused = self._idle_day(clock, "9001", clock.now + 24 * 3600)
        print(f"\n[C1] idle script, one simulated day: {total:,} points accepted, {refused} claims refused")
        self.assertGreater(refused, 0, f"no daily cap: an idle run banked {total:,} points in 24 hours")

    def test_c1_daily_cap_survives_a_bot_restart(self) -> None:
        clock = Clock(1_000_000.0)
        with self._patches(clock):
            bot.MEM.profile("9002", "Idle")
            bot.start_run("9002", self.GAME, now=clock.now)
            first, _ = self._idle_day(clock, "9002", clock.now + 12 * 3600)
            # restart: every in-memory counter is gone; the ledger (MEM / Supabase) stays
            bot._runs.clear(); bot._client_earns.clear(); getattr(bot, "_day_earns", {}).clear()
            bot.start_run("9002", self.GAME, now=clock.now)
            second, _ = self._idle_day(clock, "9002", clock.now + 12 * 3600)
        print(f"\n[C1] before restart {first:,}, after restart {second:,}, same 24 hours")
        cap = getattr(bot, "DAILY_GAME_CAP", None)
        self.assertIsNotNone(cap, "no daily cap")
        self.assertLessEqual(first + second, cap, "the restart reset the daily cap")


class C2_TicTacToeEdge(unittest.TestCase):
    """Verified fixed when: a simulation of at least 100,000 hands per strategy (always bet, always
    check, always fold, random) shows negative average profit for the player for every strategy."""

    HANDS = 100_000
    STAKE = 100

    @staticmethod
    def play(strategy: str, hands: int, seed: int) -> float:
        rnd = random.Random(seed)
        net = 0
        for _ in range(hands):
            t = hg.deal(C2_TicTacToeEdge.STAKE, lambda k: rnd.randrange(k))
            while t["phase"] != "done":
                if t["phase"] == "you":          # check / bet / fold
                    if strategy == "bet":
                        t = hg.apply_bet(t)
                    elif strategy == "check":
                        t = hg.apply_check(t)
                    elif strategy == "fold":
                        t = hg.apply_fold(t)
                    else:
                        t = rnd.choice((hg.apply_bet, hg.apply_check, hg.apply_fold))(t)
                elif t["phase"] == "reply":      # call / fold, facing a bot's bet
                    if strategy == "fold":
                        t = hg.apply_fold(t)
                    elif strategy == "random":
                        t = rnd.choice((hg.apply_call, hg.apply_fold))(t)
                    else:                          # "always bet" calls when asked; "always check" calls too
                        t = hg.apply_call(t)
                else:
                    raise AssertionError(f"unknown phase {t['phase']}")
            net += int(t["payout"]) - int(t["seats"][0]["put"])
        return net / hands

    def test_c2_every_strategy_loses_over_100k_hands(self) -> None:
        results = {}
        for i, strategy in enumerate(("bet", "check", "fold", "random")):
            results[strategy] = self.play(strategy, self.HANDS, seed=20261211 + i)
        print(f"\n[C2] average player profit per {self.STAKE}-point hand over {self.HANDS:,} hands:")
        for strategy, avg in results.items():
            print(f"[C2]   always {strategy:<6} {avg:+.2f}" if strategy != "random" else f"[C2]   random       {avg:+.2f}")
        winners = {k: v for k, v in results.items() if v >= 0}
        self.assertFalse(winners, f"player profits on average with: {winners}")


def holdem_seat(pid: str):
    import holdem
    seat = holdem.Seat(pid, "Other", False, "#ffffff")
    seat.stack = seat.invested = 10_000
    return seat


class _Tables(unittest.TestCase):
    def setUp(self) -> None:
        self.paid: list[tuple[str, int, str, str]] = []
        rooms.configure(lambda pid, delta, reason, kind: self.paid.append((pid, delta, reason, kind)) or 0)

    def tearDown(self) -> None:
        rooms.configure(None)

    def back(self, pid: str) -> int:
        return sum(d for p, d, _r, _k in self.paid if p == pid and d > 0)


class C3_PokerLeave(_Tables):
    """Verified fixed when: a test sits a player, puts chips in, leaves mid-hand, and the player
    gets back no more than their stack without the chips already bet."""

    def test_c3_leave_mid_hand_returns_only_the_stack(self) -> None:
        table = rooms.Poker()
        self.assertIsNone(table.sit("42", "Me", 0))
        other = holdem_seat("77")
        other.in_hand = True
        table.seats[1] = other
        seat = table.seats[0]
        # put chips in: 400 of the 10,000 buy-in are in this hand's pot
        seat.stack, seat.put, seat.bet, seat.in_hand = 9600, 400, 400, True
        table.street = "flop"
        table.leave("42")
        self.assertLessEqual(self.back("42"), 9600, f"leaving mid-hand paid back {self.back('42')}, stack without bets is 9600")


def _bj_in_play(pid: str, bet: int = 50):
    """A points blackjack table with `pid` seated and a hand in play that is waiting for them."""
    import blackjack21
    for _attempt in range(200):
        table = rooms.Blackjack21("points", pay=lambda p, delta, reason, kind: rooms._pay(p, delta, reason, kind))
        table.sit(pid, "Me", 2)
        table.bet(pid, bet)
        now = table.clock()
        for step in range(60):
            table.touch(pid)
            table.tick(now + step * 0.25)
            if table.phase == "insure":
                table.insure(pid, False)
            if table.phase == "play":
                break
        if table.phase == "play" and table.turn == (2, 0) and table.legal()["double"]:
            return table
        table.close()
    raise AssertionError("could not reach a playable blackjack hand")


class C4_BlackjackLeave(_Tables):
    """Verified fixed when: a test deals, doubles, leaves, and gets nothing back for walking away:
    the doubled hand stays on the table and is settled like any other."""

    def test_c4_deal_double_leave_gives_no_refund(self) -> None:
        table = _bj_in_play("42", 50)
        self.assertIn(("42", -10_000, "Blackjack buy-in", "spend"), self.paid)
        self.assertIsNone(table.act("42", "double"))
        seat = next(s for s in table.seats if s and s.pid == "42")
        self.assertEqual(seat.hands[0].bet, 100)
        before = list(self.paid)
        table.leave("42")
        self.assertEqual(self.paid, before, "leaving with a hand in play paid something at once")
        now = table.clock()
        for step in range(200):
            table.tick(now + step * 0.25)
        result = seat.net                                  # what the doubled hand won or lost
        self.assertIn(result, (-100, 0, 100))
        self.assertEqual(self.back("42"), 10_000 + max(0, result) if result >= 0 else 10_000)
        booked = sum(row[1] for row in self.paid if row[0] == "42")
        self.assertEqual(booked, result, f"the visit moved {booked} points, the hand's result was {result}")


class C5_FloorRush(_Tables):
    """Verified fixed when: a test sends move to x=0 then x=max in back-to-back calls, and the
    player moves only the allowed distance. A test of earnings over a simulated day stays under the
    cap. (FINDINGS gives no numbers; this test allows 40 px per move and 2,000 points a day.)"""

    MAX_STEP = 40
    DAY_CAP = 2_000

    def test_c5_move_is_speed_limited(self) -> None:
        a = rooms.act("rush", "42", "Me", "move", {"x": 0})
        b = rooms.act("rush", "42", "Me", "move", {"x": 100_000})
        if not a.get("ok") and not b.get("ok"):
            return   # the table no longer exists, so there is nothing to move
        self.assertLessEqual(abs(float(b["you"]) - float(a["you"])), self.MAX_STEP,
                             f"moved from {a['you']} to {b['you']} in one call")

    def test_c5_a_day_of_perfect_play_stays_under_cap(self) -> None:
        rush_cls = getattr(rooms, "Rush", None)
        if rush_cls is None:
            # Table removed: a day of move calls must never pay anything.
            for i in range(2_000):
                rooms.act("rush", "42", "Me", "move", {"x": i % 360})
            self.assertEqual(self.back("42"), 0)
            return
        game = rush_cls()
        now = 0.0
        game.ends = 40.0
        while now < 24 * 3600 and self.back("42") <= self.DAY_CAP:
            # the scripted player stands under the lowest valuable drop, every tick
            good = [d for d in game.drops if d["kind"] != "rug"]
            target = max(good, key=lambda d: d["y"])["x"] if good else 180
            game.player("42", "Me")["seen"] = now
            game.move("42", "Me", target)
            game.players["42"]["seen"] = now
            game.tick(now, 0.25)
            now += 0.25
        self.assertLessEqual(self.back("42"), self.DAY_CAP,
                             f"perfect play earned {self.back('42'):,} points in {now / 3600:.1f} simulated hours")


class C6_RestartLosesStakes(unittest.TestCase):
    """Verified fixed when: a test seats players, places bets, triggers the shutdown handler, and
    every player's balance is back to where it was before they sat down."""

    def setUp(self) -> None:
        self.saved = (dict(rooms.TABLES), dict(rooms.BJ_TABLES), rooms.WHEEL, dict(hg.OPEN_TABLES) if hasattr(hg, "OPEN_TABLES") else None)
        rooms.BJ_TABLES.clear()
        rooms.TABLES.clear()
        rooms.TABLES["TEST"] = rooms.Poker()
        rooms.WHEEL = rooms.Roulette()

    def tearDown(self) -> None:
        rooms.TABLES.clear()
        rooms.TABLES.update(self.saved[0])
        rooms.BJ_TABLES.clear()
        rooms.BJ_TABLES.update(self.saved[1])
        rooms.WHEEL = self.saved[2]
        rooms.configure(None)

    def test_c6_shutdown_then_restart_restores_every_balance(self) -> None:
        db = FakeSupabase()
        start = {"101": 20_000, "102": 20_000, "103": 1000}
        db.balances.update(start)
        with fake_db(db):
            rooms.configure(bot.award)
            # poker: buy in, then 400 of the chips go into the pot of a live hand
            poker = rooms.TABLES["TEST"]
            self.assertIsNone(poker.sit("101", "P", 0))
            seat = poker.seats[poker.find("101")]
            seat.stack, seat.put, seat.in_hand = 9600, 400, True
            poker.street = "flop"
            # blackjack: buy in, bet 50 and double it, so 100 of the chips are on a hand in play
            rooms.BJ_TABLES["BJTEST"] = blackjack = _bj_in_play("102", 50)
            self.assertIsNone(blackjack.act("102", "double"))
            db.balances["102"] = start["102"] - 10_000
            # roulette: 100 on red
            self.assertIsNone(rooms.WHEEL.place("103", "R", "red", 100, 1000))
            during = dict(db.balances)
            self.assertLess(sum(during.values()), sum(start.values()), "bets were not taken from balances")

            # --- the bot gets SIGTERM ---
            handler = getattr(bot, "stop_cleanly", None)
            self.assertIsNotNone(handler, "the bot has no shutdown handler")
            with mock.patch.object(bot, "_stakes_ready", True), mock.patch.object(bot, "_stakes_written", {}), \
                    mock.patch.object(bot.client, "close", mock.AsyncMock()):
                run(handler())
            # --- the process dies: every in-memory table is gone ---
            rooms.TABLES.clear()
            rooms.BJ_TABLES.clear()
            rooms.WHEEL = rooms.Roulette()
            # --- the bot starts again ---
            bot.refund_left_stakes()
        self.assertEqual(db.balances, start, f"after restart: {db.balances}, before sitting: {start}")


# ============================================================================ High

class H2_SlowDatabaseStallsBot(unittest.TestCase):
    """Verified fixed when: a test makes the database call artificially slow (2 seconds), fires 20
    leaderboard requests at once, and a separate simple request still answers in under 200 ms.

    The bot runs on its own event loop in a background thread (as on Heroku) and the requests come
    from other threads over loopback, so a stalled bot loop cannot hide behind the test's clock."""

    def test_h2_slow_leaderboard_does_not_block_simple_request(self) -> None:
        import threading
        import urllib.request
        from concurrent.futures import ThreadPoolExecutor

        getattr(bot, "_shared_reads", {}).clear()

        def slow_board() -> list[dict[str, Any]]:
            time.sleep(2)            # a synchronous 2-second database call, like supabase-py
            return []

        app = web.Application()
        app.router.add_get("/v1/leaderboard", bot.http_leaderboard)
        app.router.add_get("/health", bot.health)
        loop = asyncio.new_event_loop()
        ready = threading.Event()
        holder: dict[str, Any] = {}

        def serve() -> None:
            asyncio.set_event_loop(loop)
            runner = web.AppRunner(app)
            loop.run_until_complete(runner.setup())
            site = web.TCPSite(runner, "127.0.0.1", 0)
            loop.run_until_complete(site.start())
            holder["port"] = site._server.sockets[0].getsockname()[1]   # type: ignore[union-attr]
            holder["runner"] = runner
            ready.set()
            loop.run_forever()

        def get(path: str) -> float:
            started = time.perf_counter()
            with urllib.request.urlopen(f"http://127.0.0.1:{holder['port']}{path}", timeout=120) as res:
                res.read()
            return time.perf_counter() - started

        with mock.patch.object(bot, "board_rows", slow_board):
            threading.Thread(target=serve, daemon=True).start()
            self.assertTrue(ready.wait(10))
            pool = ThreadPoolExecutor(max_workers=21)
            board = [pool.submit(get, "/v1/leaderboard") for _ in range(20)]
            time.sleep(0.3)                                  # the 20 requests are now at the bot
            took = pool.submit(get, "/health").result(timeout=120)
            for job in board:
                job.result(timeout=120)
            pool.shutdown()
        loop.call_soon_threadsafe(loop.stop)
        print(f"\n[H2] simple request answered in {took * 1000:.0f} ms while 20 slow leaderboard reads ran")
        self.assertLess(took, 0.2, f"simple request took {took * 1000:.0f} ms")


# ============================================================================ Medium

class M1_RouletteBadSpot(_Tables):
    """Verified fixed when: a test places sp-a-b, st-x, cr-, sx-99 and a 16-character junk spot,
    all are refused, and a normal spin still pays out."""

    def test_m1_junk_spots_refused_and_normal_spin_pays(self) -> None:
        wheel = rooms.Roulette()
        for bad in ("sp-a-b", "st-x", "cr-", "sx-99", "zz-0123456789abc"):
            self.assertEqual(len("zz-0123456789abc"), 16)
            self.assertIsNotNone(wheel.place("1", "A", bad, 100, 1000), f"bad spot {bad!r} was accepted")
        self.assertIsNone(wheel.place("1", "A", "red", 100, 1000))
        wheel.number = next(n for n in range(1, 37) if rooms._covers("red", n))
        wheel._pay()
        self.assertEqual(self.back("1"), 200, "a winning 100 on red should return 200")


class M4_PlayCountSpam(unittest.TestCase):
    """Verified fixed when: a test makes 50 one-point claims in one run, and the play count goes up
    by 1, not 50."""

    def test_m4_fifty_claims_in_one_run_count_once_memory_store(self) -> None:
        clock = Clock()
        with fresh_memory(), fake_db(None), mock.patch.object(bot.time, "time", clock):   # type: ignore[arg-type]
            bot.MEM.profile("77", "Spammer")
            before = bot.game_play_count("77", "r-ari")
            bot.start_run("77", "R-Ari", now=clock.now)
            for _ in range(50):                      # one run, a claim every second
                clock.now += 1
                bot.MEM.award("77", 1, "R-Ari", "earn")
            after = bot.game_play_count("77", "r-ari")
        self.assertEqual(after - before, 1, f"play count went up by {after - before}")

    def test_m4_fifty_claims_in_one_run_count_once_supabase(self) -> None:
        db = FakeSupabase()
        base = datetime(2026, 12, 11, tzinfo=timezone.utc).timestamp()
        with fake_db(db):
            before = bot.game_play_count("77", "r-ari")
            for i in range(50):
                db.tables.setdefault("point_ledger", []).append(
                    {"id": i, "discord_id": "77", "delta": 1, "reason": "R-Ari", "kind": "earn",
                     "created_at": datetime.fromtimestamp(base + i, timezone.utc).isoformat()})
            after = bot.game_play_count("77", "r-ari")
        self.assertEqual(after - before, 1, f"play count went up by {after - before}")


class _FakeRequest:
    def __init__(self, ip: str, path: str = "/v1/points") -> None:
        self.path = path
        self.headers = {"X-RD-Client-IP": ip}
        self.remote = "127.0.0.1"
        self.method = "GET"
        self.can_read_body = False


class M5_RateLimitsAndCaches(unittest.IsolatedAsyncioTestCase):
    """Verified fixed when: a test sends 100 requests in 1 second from one member and the extra ones
    get HTTP 429. The caches stay under a fixed size after 100,000 different IPs.
    (FINDINGS gives no size; this test uses 20,000, the bound the bot already uses for its own
    rate-limit buckets.)"""

    BOUND = 20_000

    def _app(self) -> web.Application:
        mw = getattr(bot, "rate_mw", None)
        self.assertIsNotNone(mw, "the bot has no rate-limit middleware")

        async def ok(_request: web.Request) -> web.Response:
            return web.json_response({"ok": True})

        app = web.Application(middlewares=[mw])
        app.router.add_post("/v1/points", ok)
        return app

    async def test_m5_one_member_one_address_gets_429(self) -> None:
        getattr(bot, "_buckets", {}).clear()
        async with TestClient(TestServer(self._app())) as client:
            started = time.perf_counter()
            codes = []
            for _ in range(100):
                res = await client.post("/v1/points", json={"discord_id": "555"}, headers={"X-RD-Client-IP": "203.0.113.9"})
                codes.append(res.status)
                res.release()
            took = time.perf_counter() - started
        print(f"\n[M5] one member, one address: {codes.count(200)} x 200, {codes.count(429)} x 429 in {took:.2f}s")
        self.assertLess(took, 1.0, "requests did not fit in one second")
        self.assertGreater(codes.count(429), 0)

    SECRET = "verify-secret-for-tests"

    def _signed(self, discord_id: str) -> dict[str, str]:
        import hashlib
        import hmac as hmac_mod

        stamp = str(int(time.time()))
        sig = hmac_mod.new(self.SECRET.encode(), f"{discord_id}.{stamp}".encode(), hashlib.sha256).hexdigest()
        return {"discord_id": discord_id, "t": stamp, "s": sig}

    async def test_m5_one_member_many_addresses_gets_429(self) -> None:
        # One member (a valid signed /verify link), but each request arrives from a different
        # address, e.g. a rotating proxy. FINDINGS asks for a per-member limit as well as per-IP.
        for name in ("_buckets", "_member_buckets"):
            getattr(bot, name, {}).clear()
        with mock.patch.object(bot, "VERIFY_SECRET", self.SECRET):
            body = self._signed("555555555555555555")
            async with TestClient(TestServer(self._app())) as client:
                codes = []
                for i in range(100):
                    res = await client.post("/v1/points", json=body, headers={"X-RD-Client-IP": f"203.0.113.{i}"})
                    codes.append(res.status)
                    res.release()
        print(f"\n[M5] one member, 100 addresses: {codes.count(200)} x 200, {codes.count(429)} x 429")
        self.assertGreater(codes.count(429), 0, "no per-member limit: rotating the address avoids the limit")

    async def test_m5_nobody_can_use_up_another_members_limit(self) -> None:
        # 100 unsigned requests naming a victim's Discord ID, from many addresses, must not stop
        # the victim's own signed request.
        for name in ("_buckets", "_member_buckets"):
            getattr(bot, name, {}).clear()
        victim = "666666666666666666"
        with mock.patch.object(bot, "VERIFY_SECRET", self.SECRET):
            async with TestClient(TestServer(self._app())) as client:
                for i in range(100):
                    res = await client.post("/v1/points", json={"discord_id": victim, "t": "1", "s": "forged"},
                                            headers={"X-RD-Client-IP": f"198.51.100.{i}"})
                    res.release()
                res = await client.post("/v1/points", json=self._signed(victim), headers={"X-RD-Client-IP": "192.0.2.77"})
                status = res.status
                res.release()
        self.assertEqual(status, 200, "forged requests used up the victim's rate limit")

    async def test_m5_caches_bounded_after_100k_ips(self) -> None:
        saved = (dict(bot._ip_seen), dict(bot._ip_recent), set(bot._dup_logged))
        bot._ip_seen.clear(); bot._ip_recent.clear(); bot._dup_logged.clear()
        try:
            with fake_db(None), mock.patch.object(bot, "DUPLICATE_IP_PAUSE", False), \
                    contextlib.redirect_stdout(io.StringIO()):   # type: ignore[arg-type]
                for i in range(100_000):
                    ip = str(ipaddress.ip_address(0x0B000000 + i))   # 11.0.0.0 + i, 100,000 addresses
                    await bot.note_visit("1001", ip)
                    await bot.note_visit("1002", ip)              # two members share it, so it is logged
            sizes = {"_ip_seen": len(bot._ip_seen), "_ip_recent": len(bot._ip_recent), "_dup_logged": len(bot._dup_logged)}
            if hasattr(bot, "rate_mw"):
                bot._buckets.clear()

                async def ok(_r):  # type: ignore[no-untyped-def]
                    return web.json_response({})

                for i in range(100_000):
                    await bot.rate_mw(_FakeRequest(str(ipaddress.ip_address(0x0B000000 + i))), ok)
                sizes["_buckets"] = len(bot._buckets)
        finally:
            bot._ip_seen.clear(); bot._ip_seen.update(saved[0])
            bot._ip_recent.clear(); bot._ip_recent.update(saved[1])
            bot._dup_logged.clear(); bot._dup_logged.update(saved[2])
        print(f"\n[M5] cache sizes after 100,000 addresses: {sizes}")
        too_big = {k: v for k, v in sizes.items() if v > self.BOUND}
        self.assertFalse(too_big, f"caches over {self.BOUND:,} entries: {too_big}")


# ============================================================================ Low (no "Verified" line; tests follow the Fix line)

class L1_UnsignedNames(unittest.IsolatedAsyncioTestCase):
    """Fix: take the name from Discord on the bot side. Test: a member's site request carrying the
    name "rarible" must not change the name other members see."""

    async def test_l1_browser_name_is_not_stored(self) -> None:
        with fresh_memory(), fake_db(None):   # type: ignore[arg-type]
            bot.MEM.profile("123456789012345678", "RealName")      # saved from Discord at /verify
            app = web.Application()
            app.router.add_post("/v1/join", bot.http_join)
            with mock.patch.object(bot, "signature_ok", lambda *a: True), \
                    mock.patch.object(bot, "member_is_staff", mock.AsyncMock(return_value=False)), \
                    mock.patch.object(bot, "settle_wallets", mock.AsyncMock(return_value=({}, "", ""))):
                async with TestClient(TestServer(app)) as client:
                    res = await client.post("/v1/join", json={
                        "discord_id": "123456789012345678", "t": "1", "s": "x", "username": "rarible",
                        "wallet_evm": "0x" + "ab" * 20, "country": "US"})
                    self.assertEqual(res.status, 200, await res.text())
            shown = bot.profile_row("123456789012345678").get("username")
        self.assertEqual(shown, "RealName", f"the browser renamed the member to {shown!r}")


class L2_RaffleFairness(unittest.TestCase):
    """Fix: commit to a seed before sales close and draw with it. Test: once drawn, a staff redraw
    (again=True) must not be able to pick a different winner."""

    def setUp(self) -> None:
        # the bot is configured with its secrets, as on Heroku
        self.secrets = mock.patch.multiple(bot, RAFFLE_SECRET="raffle-secret-for-tests", VERIFY_SECRET="verify-secret-for-tests", create=True)
        self.secrets.start()

    def tearDown(self) -> None:
        self.secrets.stop()

    @staticmethod
    def _db() -> FakeSupabase:
        db = FakeSupabase()
        db.tables["raffles"] = [{"id": "r1", "title": "Prize", "status": "open", "ends_at": "2999-01-01T00:00:00+00:00"}]
        db.tables["raffle_tickets"] = [{"raffle_id": "r1", "ticket": i + 1, "discord_id": str(1000 + i)} for i in range(20)]
        db.tables["profiles"] = [{"discord_id": str(1000 + i), "username": f"m{i}", "banned_until": None} for i in range(20)]
        return db

    def test_l2_redraw_cannot_change_winner(self) -> None:
        db = self._db()
        bot.settle_raffle(db, "r1")
        winners = {db.tables["raffles"][0]["winner_id"]}
        for _ in range(30):
            bot.settle_raffle(db, "r1", again=True)
            winners.add(db.tables["raffles"][0]["winner_id"])
        self.assertEqual(len(winners), 1, f"staff redraws produced {len(winners)} different winners")

    def test_l2_commitment_shown_before_draw_proves_the_winner(self) -> None:
        import hashlib
        import hmac as hmac_mod

        db = self._db()
        with fake_db(db):
            before = next(r for r in bot.shared_raffles() if r["id"] == "r1")
            commitment = before.get("commitment", "")
            self.assertRegex(commitment, r"^[0-9a-f]{64}$", "no seed commitment is published while tickets are on sale")
            bot.settle_raffle(db, "r1")
            after = next(r for r in bot.shared_raffles() if r["id"] == "r1")
        seed = after["draw"].get("seed", "")
        self.assertEqual(hashlib.sha256(seed.encode()).hexdigest(), commitment, "revealed seed does not match the commitment")
        tickets = sorted(e["ticket"] for e in after["entries"])
        digest = hmac_mod.new(bytes.fromhex(seed), f"r1|{','.join(map(str, tickets))}".encode(), hashlib.sha256).hexdigest()
        self.assertEqual(tickets[int(digest, 16) % len(tickets)], after["draw"]["winning_ticket"], "the winner cannot be recomputed from the seed")

    def test_l2_proof_survives_a_later_secret_change(self) -> None:
        import hashlib
        import hmac as hmac_mod

        db = self._db()
        with fake_db(db):
            commitment = next(r for r in bot.shared_raffles() if r["id"] == "r1")["commitment"]
            bot.settle_raffle(db, "r1")
            winner = db.tables["raffles"][0]["winner_id"]
            # months later the secrets are rotated
            with mock.patch.multiple(bot, RAFFLE_SECRET="rotated-raffle-secret", VERIFY_SECRET="rotated-verify-secret", create=True):
                after = next(r for r in bot.shared_raffles() if r["id"] == "r1")
                bot.settle_raffle(db, "r1", again=True)
                redrawn = db.tables["raffles"][0]["winner_id"]
        seed = after["draw"].get("seed", "")
        self.assertEqual(hashlib.sha256(seed.encode()).hexdigest(), commitment, "after a secret change the shown seed no longer matches the hash shown during the sale")
        tickets = sorted(e["ticket"] for e in after["entries"])
        digest = hmac_mod.new(bytes.fromhex(seed), f"r1|{','.join(map(str, tickets))}".encode(), hashlib.sha256).hexdigest()
        self.assertEqual(tickets[int(digest, 16) % len(tickets)], after["draw"]["winning_ticket"])
        self.assertEqual(redrawn, winner, "a redraw after a secret change picked a different winner")


class L3_DeadCode(unittest.TestCase):
    """Fix: delete /v1/games/slots and /v1/games/roulette (finishDiscordLogin is in the website tests)."""

    def test_l3_old_game_routes_removed(self) -> None:
        source = open(bot.__file__, encoding="utf-8").read()
        self.assertFalse(hasattr(bot, "http_slots") or hasattr(bot, "http_roulette"), "handlers still defined")
        self.assertNotIn('"/v1/games/slots"', source)
        self.assertNotIn('"/v1/games/roulette"', source)


class L4_StaffByUsername(unittest.TestCase):
    """Fix: use a fixed account ID. Test: with staff IDs configured, the username "rarible" alone is not staff."""

    def test_l4_username_alone_is_not_staff(self) -> None:
        with mock.patch.object(bot, "STAFF_DISCORD_IDS", {"42"}, create=True):
            self.assertFalse(bot.account_is_staff("1", "", set(), set(), "rarible"))

    def test_l4_default_config(self) -> None:
        # Informational: what happens with STAFF_DISCORD_IDS unset (the code's default).
        with mock.patch.object(bot, "STAFF_DISCORD_IDS", set(), create=True):
            default = bot.account_is_staff("1", "", set(), set(), "rarible")
        print(f"\n[L4] with STAFF_DISCORD_IDS unset, username 'rarible' is staff: {default}")


if __name__ == "__main__":
    unittest.main()
