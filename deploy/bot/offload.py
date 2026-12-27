"""Keep blocking work off the bot's event loop.

The bot is one process with one event loop: the Discord connection, every web request and every
timer take turns on it. The Supabase client is synchronous, so a database call made on the loop
freezes all of them until the database answers (security review H2). Run such calls with
`await off(fn, ...)`. test_loop_safety.py checks that no handler calls the database directly.
"""
from __future__ import annotations

import asyncio
import contextlib
import functools
import os
from concurrent.futures import ThreadPoolExecutor
from typing import Any, AsyncIterator, Callable, TypeVar

T = TypeVar("T")

# Database calls. A pool of its own, so a slow database cannot use up the loop's default
# executor, which aiohttp also needs to look up host names (Discord reconnects included).
DB_THREADS = max(2, int(os.environ.get("DB_THREADS") or 16))
_db_pool = ThreadPoolExecutor(max_workers=DB_THREADS, thread_name_prefix="db")

# Poker, blackjack and roulette keep their state in plain Python objects and pay out with
# blocking database calls. One thread runs every table action and tick, one at a time, just as
# the event loop used to, so table state never needs locks of its own.
_tables_pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="tables")


async def off(fn: Callable[..., T], /, *args: Any, **kwargs: Any) -> T:
    """Run a blocking call (a database read or write) in the database threads."""
    return await asyncio.get_running_loop().run_in_executor(_db_pool, functools.partial(fn, *args, **kwargs))


async def at_tables(fn: Callable[..., T], /, *args: Any, **kwargs: Any) -> T:
    """Run a table action or tick on the table thread."""
    return await asyncio.get_running_loop().run_in_executor(_tables_pool, functools.partial(fn, *args, **kwargs))


class KeyedLocks:
    """One asyncio lock per key (a member, a raffle), dropped again once nobody holds or waits.

    While a handler waits for the database other requests run, so a check followed by a payment
    could interleave with the same member's next request. Holding the member's lock across both
    keeps one member's point changes in order, as the single event loop used to."""

    def __init__(self) -> None:
        self._locks: dict[str, asyncio.Lock] = {}
        self._users: dict[str, int] = {}

    @contextlib.asynccontextmanager
    async def hold(self, key: str) -> AsyncIterator[None]:
        lock = self._locks.setdefault(key, asyncio.Lock())
        self._users[key] = self._users.get(key, 0) + 1
        try:
            async with lock:
                yield
        finally:
            self._users[key] -= 1
            if not self._users[key]:
                del self._users[key]
                self._locks.pop(key, None)

    def __len__(self) -> int:
        return len(self._locks)


member_locks = KeyedLocks()
raffle_locks = KeyedLocks()
