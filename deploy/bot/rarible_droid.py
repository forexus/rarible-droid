#!/usr/bin/env python3
"""Rarible Droid.

Discord slash commands, signed verify links, stage attendance, raffle draws,
and server-side slots / roulette. Supabase service role is the only writer.

Run: python rarible_droid.py
See ../README.md for environment variables.
"""

from __future__ import annotations

import asyncio
import functools
import hashlib
import hmac
import itertools
import ipaddress
import json
import os
import random
import re
import secrets
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote, urlencode

import aiohttp
from aiohttp import web
import discord
from discord import app_commands

import wallet_proof
from offload import at_tables, member_locks, off, raffle_locks

try:
    import rooms
except Exception as exc:
    rooms = None
    print(f"tables skipped: {exc}")

TOKEN = os.environ.get("DISCORD_TOKEN", "")
GUILD_ID = os.environ.get("DISCORD_GUILD_ID", "")
ADMIN_ROLE_ID = os.environ.get("ADMIN_ROLE_ID", "")
# Discord account IDs that are always staff (the official @rarible account, for example).
# Once this is set, the username "rarible" no longer makes an account staff: usernames can change hands.
STAFF_DISCORD_IDS = {part.strip() for part in os.environ.get("STAFF_DISCORD_IDS", "").split(",") if part.strip().isdigit()}


def staff_by_identity(discord_id: str, username: str) -> bool:
    if STAFF_DISCORD_IDS:
        return str(discord_id) in STAFF_DISCORD_IDS
    return str(username or "").lstrip("@").lower() == "rarible"
SUPABASE_URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
SUPABASE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE", "")
VERIFY_SECRET = os.environ.get("VERIFY_SECRET", "")
SITE_URL = os.environ.get("SITE_URL", "").rstrip("/")
API_TOKEN = os.environ.get("BOT_API_TOKEN", "")
API_PORT = int(os.environ.get("PORT") or os.environ.get("API_PORT") or "8088")
ADMIN_CHANNEL_ID = str(os.environ.get("ADMIN_CHANNEL_ID", "")).strip().strip('"').strip("'")
GACHA_URL = "https://gacha.collectorcrypt.com/api/getAllWinners?slug=rare"
GACHA_PAGES = "https://gacha.collectorcrypt.com/api/getWinners"
RARIBLE_KEY = os.environ.get("RARIBLE_API_KEY", "").strip()
# Set to 1 once the website has BOT_API_TOKEN: every /v1 call must then carry it.
REQUIRE_TOKEN = os.environ.get("BOT_REQUIRE_TOKEN", "").strip().lower() in {"1", "true", "yes"}
# The duplicate-address rule only pauses accounts when this is set to 1. Off by default: in-app
# browsers and mobile networks send many members through the same few proxy addresses, so a shared
# address is not proof of a second account. With it off, matches are only written to the log.
DUPLICATE_IP_PAUSE = os.environ.get("DUPLICATE_IP_PAUSE", "").strip() == "1"
_dup_logged: set[str] = set()
# No in-memory map keyed by something a visitor controls (an address, a rate-limit key) may grow
# past this. Older entries are dropped first; the database keeps the real history.
CACHE_LIMIT = 20_000


def bound_cache(cache: dict[Any, Any], limit: int = CACHE_LIMIT) -> None:
    """Drop the oldest entries (insertion order) once the map passes the limit, down to 90%."""
    if len(cache) <= limit:
        return
    for key in list(itertools.islice(iter(cache), len(cache) - int(limit * 0.9))):
        cache.pop(key, None)
STAFF_LINK_MAX_AGE = 24 * 3600        # staff actions (points, pauses, raffles) want a fresh /verify
LOGIN_MAX_AGE = 30 * 24 * 3600         # everything else: how long one /verify lasts (LOGIN_DAYS on the site)
RPCS = {
    "ethereum": ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
    "base": ["https://mainnet.base.org", "https://base.publicnode.com"],
    "polygon": ["https://polygon-bor-rpc.publicnode.com", "https://polygon-rpc.com"],
    "robinhood": ["https://rpc.mainnet.chain.robinhood.com", "https://robinhood-rpc.publicnode.com"],
}

ROOT = Path(__file__).resolve().parent
STORE_PATH = ROOT / "local-store.json"

# Mirrors the website pay table. Multipliers are of the total bet for 3, 4, 5.
SLOT_PAY = {
    "r": (2, (25, 80, 250)),
    "seven": (3, (12, 40, 120)),
    "diamond": (4, (6, 18, 50)),
    "crown": (5, (4, 10, 28)),
    "bolt": (6, (2, 6, 16)),
    "bar": (8, (1, 3, 8)),
    "frame": (9, (1, 2, 5)),
}
LINES = [
    (0, 0, 0, 0, 0),
    (1, 1, 1, 1, 1),
    (2, 2, 2, 2, 2),
    (0, 1, 2, 1, 0),
    (2, 1, 0, 1, 2),
]
WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
YELLOW = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
_rates: dict[str, list[float]] = {}


def clean_snowflake(value: str) -> str:
    return str(value or "").strip().strip('"').strip("'").strip()


def randbelow(n: int) -> int:
    if n <= 1:
        return 0
    return secrets.randbelow(n)


def clean_name(username: str) -> str:
    text = "".join(ch for ch in str(username or "") if ch.isprintable() and ch != "\x00")
    return " ".join(text.split())[:32].strip()


def sign_link(discord_id: str, username: str = "") -> str:
    if not VERIFY_SECRET or not SITE_URL:
        raise RuntimeError("VERIFY_SECRET and SITE_URL are required")
    stamp = str(int(time.time()))
    msg = f"{discord_id}.{stamp}".encode()
    digest = hmac.new(VERIFY_SECRET.encode(), msg, hashlib.sha256).hexdigest()
    query = {"d": discord_id, "t": stamp, "s": digest}
    name = clean_name(username)
    if name:
        query["u"] = name
    return f"{SITE_URL}/verify?{urlencode(query)}"


_revoked_cache: dict[str, tuple[float, float]] = {}


def links_revoked_before(discord_id: str) -> float:
    """Links issued before this moment were signed out with /signout."""
    now = time.time()
    hit = _revoked_cache.get(discord_id)
    if hit and now - hit[0] < 60:
        return hit[1]
    revoked = 0.0
    try:
        revoked = stamp_of(profile_row(discord_id).get("sessions_revoked_before"))
    except Exception as exc:
        print(f"session revocation read: {exc}")
    _revoked_cache[discord_id] = (now, revoked)
    return revoked


def one_per_member(purpose: str):
    """Run a member's requests for one purpose one at a time (see offload.KeyedLocks).

    Keyed on the signed link only (no database call), so a forged ID cannot hold up its owner.
    Purposes are separate so a role check waiting on Discord does not hold up game points."""

    def decorate(handler):
        @functools.wraps(handler)
        async def wrapped(request: web.Request) -> web.Response:
            try:
                body = await request.json()   # aiohttp keeps the body, so the handler reads it again
            except Exception:
                body = None
            member = signed_member(body)
            if not member:
                return await handler(request)
            async with member_locks.hold(f"{purpose}:{member}"):
                return await handler(request)

        return wrapped

    return decorate


def signature_ok(discord_id: str, stamp: str, digest: str) -> bool:
    if not VERIFY_SECRET or not stamp.isdigit() or not discord_id.isdigit():
        return False
    if abs(time.time() - int(stamp)) > LOGIN_MAX_AGE:
        return False
    expected = hmac.new(VERIFY_SECRET.encode(), f"{discord_id}.{stamp}".encode(), hashlib.sha256).hexdigest()
    if len(expected) != len(digest):
        return False
    if not hmac.compare_digest(expected, digest):
        return False
    return int(stamp) >= links_revoked_before(discord_id)


async def staff_request(discord_id: str, body: dict[str, Any]) -> bool:
    """Staff actions need a staff account and a link from the last 24 hours."""
    stamp = str(body.get("t") or "")
    if not stamp.isdigit() or time.time() - int(stamp) > STAFF_LINK_MAX_AGE:
        return False
    return await member_is_staff(discord_id)


def draw_raffle(tickets: list[int]) -> dict[str, Any]:
    """Two events: unbiased shuffle, then an index into that order."""
    order = tickets[:]
    for i in range(len(order) - 1, 0, -1):
        j = randbelow(i + 1)
        order[i], order[j] = order[j], order[i]
    index = randbelow(len(order))
    digest = hashlib.sha256(",".join(str(n) for n in order).encode()).hexdigest()
    return {"order": order, "index": index, "ticket": order[index], "hash": digest}


# ---- Provably fair raffles -------------------------------------------------------------
# Each raffle's seed is fixed from the moment the raffle exists: HMAC(RAFFLE_SECRET, raffle id).
# While tickets are on sale everyone sees sha256(seed) (the "commitment"); after the draw the seed
# itself is shown. Anyone can then check sha256(seed) == commitment and recompute the winner:
#   digest = HMAC-SHA256(key=bytes.fromhex(seed), msg="<raffle id>|<eligible tickets, ascending, comma-separated>")
#   index  = int(digest, 16) mod (number of eligible tickets)
# The same tickets always give the same winner, so drawing again cannot pick someone else.
RAFFLE_SECRET = os.environ.get("RAFFLE_SECRET", "")
COMMITTED_DRAW = "c1-"   # raffles drawn before commitments existed have no seed to reveal
STORED_DRAW = "c2-"      # "c2-<seed>.<digest>": the seed is saved with the result at draw time


def stored_draw(shuffle_hash: Any) -> tuple[str, str]:
    """(seed, digest) saved with a draw, or ("", digest-or-text) for older draws."""
    text = str(shuffle_hash or "")
    if text.startswith(STORED_DRAW):
        seed, _, digest = text[len(STORED_DRAW):].partition(".")
        return seed, digest
    if text.startswith(COMMITTED_DRAW):
        return "", text[len(COMMITTED_DRAW):]
    return "", text


def raffle_proof(row: dict[str, Any]) -> tuple[str, str]:
    """(commitment, seed) to publish for a raffle row. Open raffle: the commitment from the secret.
    Drawn raffle: the seed saved at draw time and its hash, so the proof no longer depends on the
    secret (changing RAFFLE_SECRET or VERIFY_SECRET later cannot break it). Raffles drawn before
    commitments existed publish nothing."""
    raffle_id = str(row.get("id") or "")
    if row.get("status") != "drawn":
        return raffle_commitment(raffle_id), ""
    seed, _digest = stored_draw(row.get("shuffle_hash"))
    if seed:
        return hashlib.sha256(seed.encode()).hexdigest(), seed
    if str(row.get("shuffle_hash") or "").startswith(COMMITTED_DRAW):
        # drawn by the first version, which did not save the seed: still derived from the secret
        commitment = raffle_commitment(raffle_id)
        return commitment, raffle_seed(raffle_id) if commitment else ""
    return "", ""


def raffle_seed(raffle_id: str) -> str:
    key = RAFFLE_SECRET or VERIFY_SECRET
    if not key:
        raise RuntimeError("Set RAFFLE_SECRET on the bot before drawing raffles.")
    return hmac.new(key.encode(), f"raffle-seed|{raffle_id}".encode(), hashlib.sha256).hexdigest()


def raffle_commitment(raffle_id: str) -> str:
    try:
        return hashlib.sha256(raffle_seed(raffle_id).encode()).hexdigest()
    except RuntimeError:
        return ""


def fair_draw(seed: str, raffle_id: str, tickets: list[int]) -> dict[str, Any]:
    order = sorted({int(n) for n in tickets})
    message = f"{raffle_id}|{','.join(str(n) for n in order)}".encode()
    digest = hmac.new(bytes.fromhex(seed), message, hashlib.sha256).hexdigest()
    index = int(digest, 16) % len(order)
    return {"order": order, "index": index, "ticket": order[index], "hash": digest}


def spin_slots(bet: int) -> dict[str, Any]:
    bag: list[str] = []
    for symbol, (weight, _pay) in SLOT_PAY.items():
        bag.extend([symbol] * weight)
    grid = [[bag[randbelow(len(bag))] for _ in range(3)] for _ in range(5)]
    total = 0
    wins = []
    for li, line in enumerate(LINES):
        first = grid[0][line[0]]
        count = 1
        for reel in range(1, 5):
            if grid[reel][line[reel]] != first:
                break
            count += 1
        if count < 3:
            continue
        mult = SLOT_PAY[first][1][count - 3]
        payout = round(bet * mult)
        if payout:
            wins.append({"line": li, "symbol": first, "count": count, "payout": payout})
            total += payout
    return {"grid": grid, "wins": wins, "total": total}


def limited(key: str, cap: int = 8, window: float = 30) -> bool:
    now = time.time()
    bucket = [t for t in _rates.get(key, []) if now - t < window]
    if len(bucket) >= cap:
        _rates[key] = bucket
        return False
    bucket.append(now)
    _rates[key] = bucket
    return True


class Memory:
    """JSON fallback so the process runs before Supabase is filled in."""

    def __init__(self) -> None:
        self.lock = threading.RLock()   # handlers reach the store from the database threads
        self.data: dict[str, Any] = {
            "profiles": {},
            "ledger": [],
            "raffles": [],
            "tickets": [],
            "channels": {},
            "events": [],
            "attendance": [],
            "audience_draws": [],
        }
        if STORE_PATH.exists():
            try:
                self.data.update(json.loads(STORE_PATH.read_text()))
            except json.JSONDecodeError:
                pass

    def save(self) -> None:
        with self.lock:
            STORE_PATH.write_text(json.dumps(self.data, indent=2))

    def profile(self, discord_id: str, username: str = "") -> dict[str, Any]:
        with self.lock:
            return self._profile(discord_id, username)

    def _profile(self, discord_id: str, username: str = "") -> dict[str, Any]:
        row = self.data["profiles"].get(discord_id)
        if not row:
            row = {
                "discord_id": discord_id,
                "username": username,
                "points": 100,
                "weekly_points": 0,
                "banned_until": None,
                "is_admin": False,
            }
            self.data["profiles"][discord_id] = row
            self.save()
        elif username:
            row["username"] = username
            self.save()
        return row

    def award(self, discord_id: str, delta: int, reason: str, kind: str) -> int:
        with self.lock:
            return self._award(discord_id, delta, reason, kind)

    def _award(self, discord_id: str, delta: int, reason: str, kind: str) -> int:
        row = self._profile(discord_id)
        paused = row.get("banned_until")
        if kind == "earn" and isinstance(paused, (int, float)) and paused > time.time():
            return int(row["points"])
        if kind == "spend" and int(row["points"]) + delta < 0:
            raise ValueError("insufficient")
        row["points"] = int(row["points"]) + delta
        if reason in CASINO_REASONS and kind in ("earn", "spend", "refund"):
            before = int(row.get("weekly_casino_net") or 0)
            row["weekly_casino_net"] = before + delta
            row["weekly_points"] = int(row.get("weekly_points") or 0) + max(0, before + delta) - max(0, before)
        elif kind == "earn" and delta > 0:
            row["weekly_points"] = int(row.get("weekly_points") or 0) + delta
        self.data["ledger"].append({"discord_id": discord_id, "delta": delta, "reason": reason, "kind": kind, "at": time.time()})
        self.save()
        return int(row["points"])


MEM = Memory()
sb: Any = None


def supabase():
    global sb
    if sb is not None or not (SUPABASE_URL and SUPABASE_KEY):
        return sb
    from supabase import create_client

    try:
        from supabase import ClientOptions

        sb = create_client(SUPABASE_URL, SUPABASE_KEY, options=ClientOptions(postgrest_client_timeout=8))
    except Exception:
        sb = create_client(SUPABASE_URL, SUPABASE_KEY)
    return sb


def award(discord_id: str, delta: int, reason: str, kind: str) -> int:
    client = supabase()
    if client is None:
        return MEM.award(discord_id, delta, reason, kind)
    res = client.rpc("award_points", {"p_discord": discord_id, "p_delta": delta, "p_reason": reason, "p_kind": kind}).execute()
    return int(res.data)


def ensure_profile(user: discord.abc.User) -> None:
    name = clean_name(getattr(user, "display_name", "") or "") or "collector"
    client = supabase()
    if client is None:
        MEM.profile(str(user.id), name)
        return
    client.table("profiles").upsert(
        {"discord_id": str(user.id), "username": name},
        on_conflict="discord_id",
    ).execute()


def is_staff(interaction: discord.Interaction) -> bool:
    if staff_by_identity(str(interaction.user.id), str(getattr(interaction.user, "name", "") or "")):
        return True
    if not isinstance(interaction.user, discord.Member):
        return False
    if ADMIN_ROLE_ID and any(str(role.id) == ADMIN_ROLE_ID for role in interaction.user.roles):
        return True
    return interaction.user.guild_permissions.administrator


class Droid(discord.Client):
    def __init__(self) -> None:
        intents = discord.Intents.default()
        intents.voice_states = True
        intents.message_content = True
        super().__init__(intents=intents)
        self.tree = app_commands.CommandTree(self)
        self._gacha_task: asyncio.Task[None] | None = None
        self._board_task: asyncio.Task[None] | None = None
        self._reward_task: asyncio.Task[None] | None = None
        self._room_task: asyncio.Task[None] | None = None
        self._audience_task: asyncio.Task[None] | None = None

    async def setup_hook(self) -> None:
        if GUILD_ID:
            guild = discord.Object(id=int(GUILD_ID))
            self.tree.copy_global_to(guild=guild)
            await self.tree.sync(guild=guild)
        else:
            await self.tree.sync()

    async def on_ready(self) -> None:
        if self._gacha_task is None:
            self._gacha_task = asyncio.create_task(gacha_loop(self))
        if self._board_task is None:
            self._board_task = asyncio.create_task(leaderboard_loop(self))
        if self._reward_task is None:
            self._reward_task = asyncio.create_task(reward_loop())
        if rooms is not None and self._room_task is None:
            rooms.configure(award, poker_hand_reward, casino_award, blackjack_hand_reward, games_limit_left)
            self._room_task = asyncio.create_task(room_loop())
        if self._audience_task is None:
            self._audience_task = asyncio.create_task(resume_audience_draws())

    async def on_message(self, message: discord.Message) -> None:
        if message.author.bot:
            return
        if message.guild is None:
            await audience_on_dm(message)
            return
        if message.content.strip().lower() != "!balance":
            return
        await off(ensure_profile, message.author)
        text = await off(balance_text, message.author)
        try:
            await message.author.send(text)
        except discord.Forbidden:
            await message.channel.send(f"{message.author.mention} I can't DM you. Use /balance.", delete_after=12)
            return
        try:
            await message.delete()
        except discord.HTTPException:
            pass


client = Droid()
VERIFY_REPLIES: dict[str, dict[str, Any]] = {}


def verify_text(url: str) -> str:
    return "\n".join(
        [
            "This link is only for you. It already carries your Discord ID.",
            "Open it and connect your wallet on the verification page. "
            "That is how you get your Discord roles, and how you unlock the minigames, raffles, and the Discord point system.",
            "One wallet is enough, EVM or Solana. Nothing is signed.",
            url,
        ]
    )


@client.tree.command(name="verify", description="Link Discord to the Rarible floor")
async def verify_cmd(interaction: discord.Interaction) -> None:
    if not limited(f"verify:{interaction.user.id}"):
        await interaction.response.send_message("Slow down a moment.", ephemeral=True)
        return
    try:
        await off(ensure_profile, interaction.user)
    except Exception as exc:
        print(f"verify profile: {exc}")
    try:
        url = sign_link(str(interaction.user.id), interaction.user.display_name)
    except RuntimeError as exc:
        await interaction.response.send_message(str(exc), ephemeral=True)
        return
    VERIFY_REPLIES[str(interaction.user.id)] = {
        "token": interaction.token,
        "app_id": str(interaction.application_id),
        "url": url,
        "at": time.time(),
    }
    await interaction.response.send_message(verify_text(url), ephemeral=True)


@client.tree.command(name="signout", description="Turn off every Rarible floor link you were sent")
async def signout_cmd(interaction: discord.Interaction) -> None:
    discord_id = str(interaction.user.id)
    now = datetime.now(timezone.utc)

    def revoke() -> None:
        client_db = supabase()
        if client_db is None:
            MEM.profile(discord_id)["sessions_revoked_before"] = now.timestamp()
            MEM.save()
        else:
            client_db.table("profiles").update({"sessions_revoked_before": now.isoformat()}).eq("discord_id", discord_id).execute()

    try:
        await off(revoke)
    except Exception as exc:
        print(f"signout: {exc}")
        await interaction.response.send_message("Sign-out is not set up yet. Ask staff to run the database update.", ephemeral=True)
        return
    _revoked_cache.pop(discord_id, None)
    _staff_cache.pop(discord_id, None)
    await interaction.response.send_message("Every link you were sent is now signed out. Use /verify for a new one.", ephemeral=True)


async def send_balance(interaction: discord.Interaction) -> None:
    await off(ensure_profile, interaction.user)
    try:
        text = await off(balance_text, interaction.user)
    except RuntimeError as exc:
        await interaction.response.send_message(str(exc), ephemeral=True)
        return
    await interaction.response.send_message(text, ephemeral=True)


@client.tree.command(name="balance", description="Your Rarible Points and the floor link")
async def balance_cmd(interaction: discord.Interaction) -> None:
    await send_balance(interaction)


@client.tree.command(name="points", description="Your Rarible Points and the floor link")
async def points_cmd(interaction: discord.Interaction) -> None:
    await send_balance(interaction)


@client.tree.command(name="leaderboard", description="Weekly points board")
async def board_cmd(interaction: discord.Interaction) -> None:
    try:
        rows = (await shared_read("board", 5, board_rows))[:10]
    except Exception as exc:
        print(f"weekly reset: {exc}")
        rows = []
    if not rows:
        await interaction.response.send_message("The board is empty.", ephemeral=True)
        return
    lines = [f"{i + 1}. {row['username']} — {row['weekly_points']}" for i, row in enumerate(rows)]
    await interaction.response.send_message("\n".join(lines))


def can_draw(interaction: discord.Interaction) -> bool:
    if is_staff(interaction):
        return True
    user = interaction.user
    return isinstance(user, discord.Member) and user.guild_permissions.manage_events


@client.tree.command(name="audiencedraw", description="Draw a random person from the live stage audience")
@app_commands.guild_only()
@app_commands.default_permissions(manage_events=True)
@app_commands.describe(stage="Stage to draw from. Leave empty to use the only live stage, or the one you are in.")
async def audiencedraw_cmd(interaction: discord.Interaction, stage: discord.StageChannel | None = None) -> None:
    if GUILD_ID and interaction.guild_id and str(interaction.guild_id) != GUILD_ID:
        await interaction.response.send_message("This bot is locked to a different server.", ephemeral=True)
        return
    if not can_draw(interaction):
        await interaction.response.send_message("Only staff can draw from the stage.", ephemeral=True)
        return
    if not limited(f"audiencedraw:{interaction.user.id}", cap=1, window=5):
        await interaction.response.send_message("Wait a few seconds before drawing again.", ephemeral=True)
        return
    guild = interaction.guild
    if guild is None:
        await interaction.response.send_message("This command only works inside the server.", ephemeral=True)
        return
    chosen = stage or infer_stage(interaction)
    if isinstance(chosen, str):
        await interaction.response.send_message(chosen, ephemeral=True)
        return
    await interaction.response.defer()
    await run_audience_draw(interaction, chosen)


raffle_group = app_commands.Group(name="raffle", description="Raffle tickets")


@raffle_group.command(name="list", description="Open raffles")
async def raffle_list(interaction: discord.Interaction) -> None:
    def open_raffles() -> list[dict[str, Any]]:
        sb_client = supabase()
        if sb_client is None:
            return [r for r in MEM.data["raffles"] if r.get("status") == "open"]
        return sb_client.table("raffles").select("title,prize,ends_at").eq("status", "open").limit(3).execute().data or []

    rows = await off(open_raffles)
    if not rows:
        await interaction.response.send_message("No open raffles.", ephemeral=True)
        return
    await interaction.response.send_message("\n".join(f"{r['title']} — {r['prize']}" for r in rows))


@raffle_group.command(name="buy", description="Buy raffle tickets, 100 points each")
@app_commands.describe(raffle_id="Raffle id", count="Tickets to buy. Each raffle has its own limit.")
async def raffle_buy(interaction: discord.Interaction, raffle_id: str, count: app_commands.Range[int, 1, 100]) -> None:
    if not limited(f"raffle:{interaction.user.id}"):
        await interaction.response.send_message("Slow down a moment.", ephemeral=True)
        return
    if supabase() is None:
        await interaction.response.send_message("Buying tickets needs Supabase. The site demo can still sell them locally.", ephemeral=True)
        return
    # Discord gives a command three seconds to answer; the checks can take longer.
    await interaction.response.defer(ephemeral=True)
    try:
        await off(ensure_profile, interaction.user)
        problem, _status, points, first = await buy_raffle_tickets(str(interaction.user.id), raffle_id.strip(), int(count))
    except Exception as exc:
        print(f"raffle buy: {exc}")
        problem, points, first = "The tickets could not be bought. Check the raffle id, then your balance, and try again.", 0, 0
    note = problem or f"Tickets {first}–{first + int(count) - 1}. You have {points} points left."
    await interaction.followup.send(note, ephemeral=True)


@raffle_group.command(name="draw", description="Staff: shuffle, then pick an index")
@app_commands.describe(raffle_id="Raffle id")
async def raffle_draw_cmd(interaction: discord.Interaction, raffle_id: str) -> None:
    if not is_staff(interaction):
        await interaction.response.send_message("Staff only.", ephemeral=True)
        return
    sb_client = supabase()
    if sb_client is None:
        await interaction.response.send_message("Supabase is not configured.", ephemeral=True)
        return

    def draw() -> tuple[str, dict[str, Any]]:
        current = sb_client.table("raffles").select("status").eq("id", raffle_id).limit(1).execute().data or []
        if current and current[0].get("status") == "drawn":
            # A winner is final here. A deliberate redraw is a separate, visible staff action on the site.
            return "kept", {}
        result = settle_raffle(sb_client, raffle_id)
        if result in {"missing", "empty", "paused", "kept"}:
            return result, {}
        return result, (sb_client.table("raffles").select("winning_ticket,winner_id,shuffle_hash,draw_index").eq("id", raffle_id).limit(1).execute().data or [{}])[0]

    try:
        async with raffle_locks.hold(str(raffle_id)):
            result, row = await off(draw)
    except Exception as exc:
        print(f"raffle draw: {exc}")
        await interaction.response.send_message("The draw did not finish.", ephemeral=True)
        return
    if result in {"missing", "empty", "paused", "kept"}:
        notes = {"missing": "No such raffle.", "empty": "No tickets.", "paused": "Every ticket holder is paused.", "kept": "That raffle already has a winner."}
        await interaction.response.send_message(notes[result], ephemeral=True)
        return
    await interaction.response.send_message(
        f"Winner <@{row.get('winner_id')}> · ticket {row.get('winning_ticket')}\nSeed {stored_draw(row.get('shuffle_hash'))[0]} (sha256 of it was shown while tickets were on sale)\nIndex {row.get('draw_index')}"
    )


client.tree.add_command(raffle_group)


def authorized(request: web.Request) -> bool:
    header = request.headers.get("Authorization", "")
    if not API_TOKEN or not header.startswith("Bearer "):
        return False
    return hmac.compare_digest(header.removeprefix("Bearer ").strip(), API_TOKEN)


async def health(_: web.Request) -> web.Response:
    return web.json_response({"ok": True, "supabase": bool(SUPABASE_URL and SUPABASE_KEY), "tables_open": not _tables_closed})


def roulette_hit(kind: str, number: int) -> tuple[bool, int]:
    if kind.startswith("n:"):
        return (number == int(kind[2:]), 36)
    table = {
        "yellow": (number in YELLOW, 2),
        "black": (number != 0 and number not in YELLOW, 2),
        "odd": (number != 0 and number % 2 == 1, 2),
        "even": (number != 0 and number % 2 == 0, 2),
        "low": (1 <= number <= 18, 2),
        "high": (number >= 19, 2),
        "d1": (1 <= number <= 12, 3),
        "d2": (13 <= number <= 24, 3),
        "d3": (number >= 25, 3),
    }
    return table.get(kind, (False, 0))


PROFILE_COLUMNS = "points,weekly_points,wallet,wallet_evm,wallet_sol,country,username,banned_until"
PROOF_COLUMNS = "wallet_evm_proved_at,wallet_sol_proved_at,sessions_revoked_before"
_proof_columns_ready = True


_name_cache: dict[str, tuple[float, str]] = {}


def known_name(discord_id: str) -> str:
    """The member's name as the bot saved it at /verify. Names sent by the browser are not signed,
    so they are never trusted for anything other members see."""
    now = time.time()
    hit = _name_cache.get(discord_id)
    if hit and now - hit[0] < 300:
        return hit[1]
    try:
        name = clean_name(str(profile_row(discord_id).get("username") or "")) or "collector"
    except Exception:
        name = "collector"
    _name_cache[discord_id] = (now, name)
    return name


def profile_row(discord_id: str) -> dict[str, Any]:
    global _proof_columns_ready
    client = supabase()
    if client is None:
        return MEM.profile(discord_id)
    if _proof_columns_ready:
        try:
            res = client.table("profiles").select(f"{PROFILE_COLUMNS},{PROOF_COLUMNS}").eq("discord_id", discord_id).limit(1).execute()
            rows = res.data or []
            return rows[0] if rows else {}
        except Exception as exc:
            _proof_columns_ready = False
            print(f"profile proof columns missing, run deploy/supabase/security-hardening.sql: {exc}")
    res = client.table("profiles").select(PROFILE_COLUMNS).eq("discord_id", discord_id).limit(1).execute()
    rows = res.data or []
    return rows[0] if rows else {}


def has_joined(row: dict[str, Any]) -> bool:
    wallet = row.get("wallet_evm") or row.get("wallet_sol") or row.get("wallet")
    return bool(wallet and row.get("country"))


def balance_text(user: discord.abc.User) -> str:
    row = profile_row(str(user.id))
    points = int(row.get("points") or 0)
    weekly = int(row.get("weekly_points") or 0)
    if not SITE_URL:
        return f"{points} Rarible Points · {weekly} this week"
    if has_joined(row):
        return f"{points} Rarible Points · {weekly} this week\nYour seat is open.\n{SITE_URL}/play"
    return f"{points} Rarible Points · {weekly} this week\nSave both wallets and your country, then the tables open.\n{sign_link(str(user.id), user.display_name)}"


def _text(value: Any) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, (int, float)):
        return str(value)
    return ""


def _trait(nft: dict[str, Any], name: str) -> str:
    content = nft.get("content") if isinstance(nft.get("content"), dict) else {}
    meta = content.get("metadata") if isinstance(content.get("metadata"), dict) else {}
    attrs = meta.get("attributes")
    if not isinstance(attrs, list):
        return ""
    for row in attrs:
        if isinstance(row, dict) and row.get("trait_type") == name:
            return _text(row.get("value"))
    return ""


def _card_image(nft: dict[str, Any]) -> str:
    content = nft.get("content") if isinstance(nft.get("content"), dict) else {}
    files = content.get("files") if isinstance(content.get("files"), list) else []
    front = next((row for row in files if isinstance(row, dict) and "/front/" in _text(row.get("uri"))), None)
    pick = front or (files[0] if files and isinstance(files[0], dict) else None)
    if isinstance(pick, dict):
        url = _text(pick.get("cc_cdn")) or _text(pick.get("cdn_uri")) or _text(pick.get("uri"))
        if url.startswith("http"):
            return url
    links = content.get("links") if isinstance(content.get("links"), dict) else {}
    image = _text(links.get("image"))
    return image if image.startswith("http") else ""


def _epoch(value: str) -> float:
    if not value:
        return 0
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0


def _money(value: Any) -> str:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return ""
    if number >= 100:
        return f"{number:,.0f}"
    if number >= 1:
        return f"{number:,.2f}"
    return f"{number:,.4f}"


async def fetch_gacha() -> list[dict[str, Any]]:
    async with aiohttp.ClientSession() as session:
        async with session.get(GACHA_URL, headers={"accept": "application/json"}, timeout=aiohttp.ClientTimeout(total=20)) as res:
            if res.status != 200:
                return None
            body = await res.json()
    rows = body.get("data") if isinstance(body, dict) else []
    pulls: list[dict[str, Any]] = []
    if not isinstance(rows, list):
        return pulls
    for row in rows:
        if not isinstance(row, dict) or row.get("memo_slug") != "rare":
            continue
        nft = row.get("nft") if isinstance(row.get("nft"), dict) else {}
        mint = _text(row.get("nft_address"))
        if not mint:
            continue
        stamp = _text(row.get("created_at"))
        at = _epoch(stamp)
        try:
            usd = float(row.get("insuredValue") or 0)
        except (TypeError, ValueError):
            usd = 0
        name = _trait(nft, "Card Name") or "Pulled card"
        grade = " ".join(part for part in (_trait(nft, "Grading Company"), _trait(nft, "The Grade")) if part)
        card_set = _trait(nft, "Set")
        pulls.append(
            {
                "id": f"{mint}-{stamp}",
                "at": at,
                "name": name,
                "grade": grade or "Ungraded",
                "set": card_set,
                "value": _money(row.get("insuredValue")),
                "usd": usd if usd > 0 else 0,
                "winner": _text(row.get("winner")),
                "image": _card_image(nft),
                "href": f"https://rarible.com/gacha/items/{mint}",
                "offer": f"https://rwa.rarible.com/marketplace/{mint}",
            }
        )
    pulls.sort(key=lambda item: item["at"])
    return pulls


def load_seen() -> float | None:
    path = ROOT / "gacha-seen.json"
    if not path.exists():
        return None
    try:
        return float(json.loads(path.read_text()).get("at") or 0)
    except (json.JSONDecodeError, TypeError, ValueError):
        return None


def save_seen(at: float) -> None:
    (ROOT / "gacha-seen.json").write_text(json.dumps({"at": at}))


def configured_gacha_channel() -> str:
    client = supabase()
    if client is not None:
        res = client.table("channel_config").select("gacha_channel").limit(1).execute()
        return str((res.data or [{}])[0].get("gacha_channel") or "")
    return str(MEM.data.get("channels", {}).get("gacha") or "")


async def gacha_channel(bot: discord.Client) -> discord.TextChannel | None:
    raw = clean_snowflake(os.environ.get("GACHA_CHANNEL_ID", ""))
    if not raw.isdigit():
        raw = await off(configured_gacha_channel)
    if not str(raw).isdigit():
        return None
    found = bot.get_channel(int(raw))
    if isinstance(found, discord.TextChannel):
        return found
    try:
        fetched = await bot.fetch_channel(int(raw))
    except discord.HTTPException:
        return None
    return fetched if isinstance(fetched, discord.TextChannel) else None


SALES_URL = "https://api.rarible.org/v0.1/activities/search"
BFF_URL = "https://bff.rarible.com/api/market"
PAID_UNTIL = "2035-01-01T00:00:00+00:00"
BFF_HEADERS = {
    "accept": "application/json",
    "content-type": "application/json",
    "user-agent": "Mozilla/5.0",
    "origin": "https://rarible.com",
    "referer": "https://rarible.com/all",
}


def dollar_points(usd: float, minimum: float) -> int:
    if usd < minimum:
        return 0
    points = int(usd) * 10
    return 2_000_000_000 if points > 2_000_000_000 else points


def paid_seen(key: str) -> bool:
    client = supabase()
    if client is None:
        return key in MEM.data.setdefault("paid", {})
    found = client.table("verify_nonces").select("nonce").eq("nonce", key).limit(1).execute()
    return bool(found.data)


def paid_mark(key: str, discord_id: str) -> bool:
    if paid_seen(key):
        return False
    client = supabase()
    if client is None:
        MEM.data.setdefault("paid", {})[key] = discord_id
        MEM.save()
        return True
    try:
        client.table("verify_nonces").insert({"nonce": key, "discord_id": discord_id, "expires_at": PAID_UNTIL}).execute()
    except Exception:
        return False
    return True


def paid_clear(key: str) -> None:
    client = supabase()
    if client is None:
        MEM.data.setdefault("paid", {}).pop(key, None)
        MEM.save()
        return
    try:
        client.table("verify_nonces").delete().eq("nonce", key).execute()
    except Exception:
        return


def load_wallets() -> list[dict[str, Any]]:
    client = supabase()
    if client is None:
        rows = list(MEM.data["profiles"].values())
    else:
        try:
            found = (
                client.table("profiles")
                .select("discord_id,wallet_evm,wallet_sol,wallet_evm_proved_at,wallet_sol_proved_at,created_at,country")
                .limit(1000)
                .execute()
            )
        except Exception as exc:
            print(f"purchase rewards paused until security-hardening.sql runs: {exc}")
            return []
        rows = found.data or []
    ready = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        if not row.get("country"):
            continue
        # A purchase only pays the account that proved it owns the buying wallet.
        row = {
            **row,
            "wallet_evm": row.get("wallet_evm") if row.get("wallet_evm_proved_at") else "",
            "wallet_sol": row.get("wallet_sol") if row.get("wallet_sol_proved_at") else "",
        }
        if not (row.get("wallet_evm") or row.get("wallet_sol")):
            continue
        ready.append(row)
    return ready


def match_wallet(wallets: list[dict[str, Any]], raw: str) -> dict[str, Any] | None:
    body = raw.split(":")[-1].strip() if raw else ""
    if not body:
        return None
    if body.lower().startswith("0x"):
        needle = body.lower()
        for row in wallets:
            evm = str(row.get("wallet_evm") or "").strip().lower()
            if evm and evm == needle:
                return row
        return None
    for row in wallets:
        sol = str(row.get("wallet_sol") or "").strip()
        if sol and sol == body:
            return row
    return None


def _usd_amount(value: Any) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0
    if number != number or number < 0:
        return 0
    return number


def price_usd(price: Any) -> float:
    if not isinstance(price, dict):
        return 0
    try:
        amount = float(price.get("amount"))
        currency = price.get("currency") if isinstance(price.get("currency"), dict) else {}
        rate = float(currency.get("usdExchangeRate"))
    except (TypeError, ValueError):
        return 0
    if amount < 0 or rate < 0:
        return 0
    return amount * rate


async def fetch_protocol_sales() -> list[dict[str, Any]] | None:
    payload = {"size": 50, "filter": {"types": ["SELL"], "sources": ["RARIBLE"]}}
    headers = {"accept": "application/json", "content-type": "application/json", "X-API-KEY": RARIBLE_KEY}
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(SALES_URL, json=payload, headers=headers, timeout=aiohttp.ClientTimeout(total=20)) as res:
                if res.status != 200:
                    print(f"rewards: rarible sales HTTP {res.status}")
                    return None
                body = await res.json(content_type=None)
    except Exception as exc:
        print(f"rewards: rarible sales {exc}")
        return None
    rows = []
    if isinstance(body, dict):
        rows = body.get("activities") if isinstance(body.get("activities"), list) else body.get("items")
    if not isinstance(rows, list):
        return []
    sales = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        kind = _text(row.get("@type") or row.get("type")).upper()
        if kind and "SELL" not in kind:
            continue
        buyer = row.get("buyer")
        buyer_text = _text(buyer.get("wallet") or buyer.get("id")) if isinstance(buyer, dict) else _text(buyer)
        usd = _usd_amount(row.get("priceUsd") if row.get("priceUsd") not in (None, "") else row.get("amountUsd"))
        if usd <= 0:
            usd = price_usd(row.get("price"))
        ident = _text(row.get("id")) or f"{_text(row.get('date'))}:{buyer_text}:{usd}"
        sales.append({"id": ident, "at": _epoch(_text(row.get("date"))), "buyer": buyer_text, "usd": usd})
    return sales


async def fetch_bff_sales() -> list[dict[str, Any]] | None:
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(
                f"{BFF_URL}/collections/search",
                json={"text": "", "size": 6, "blockchains": [], "sort": "VOLUME_DESC"},
                headers=BFF_HEADERS,
                timeout=aiohttp.ClientTimeout(total=20),
            ) as res:
                if res.status != 200:
                    print(f"rewards: sales board HTTP {res.status}")
                    return None
                board = await res.json(content_type=None)
            ids = [_text(row.get("id")) for row in board if isinstance(row, dict)] if isinstance(board, list) else []
            ids = [item for item in ids if item][:6]
            if not ids:
                return []
            sales = []
            for collection in ids:
                async with session.get(
                    f"{BFF_URL}/collections/{quote(collection, safe='')}/activity",
                    headers=BFF_HEADERS,
                    timeout=aiohttp.ClientTimeout(total=20),
                ) as res:
                    if res.status != 200:
                        continue
                    body = await res.json(content_type=None)
                rows = body.get("activities") if isinstance(body, dict) and isinstance(body.get("activities"), list) else []
                for row in rows:
                    if not isinstance(row, dict) or row.get("type") != "SELL":
                        continue
                    buyer = _text(row.get("buyer"))
                    usd = price_usd(row.get("price"))
                    ident = _text(row.get("id")) or f"{_text(row.get('date'))}:{buyer}:{usd}"
                    sales.append({"id": ident, "at": _epoch(_text(row.get("date"))), "buyer": buyer, "usd": usd})
    except Exception as exc:
        print(f"rewards: sales board {exc}")
        return None
    return sales


async def fetch_sales() -> list[dict[str, Any]] | None:
    direct = await fetch_protocol_sales()
    if direct is not None:
        return direct
    return await fetch_bff_sales()


def grant_purchase(kind: str, item: dict[str, Any], wallets: list[dict[str, Any]], minimum: float) -> None:
    key = f"paid:{kind}:{item['id']}"[:500]
    if paid_seen(key):
        return
    row = match_wallet(wallets, str(item.get("buyer") or item.get("winner") or ""))
    if row is None:
        return
    joined = _epoch(_text(row.get("created_at")))
    at = float(item.get("at") or 0)
    if not joined or not at or at < joined:
        paid_mark(key, "skip")
        return
    points = dollar_points(float(item.get("usd") or 0), minimum)
    if points <= 0:
        paid_mark(key, str(row.get("discord_id") or "skip"))
        return
    dollars = int(float(item.get("usd") or 0))
    label = "Marketplace" if kind == "sale" else "Gacha pull"
    discord_id = str(row["discord_id"])
    if not paid_mark(key, discord_id):
        return
    try:
        award(discord_id, points, f"{label} ${dollars}", "earn")
    except Exception as exc:
        paid_clear(key)
        print(f"rewards: {label} award failed: {exc}")
        return
    print(f"rewards: {discord_id} +{points} {label} ${dollars}")


async def prime_rewards() -> None:
    sales = await fetch_sales()
    pulls = await fetch_gacha()
    if sales is None or pulls is None:
        print("rewards: waiting for the sales and gacha feeds before the starting line")
        return
    def mark_all() -> None:
        for sale in sales:
            paid_mark(f"paid:sale:{sale['id']}"[:500], "skip")
        for pull in pulls:
            paid_mark(f"paid:gacha:{pull['id']}"[:500], "skip")
        paid_mark("paid:cursor", "skip")

    await off(mark_all)
    print(f"rewards: starting line set, left {len(sales)} current sales and {len(pulls)} current pulls unpaid")


def grant_purchases(kind: str, items: list[dict[str, Any]], wallets: list[dict[str, Any]], minimum: float) -> None:
    for item in items:
        grant_purchase(kind, item, wallets, minimum)


async def reward_once() -> None:
    if not await off(paid_seen, "paid:cursor"):
        await prime_rewards()
        return
    wallets = await off(load_wallets)
    sales = await fetch_sales()
    if sales is not None:
        await off(grant_purchases, "sale", sales, wallets, 0)
    pulls = await fetch_gacha()
    if pulls is not None:
        await off(grant_purchases, "gacha", pulls, wallets, 10)


async def reward_loop() -> None:
    await asyncio.sleep(20)
    while True:
        try:
            await reward_once()
        except Exception as exc:
            print(f"rewards: {exc}")
        await asyncio.sleep(120)


async def gacha_loop(bot: discord.Client) -> None:
    seen = load_seen()
    primed = seen is None
    while not bot.is_closed():
        try:
            pulls = await fetch_gacha()
            if not pulls:
                await asyncio.sleep(45)
                continue
            newest = max(float(item["at"]) for item in pulls)
            if primed:
                save_seen(newest)
                primed = False
                seen = newest
                await asyncio.sleep(45)
                continue
            channel = await gacha_channel(bot)
            if channel is None:
                print("gacha feed: GACHA_CHANNEL_ID is missing, or the bot cannot see that channel")
                await asyncio.sleep(45)
                continue
            cursor = seen or 0
            for item in pulls:
                if float(item["at"]) <= cursor:
                    continue
                embed = discord.Embed(title=str(item["name"]), url=str(item["href"]), color=0xD6FF00)
                detail = str(item["grade"])
                if item["set"]:
                    detail = f"{detail}\n{item['set']}"
                if item["value"]:
                    detail = f"{detail}\n${item['value']}"
                offer = str(item.get("offer") or "")
                if offer.startswith("https://"):
                    detail = f"{detail}\n[Make an offer]({offer})"
                embed.description = detail
                if item["image"]:
                    embed.set_image(url=str(item["image"]))
                try:
                    await channel.send(embed=embed)
                except discord.HTTPException as exc:
                    print(f"gacha feed: post failed: {exc}")
                    break
                cursor = float(item["at"])
                save_seen(cursor)
            seen = cursor
        except Exception as exc:
            print(f"gacha feed: {exc}")
        await asyncio.sleep(45)


def valid_evm(value: str) -> bool:
    return value.startswith("0x") and len(value) == 42 and value[2:].isalnum()


def valid_sol(value: str) -> bool:
    return bool(re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{32,44}", value))


def _profile_rows() -> list[dict[str, Any]]:
    return [row for row in MEM.data.get("profiles", {}).values() if isinstance(row, dict)]


def _take_holders(found: dict[str, dict[str, Any]], rows: list[dict[str, Any]], evm_key: str, sol: str, keeper: str) -> None:
    for row in rows:
        discord_id = str(row.get("discord_id") or "")
        if not discord_id or discord_id == keeper:
            continue
        owned_evm = str(row.get("wallet_evm") or "").strip().lower()
        owned_sol = str(row.get("wallet_sol") or "").strip()
        legacy = str(row.get("wallet") or "").strip()
        legacy_evm = legacy.lower() if legacy.startswith("0x") else ""
        legacy_sol = legacy if legacy and not legacy.startswith("0x") else ""
        hit_evm = bool(evm_key) and evm_key in {owned_evm, legacy_evm}
        hit_sol = bool(sol) and sol in {owned_sol, legacy_sol}
        if hit_evm or hit_sol:
            found[discord_id] = row


def wallet_holders(evm: str, sol: str, keeper: str) -> list[dict[str, Any]]:
    """Other Discord accounts that already saved this EVM or Solana address."""
    evm_key = evm.lower()
    found: dict[str, dict[str, Any]] = {}
    client = supabase()
    if client is None:
        _take_holders(found, _profile_rows(), evm_key, sol, keeper)
        return list(found.values())
    columns = "discord_id,username,wallet,wallet_evm,wallet_sol"
    queries: list[Any] = []
    try:
        if evm_key:
            queries.append(client.table("profiles").select(columns).ilike("wallet_evm", evm).limit(30))
            queries.append(client.table("profiles").select(columns).ilike("wallet", evm).limit(30))
        if sol:
            queries.append(client.table("profiles").select(columns).eq("wallet_sol", sol).limit(30))
            queries.append(client.table("profiles").select(columns).eq("wallet", sol).limit(30))
        for query in queries:
            _take_holders(found, query.execute().data or [], evm_key, sol, keeper)
    except Exception as exc:
        print(f"wallet holders: {exc}")
    return list(found.values())


def clear_shared_wallet(row: dict[str, Any], evm: str, sol: str) -> None:
    discord_id = str(row.get("discord_id") or "")
    if not discord_id:
        return
    evm_key = evm.lower()
    owned_evm = str(row.get("wallet_evm") or "").strip()
    owned_sol = str(row.get("wallet_sol") or "").strip()
    legacy = str(row.get("wallet") or "").strip()
    next_evm = "" if evm_key and owned_evm.lower() == evm_key else owned_evm
    next_sol = "" if sol and owned_sol == sol else owned_sol
    next_legacy = legacy
    if evm_key and legacy.lower() == evm_key:
        next_legacy = next_evm or next_sol
    if sol and legacy == sol:
        next_legacy = next_sol or next_evm
    patch = {"wallet_evm": next_evm, "wallet_sol": next_sol, "wallet": next_legacy or next_evm or next_sol}
    client = supabase()
    if client is None:
        saved = MEM.data["profiles"].get(discord_id)
        if isinstance(saved, dict):
            saved.update(patch)
            MEM.save()
        return
    try:
        client.table("profiles").update(patch).eq("discord_id", discord_id).execute()
    except Exception as exc:
        print(f"wallet clear {discord_id}: {exc}")


async def strip_catalog_roles(discord_id: str) -> None:
    """Take back every role this bot can assign. The staff role stays."""
    if not str(discord_id).isdigit():
        return
    staff_role = str(ADMIN_ROLE_ID or "")
    for role in await off(load_roles):
        discord_role = str(role.get("discord_role_id") or "")
        if not discord_role.isdigit() or discord_role == staff_role:
            continue
        try:
            note = await set_discord_role(discord_id, discord_role, False)
            if note:
                print(f"role strip {discord_id}: {note}")
        except Exception as exc:
            print(f"role strip {discord_id}: {exc}")
    await off(clear_role_rows, discord_id)


def clear_role_rows(discord_id: str) -> None:
    client = supabase()
    if client is None:
        for row in MEM.data.setdefault("user_roles", []):
            if str(row.get("discord_id") or "") == discord_id:
                row["granted"] = False
        MEM.save()
        return
    try:
        client.table("user_roles").update({"granted": False}).eq("discord_id", discord_id).execute()
    except Exception as exc:
        print(f"role strip rows {discord_id}: {exc}")


async def release_shared_wallets(evm: str, sol: str, keeper: str) -> str:
    holders = await off(wallet_holders, evm, sol, keeper)
    if not holders:
        return ""
    for row in holders:
        discord_id = str(row.get("discord_id") or "")
        await strip_catalog_roles(discord_id)
        await off(clear_shared_wallet, row, evm, sol)
    count = len(holders)
    if count == 1:
        return "This wallet is already registered to another Discord account. Roles were removed from that account."
    return f"This wallet is already registered to {count} other Discord accounts. Roles were removed from those accounts."


def _same_wallet(chain: str, a: str, b: str) -> bool:
    a, b = str(a or "").strip(), str(b or "").strip()
    if not a or not b:
        return False
    return a.lower() == b.lower() if chain == "evm" else a == b


async def settle_wallets(discord_id: str, body: dict[str, Any], evm: str, sol: str, existing: dict[str, Any]) -> tuple[dict[str, Any], str, str]:
    """Decide which submitted wallets are proved, and free them from other accounts.

    Returns (columns to save, warning, error). A wallet that was not signed for is
    saved, but only a signed wallet can take an address from another account.
    """
    now = time.time()
    stamp = datetime.now(timezone.utc).isoformat()
    patch: dict[str, Any] = {}
    proved = {"evm": "", "solana": ""}
    for chain, address, column in (("evm", evm, "wallet_evm"), ("solana", sol, "wallet_sol")):
        if not address:
            patch[f"{column}_proved_at"] = None
            continue
        kept = existing.get(f"{column}_proved_at") if _same_wallet(chain, address, existing.get(column)) else None
        proof = body.get("proof_evm" if chain == "evm" else "proof_sol")
        if proof is not None:
            problem = wallet_proof.check(chain, address, discord_id, proof, SITE_URL, now)
            if problem:
                return {}, "", problem
            kept = stamp
        patch[f"{column}_proved_at"] = kept
        if kept:
            proved[chain] = address
    # Addresses that are not proved must not already belong to someone else.
    for chain, address in (("evm", evm), ("solana", sol)):
        if address and not proved[chain] and await off(wallet_holders, address if chain == "evm" else "", address if chain == "solana" else "", discord_id):
            return {}, "", "This wallet is saved on another Discord account. Connect it and sign the message to move it here."
    warning = await release_shared_wallets(proved["evm"], proved["solana"], discord_id) if (proved["evm"] or proved["solana"]) else ""
    if not _proof_columns_ready:
        patch = {}
    return patch, warning, ""


# Every member who finishes setup (ran /verify, saved a wallet, picked a country) gets this once, so
# everyone has points to play with. Paid as a grant (kind "admin"), so it is not counted on the weekly
# points board. A paused account (for example a duplicate account caught by the IP rule) is skipped;
# finishing setup again after the pause is lifted pays it then. Role points are separate.
WELCOME_POINTS = 100
WELCOME_REASON = "Welcome bonus"
_welcome_locks: dict[str, asyncio.Lock] = {}


def grant_welcome(discord_id: str) -> int:
    """Pay the welcome bonus if this member has never had it and is not paused. Returns what was paid."""
    if already_paid(discord_id, WELCOME_REASON):
        return 0
    if stamp_of(profile_row(discord_id).get("banned_until")) > time.time():
        return 0
    award(discord_id, WELCOME_POINTS, WELCOME_REASON, "admin")
    return WELCOME_POINTS


async def welcome_after_join(discord_id: str) -> int:
    lock = _welcome_locks.setdefault(discord_id, asyncio.Lock())
    async with lock:
        try:
            return await off(grant_welcome, discord_id)
        except Exception as exc:
            print(f"welcome bonus {discord_id}: {exc}")
            return 0


@one_per_member("wallets")
async def http_join(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"error": "bad request"}, status=400)
    discord_id = str(body.get("discord_id") or "")
    stamp = str(body.get("t") or "")
    digest = str(body.get("s") or "")
    if not await off(signature_ok, discord_id, stamp, digest):
        return web.json_response({"error": "bad signature"}, status=401)
    # The display name is never taken from the browser (it is not signed); the bot saves it from Discord at /verify.
    evm = str(body.get("wallet_evm") or "").strip()
    sol = str(body.get("wallet_sol") or "").strip()
    country = str(body.get("country") or "").strip()[:8]
    evm_ok = valid_evm(evm)
    sol_ok = valid_sol(sol)
    existing = await off(profile_row, discord_id)
    if not evm_ok:
        kept = str(existing.get("wallet_evm") or "").strip()
        evm = kept if valid_evm(kept) else ""
        evm_ok = bool(evm)
    if not sol_ok:
        kept = str(existing.get("wallet_sol") or "").strip()
        sol = kept if valid_sol(kept) else ""
        sol_ok = bool(sol)
    if not evm_ok and not sol_ok:
        return web.json_response({"error": "bad wallet"}, status=400)
    if not country:
        return web.json_response({"error": "bad country"}, status=400)
    proofs, warning, problem = await settle_wallets(discord_id, body, evm if evm_ok else "", sol if sol_ok else "", existing)
    if problem:
        return web.json_response({"error": problem}, status=400)
    staff = await member_is_staff(discord_id)
    if staff:
        await release_automatic_pause(discord_id)
    row = {"discord_id": discord_id, "wallet": evm or sol, "wallet_evm": evm, "wallet_sol": sol, "country": country, **proofs}
    await off(save_join, discord_id, row, staff)
    welcome = await welcome_after_join(discord_id)
    return web.json_response({"ok": True, "is_admin": staff, "warning": warning, "welcome": welcome})


def save_join(discord_id: str, row: dict[str, Any], staff: bool) -> None:
    client = supabase()
    if client is None:
        saved = MEM.profile(discord_id)
        saved.update(row)
        MEM.save()
        return
    client.table("profiles").upsert(row, on_conflict="discord_id").execute()
    client.table("profiles").update({"is_admin": staff}).eq("discord_id", discord_id).execute()


EVENT_URL = re.compile(r"discord(?:app)?\.com/events/(\d{15,22})/(\d{15,22})", re.I)


async def discord_payload(path: str) -> tuple[int, Any]:
    if not TOKEN:
        return 500, None
    async with aiohttp.ClientSession() as session:
        async with session.get(
            f"https://discord.com/api/v10{path}",
            headers={"Authorization": f"Bot {TOKEN}"},
            timeout=aiohttp.ClientTimeout(total=15),
        ) as res:
            try:
                body = await res.json(content_type=None)
            except Exception:
                body = None
            return res.status, body


async def discord_json(path: str) -> tuple[int, dict[str, Any]]:
    status, body = await discord_payload(path)
    return status, body if isinstance(body, dict) else {}


def stage_task(event_id: str) -> dict[str, Any] | None:
    client = supabase()
    if client is None:
        return next((row for row in MEM.data.get("stage_tasks", []) if row.get("discord_event_id") == event_id), None)
    rows = client.table("stage_events").select("id,name,points,active,guild_id,discord_event_id").eq("discord_event_id", event_id).limit(1).execute().data or []
    return rows[0] if rows else None


def save_stage_task(row: dict[str, Any]) -> None:
    client = supabase()
    if client is None:
        tasks = [item for item in MEM.data.get("stage_tasks", []) if item.get("discord_event_id") != row["discord_event_id"]]
        tasks.append({**row, "id": row["discord_event_id"]})
        MEM.data["stage_tasks"] = tasks
        MEM.save()
        return
    found = client.table("stage_events").select("id").eq("discord_event_id", row["discord_event_id"]).limit(1).execute().data or []
    if found:
        client.table("stage_events").update(row).eq("id", found[0]["id"]).execute()
    else:
        client.table("stage_events").insert(row).execute()


async def http_stage_open(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    match = EVENT_URL.search(str(body.get("url") or ""))
    if not match:
        return web.json_response({"ok": False, "error": "That is not a Discord event link."}, status=400)
    guild_id, event_id = match.group(1), match.group(2)
    if GUILD_ID and guild_id != GUILD_ID:
        return web.json_response({"ok": False, "error": "That event is not in the Rarible server."}, status=400)
    try:
        points = int(body.get("points") or 0)
    except (TypeError, ValueError):
        points = 0
    if points < 1 or points > 1000:
        return web.json_response({"ok": False, "error": "Points must be from 1 to 1000."}, status=400)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can publish a stage."}, status=403)
    status, event = await discord_json(f"/guilds/{guild_id}/scheduled-events/{event_id}")
    if status != 200:
        return web.json_response({"ok": False, "error": "Discord could not find that event. The bot has to be in the server."}, status=400)
    name = " ".join(str(body.get("name") or event.get("name") or "Stage").split())[:80] or "Stage"
    try:
        await off(
            save_stage_task,
            {
                "name": name,
                "points": points,
                "active": body.get("active") is not False,
                "event_url": str(body.get("url") or "").strip()[:300],
                "guild_id": guild_id,
                "discord_event_id": event_id,
            }
        )
    except Exception:
        return web.json_response({"ok": False, "error": "Could not save the event. Run the new stage columns in Supabase."}, status=500)
    return web.json_response({"ok": True, "name": name})


@one_per_member("stage")
async def http_stage_claim(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    event_id = str(body.get("event_id") or "")
    task = await off(stage_task, event_id) if event_id.isdigit() else None
    if not task or not task.get("active"):
        return web.json_response({"ok": False, "error": "That stage is not open."}, status=404)
    guild_id = str(task.get("guild_id") or "")
    status, event = await discord_json(f"/guilds/{guild_id}/scheduled-events/{event_id}")
    if status != 200:
        return web.json_response({"ok": False, "error": "Discord could not see that event."}, status=400)
    if event.get("status") != 2:
        return web.json_response({"ok": False, "error": "That event is not live. Claim while you are in the stage."}, status=400)
    channel_id = str(event.get("channel_id") or "")
    if not channel_id:
        return web.json_response({"ok": False, "error": "This event has no stage channel."}, status=400)
    status, voice = await discord_json(f"/guilds/{guild_id}/voice-states/{discord_id}")
    if status == 404 or str(voice.get("channel_id") or "") != channel_id:
        return web.json_response({"ok": False, "error": "Join the live stage, then claim."}, status=400)
    # The display name is never taken from the browser (it is not signed); the bot saves it from Discord at /verify.
    problem = await off(pay_stage_claim, discord_id, task)
    if problem:
        return web.json_response({"ok": False, "error": problem}, status=400)
    return web.json_response({"ok": True, "points": int(task["points"])})


def pay_stage_claim(discord_id: str, task: dict[str, Any]) -> str:
    """Pay one stage attendance. Returns an error, or "" once paid."""
    client = supabase()
    if client is None:
        seen = MEM.data.setdefault("stage_attendance", [])
        if any(row.get("event_id") == task["id"] and row.get("discord_id") == discord_id for row in seen):
            return "Already claimed."
        MEM.profile(discord_id)
        try:
            award(discord_id, int(task["points"]), f"Stage · {task['name']}", "earn")
        except Exception:
            return "Could not add the points."
        seen.append({"event_id": task["id"], "discord_id": discord_id})
        MEM.save()
        return ""
    client.table("profiles").upsert({"discord_id": discord_id}, on_conflict="discord_id").execute()
    # Claim the seat first. The primary key lets only one request through,
    # so two claims sent at the same moment cannot both be paid.
    try:
        client.table("stage_attendance").insert({"event_id": task["id"], "discord_id": discord_id, "awarded": True}).execute()
    except Exception:
        return "Already claimed."
    try:
        award(discord_id, int(task["points"]), f"Stage · {task['name']}", "earn")
    except Exception:
        try:
            client.table("stage_attendance").delete().eq("event_id", task["id"]).eq("discord_id", discord_id).execute()
        except Exception as exc:
            print(f"stage claim undo: {exc}")
        return "Could not add the points."
    return ""


def role_rule(value: Any) -> dict[str, Any]:
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except json.JSONDecodeError:
            return {"type": "manual"}
    return value if isinstance(value, dict) else {"type": "manual"}


def public_role(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row.get("id"),
        "group": row.get("role_group"),
        "name": row.get("name"),
        "blurb": row.get("blurb") or "",
        "badge": bool(row.get("badge")),
        "discordRoleId": row.get("discord_role_id") or "",
        "rule": role_rule(row.get("rule")),
    }


def role_has_administrator(value: Any) -> bool:
    try:
        return bool(int(str(value)) & 8)
    except (TypeError, ValueError):
        return False


def account_is_staff(discord_id: str, owner_id: str, member_roles: set[str], admin_roles: set[str], username: str) -> bool:
    """Staff is the configured role, the server owner, a Discord administrator, or the official @rarible account."""
    if not str(discord_id).isdigit():
        return False
    if ADMIN_ROLE_ID and ADMIN_ROLE_ID in member_roles:
        return True
    if owner_id and str(discord_id) == str(owner_id):
        return True
    if member_roles & admin_roles:
        return True
    return staff_by_identity(discord_id, username)


_guild_marks: tuple[float, str, set[str]] | None = None


async def guild_staff_marks() -> tuple[str, set[str]]:
    global _guild_marks
    now = time.time()
    if _guild_marks and now - _guild_marks[0] < 600:
        return _guild_marks[1], set(_guild_marks[2])
    owner = ""
    admins: set[str] = set()
    if GUILD_ID and TOKEN:
        status, guild = await discord_json(f"/guilds/{GUILD_ID}")
        if status == 200:
            owner = str(guild.get("owner_id") or "")
        status, payload = await discord_payload(f"/guilds/{GUILD_ID}/roles")
        if status == 200 and isinstance(payload, list):
            for role in payload:
                if isinstance(role, dict) and role_has_administrator(role.get("permissions")):
                    role_id = str(role.get("id") or "")
                    if role_id:
                        admins.add(role_id)
    _guild_marks = (now, owner, admins)
    return owner, set(admins)


async def discord_username(discord_id: str) -> str:
    if not TOKEN or not str(discord_id).isdigit():
        return ""
    status, user = await discord_json(f"/users/{discord_id}")
    if status != 200:
        return ""
    return str(user.get("username") or "")


async def member_is_staff(discord_id: str) -> bool:
    if not str(discord_id).isdigit():
        return False
    now = time.time()
    hit = _staff_cache.get(discord_id)
    if hit and now - hit[0] < (600 if hit[1] else 45):
        return hit[1]
    member_roles: set[str] = set()
    if GUILD_ID and TOKEN:
        status, member = await discord_json(f"/guilds/{GUILD_ID}/members/{discord_id}")
        if status == 200 and isinstance(member.get("roles"), list):
            member_roles = {str(role) for role in member["roles"]}
        if ADMIN_ROLE_ID and ADMIN_ROLE_ID in member_roles:
            _staff_cache[discord_id] = (now, True)
            _ip_allow.add(discord_id)
            return True
    owner_id, admin_roles = await guild_staff_marks() if GUILD_ID and TOKEN else ("", set())
    username = await discord_username(discord_id)
    staff = account_is_staff(discord_id, owner_id, member_roles, admin_roles, username)
    _staff_cache[discord_id] = (now, staff)
    if staff:
        _ip_allow.add(discord_id)
    return staff



GAME_ROLE_IDS = {'klondike','freecell','tripeaks','snakes','bust-a-bot','orbit','slots','roulette','r-stack','r-ari','rariman','r-pool','r-snooker','solvable'}
GAME_ROLE_REASONS = {'klondike':'Klondike','freecell':'FreeCell','tripeaks':'TriPeaks','snakes':'R-Snakes','bust-a-bot':'Bust','orbit':'Orbit','slots':'Slots','roulette':'Roulette','r-stack':'R-Stack','r-ari':'R-Ari','rariman':'Rariman','r-pool':'R-Pool','r-snooker':'R-Snooker','solvable':'Solvable'}

def game_play_count(discord_id: str, game_id: str) -> int:
    db = supabase()
    needle = GAME_ROLE_REASONS.get(game_id)
    if not needle: return 0
    kind = 'spend' if game_id in {'slots','roulette'} else 'earn'
    if kind == 'spend':
        # every spin costs real points, so each one is a play
        if db is None:
            return sum(1 for r in MEM.data.get('ledger',[]) if str(r.get('discord_id'))==discord_id and r.get('kind')==kind and needle.lower() in str(r.get('reason','')).lower())
        response = db.table('point_ledger').select('id',count='exact').eq('discord_id',discord_id).eq('kind',kind).ilike('reason','%'+needle+'%').limit(1).execute()
        return int(response.count or 0)
    # A free claim could be split into hundreds of 1-point claims, so earnings count as plays by
    # time: at most one play per two minutes of claims.
    if db is None:
        stamps = [r.get('created_at') or r.get('at') or 0 for r in MEM.data.get('ledger',[]) if str(r.get('discord_id'))==discord_id and r.get('kind')==kind and needle.lower() in str(r.get('reason','')).lower()]
    else:
        rows = db.table('point_ledger').select('created_at').eq('discord_id',discord_id).eq('kind',kind).ilike('reason','%'+needle+'%').order('created_at',desc=True).limit(2000).execute().data or []
        stamps = [row.get('created_at') for row in rows]
    return play_slots(stamps)


def play_slots(stamps: list[Any], width: float = 120.0) -> int:
    """How many separate two-minute stretches the claims fall in."""
    seconds = sorted(stamp_of(stamp) for stamp in stamps if stamp)
    count, last = 0, None
    for at in seconds:
        if last is None or at - last >= width:
            count += 1
            last = at
    return count

async def grant_game_roles(discord_id: str, game_id: str, plays: int) -> list[str]:
    notices = []
    db = supabase()
    for role in await off(load_roles):
        rule = role_rule(role.get('rule'))
        if rule.get('type') != 'game_played' or rule.get('game') != game_id or plays < int(rule.get('min') or 1): continue
        role_id = str(role.get('discord_role_id') or '')
        if not role_id.isdigit():
            notices.append(str(role.get('name') or 'Game')+' role earned; staff must link its Discord role ID in Admin → Roles.')
            continue
        note = await set_discord_role(discord_id,role_id,True)
        if note:
            notices.append('Role grant pending: '+note)
        else:
            if db is not None: await off(lambda: db.table('user_roles').upsert({'discord_id':discord_id,'role_id':str(role['id']),'granted':True},on_conflict='discord_id,role_id').execute())
            notices.append(str(role.get('name') or 'Game role')+' role unlocked.')
    return notices

async def check_recorded_game_roles(discord_id: str, game_id: str) -> None:
    # A failed Discord request must not roll back an already completed game.
    try:
        if any(role_rule(r.get('rule')).get('type') == 'game_played' and role_rule(r.get('rule')).get('game') == game_id for r in await off(load_roles)):
            await grant_game_roles(discord_id, game_id, await off(game_play_count, discord_id, game_id))
    except Exception as exc:
        print(f"Game role check pending for {game_id}: {type(exc).__name__}")


def load_roles() -> list[dict[str, Any]]:
    client = supabase()
    if client is None:
        return MEM.data.get("role_defs") or []
    return client.table("roles").select("id,role_group,name,blurb,badge,discord_role_id,rule").execute().data or []


def valid_collection(chain: str, collection: str) -> bool:
    if chain == "solana":
        return bool(re.fullmatch(r"[1-9A-HJ-NP-Za-km-z]{32,44}", collection))
    return bool(re.fullmatch(r"0x[a-fA-F0-9]{40}", collection))


def clean_role(body: dict[str, Any]) -> dict[str, Any] | None:
    role = body.get("role") if isinstance(body.get("role"), dict) else None
    if role is None:
        return None
    group = str(role.get("group") or "")
    if group not in {"gacha", "trader", "partner", "verified", "gaming"}:
        return None
    name = " ".join(str(role.get("name") or "").split())[:80]
    role_id = str(role.get("id") or "").strip()[:64]
    if not name or not role_id or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", role_id):
        return None
    rule = role_rule(role.get("rule"))
    kind = str(rule.get("type") or "manual")
    if kind == "nft":
        chain = str(rule.get("chain") or "")
        collection = str(rule.get("collection") or "").strip()
        if chain not in RPCS and chain != "solana":
            return None
        if not valid_collection(chain, collection):
            return None
        rule = {"type": "nft", "chain": chain, "collection": collection, "min": clamp_int(rule.get("min"), 1, 10000, 1), "points": clamp_int(rule.get("points"), 0, 10000, 0)}
    elif kind == "gacha":
        rule = {
            "type": "gacha",
            "min": clamp_int(rule.get("min"), 1, 10000, 1),
            "points": clamp_int(rule.get("points"), 0, 10000, 0),
            "days": clamp_int(rule.get("days"), 0, 365, 0),
        }
    elif kind == "game_played":
        game_id = str(rule.get("game") or "")
        if game_id not in GAME_ROLE_IDS: return None
        rule = {"type": "game_played", "game": game_id, "min": clamp_int(rule.get("min"), 1, 10000, 1)}
    elif kind == "og_verified":
        rule = {"type": "og_verified", "points": clamp_int(rule.get("points"), 0, 10000, 0)}
    elif kind == "min_points":
        rule = {"type": "min_points", "min": clamp_int(rule.get("min"), 1, 1000000, 1)}
    elif kind == "allowlist":
        addresses = rule.get("addresses") if isinstance(rule.get("addresses"), list) else []
        rule = {"type": "allowlist", "addresses": [str(item).strip() for item in addresses if str(item).strip()][:200]}
    else:
        rule = {"type": "manual"}
    discord_role = str(role.get("discordRoleId") or "").strip()
    if discord_role and not discord_role.isdigit():
        return None
    return {
        "id": role_id,
        "role_group": group,
        "name": name,
        "blurb": " ".join(str(role.get("blurb") or "").split())[:240],
        "badge": bool(role.get("badge")),
        "discord_role_id": discord_role,
        "rule": rule,
    }


def clamp_int(value: Any, low: int, high: int, default: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    return max(low, min(high, number))


async def http_roles_list(_: web.Request) -> web.Response:
    roles = await shared_read("roles", 10, lambda: [public_role(row) for row in load_roles()])
    return web.json_response({"roles": roles})


def access_rows(discord_id: str, staff: bool) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """The member's profile and latest ledger lines. The name is saved by the bot at /verify;
    the browser's copy is not signed."""
    client = supabase()
    if client is None:
        row = MEM.profile(discord_id, "collector")
        row["is_admin"] = staff
        return row, []
    client.table("profiles").upsert({"discord_id": discord_id, "is_admin": staff}, on_conflict="discord_id").execute()
    found = client.table("profiles").select("username,avatar_url,wallet_evm,wallet_sol,country,points,weekly_points,banned_until").eq("discord_id", discord_id).limit(1).execute()
    led = client.table("point_ledger").select("id,delta,reason,created_at").eq("discord_id", discord_id).order("created_at", desc=True).limit(12).execute()
    return (found.data or [{}])[0], led.data or []


async def http_access(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    staff = await member_is_staff(discord_id)
    if staff:
        await release_automatic_pause(discord_id)
    row, ledger = await off(access_rows, discord_id, staff)
    evm = str(row.get("wallet_evm") or "")
    sol = str(row.get("wallet_sol") or "")
    country = str(row.get("country") or "")
    picture = str(row.get("avatar_url") or "")
    history = []
    for item in ledger:
        stamp = str(item.get("created_at") or "")
        history.append(
            {
                "id": str(item.get("id") or ""),
                "delta": int(item.get("delta") or 0),
                "reason": str(item.get("reason") or ""),
                "at": stamp,
            }
        )
    grants = await held_site_roles(discord_id)
    paused = stamp_of(row.get("banned_until"))
    return web.json_response(
        {
            "ok": True,
            "is_admin": staff,
            "username": str(row.get("username") or ""),
            "avatar_url": picture if picture.startswith("https://") else "",
            "wallet_evm": evm,
            "wallet_sol": sol,
            "country": country,
            "points": int(row.get("points") or 0),
            "weekly_points": int(row.get("weekly_points") or 0),
            "onboarded": bool((valid_evm(evm) or valid_sol(sol)) and country),
            "ledger": history,
            "grants": grants,
            "banned_until": int(paused * 1000) if paused > time.time() else 0,
        }
    )


async def http_roles_save(request: web.Request) -> web.Response:
    _shared_reads.pop("roles", None)
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can save roles."}, status=403)
    row = clean_role(body)
    if row is None:
        return web.json_response({"ok": False, "error": "Check the chain, the collection address, and the amounts."}, status=400)
    await off(save_role, row)
    return web.json_response({"ok": True})


def save_role(row: dict[str, Any]) -> None:
    client = supabase()
    if client is None:
        defs = [item for item in MEM.data.get("role_defs", []) if item.get("id") != row["id"]]
        defs.append(row)
        MEM.data["role_defs"] = defs
        MEM.save()
        return
    client.table("roles").upsert(row, on_conflict="id").execute()


async def http_roles_delete(request: web.Request) -> web.Response:
    _shared_reads.pop("roles", None)
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can remove roles."}, status=403)
    await off(delete_role, str(body.get("role_id") or ""))
    return web.json_response({"ok": True})


def delete_role(role_id: str) -> None:
    client = supabase()
    if client is None:
        MEM.data["role_defs"] = [item for item in MEM.data.get("role_defs", []) if item.get("id") != role_id]
        MEM.save()
        return
    client.table("roles").delete().eq("id", role_id).execute()


def as_int(value: Any) -> int:
    try:
        return int(float(value or 0))
    except (TypeError, ValueError):
        return 0


def week_key(moment: datetime | None = None) -> str:
    """ISO week in UTC. Same result as the website weekKey()."""
    now = moment or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    else:
        now = now.astimezone(timezone.utc)
    date = datetime(now.year, now.month, now.day, tzinfo=timezone.utc)
    thursday = date + timedelta(days=4 - date.isoweekday())
    year_start = datetime(thursday.year, 1, 1, tzinfo=timezone.utc)
    week = ((thursday - year_start).days + 1 + 6) // 7
    return f"{thursday.year}-W{week:02d}"


def week_start(key: str) -> datetime:
    """Monday 00:00 UTC of an ISO week key such as 2026-W45."""
    year = int(key[:4])
    week = int(key.split("W", 1)[1])
    return datetime.fromisocalendar(year, week, 1).replace(tzinfo=timezone.utc)


def past_week_keys(now: datetime | None = None, count: int = 25) -> list[str]:
    """Finished weeks only, newest first. The open week is left off."""
    start = week_start(week_key(now))
    return [week_key(start - timedelta(weeks=i)) for i in range(1, count + 1)]


# From this week on, casino games count as net winnings on the weekly board (wins + stakes back - bets,
# only when above zero), the same as the daily limit. Finished weeks before it keep the old count.
CASINO_NET_FROM_WEEK = "2026-W50"


def weekly_part(row: dict[str, Any], key: str) -> tuple[str, int] | None:
    """Which part of the weekly score a ledger row feeds: ("earn", n), ("casino", n) or None."""
    kind = str(row.get("kind") or "")
    delta = as_int(row.get("delta"))
    if key >= CASINO_NET_FROM_WEEK and str(row.get("reason") or "") in CASINO_REASONS:
        return ("casino", delta) if kind in ("earn", "spend", "refund") and delta else None
    if kind == "earn" and delta > 0:
        return ("earn", delta)
    return None


def winners_from_rows(rows: list[dict[str, Any]], now: datetime | None = None, count: int = 25) -> list[dict[str, Any]]:
    """One winner per finished week, counted the same way as weekly_points. A tie goes to whoever got there first."""
    moment = now or datetime.now(timezone.utc)
    keys = past_week_keys(moment, count)
    allowed = set(keys)
    events: list[tuple[float, str, str, int, str]] = []
    for row in rows:
        at = stamp_of(row.get("created_at") or row.get("at"))
        if at <= 0:
            continue
        key = week_key(datetime.fromtimestamp(at, timezone.utc))
        if key not in allowed:
            continue
        discord_id = str(row.get("discord_id") or "")
        if not discord_id:
            continue
        part = weekly_part(row, key)
        if part is None:
            continue
        events.append((at, discord_id, part[0], part[1], key))
    events.sort()
    earned: dict[str, dict[str, int]] = {key: {} for key in keys}
    casino: dict[str, dict[str, int]] = {key: {} for key in keys}
    score_log: list[tuple[float, str, str, int]] = []
    for at, discord_id, part, delta, key in events:
        bucket = earned[key] if part == "earn" else casino[key]
        bucket[discord_id] = bucket.get(discord_id, 0) + delta
        score = earned[key].get(discord_id, 0) + max(0, casino[key].get(discord_id, 0))
        score_log.append((at, discord_id, key, score))
    totals: dict[str, dict[str, int]] = {key: {} for key in keys}
    for key in keys:
        for discord_id in set(earned[key]) | set(casino[key]):
            score = earned[key].get(discord_id, 0) + max(0, casino[key].get(discord_id, 0))
            if score > 0:
                totals[key][discord_id] = score
    best = {key: max(scores.values()) if scores else 0 for key, scores in totals.items()}
    reached: dict[str, dict[str, float]] = {key: {} for key in keys}
    for at, discord_id, key, score in score_log:
        if best[key] and score >= best[key] and discord_id not in reached[key]:
            reached[key][discord_id] = at
    out: list[dict[str, Any]] = []
    for key in keys:
        start = week_start(key)
        end = start + timedelta(days=6)
        scores = totals[key]
        row: dict[str, Any] = {
            "week": key,
            "start": start.strftime("%-d %b"),
            "end": end.strftime("%-d %b %Y"),
            "discord_id": "",
            "username": "",
            "points": 0,
            "tied": 0,
        }
        if not scores:
            out.append(row)
            continue
        top = best[key]
        tied = [discord_id for discord_id, points in scores.items() if points == top]
        tied.sort(key=lambda discord_id: (reached[key].get(discord_id, 0), discord_id))
        row["discord_id"] = tied[0]
        row["points"] = top
        row["tied"] = len(tied) - 1
        out.append(row)
    return out


def _weekly_ledger_filter() -> str:
    """Earns, plus casino bets, wins and stakes back from the week casino nets started."""
    names = ",".join('"' + name + '"' for name in sorted(CASINO_REASONS))
    since = week_start(CASINO_NET_FROM_WEEK).date().isoformat()
    return f"kind.eq.earn,and(reason.in.({names}),created_at.gte.{since})"


def ledger_earns_since(since_iso: str) -> list[dict[str, Any]]:
    client_db = supabase()
    if client_db is None:
        since = stamp_of(since_iso)
        return [row for row in MEM.data.get("ledger", []) if stamp_of(row.get("at")) >= since]
    out: list[dict[str, Any]] = []
    start = 0
    while start < 80_000:
        try:
            batch = (
                client_db.table("point_ledger")
                .select("discord_id,delta,kind,reason,created_at")
                .or_(_weekly_ledger_filter())
                .gte("created_at", since_iso)
                .order("created_at")
                .range(start, start + 999)
                .execute()
                .data
                or []
            )
        except Exception as exc:
            print(f"week winners: {exc}")
            return out
        out.extend(batch)
        if len(batch) < 1000:
            return out
        start += 1000
    print("week winners: stopped after 80000 ledger rows")
    return out


def attach_winner_names(rows: list[dict[str, Any]]) -> None:
    ids = [str(row.get("discord_id") or "") for row in rows if row.get("discord_id")]
    if not ids:
        return
    names: dict[str, str] = {}
    client_db = supabase()
    if client_db is None:
        for discord_id in ids:
            profile = MEM.data["profiles"].get(discord_id) or {}
            names[discord_id] = str(profile.get("username") or "")
    else:
        try:
            found = client_db.table("profiles").select("discord_id,username").in_("discord_id", ids).execute()
            for profile in found.data or []:
                names[str(profile.get("discord_id") or "")] = str(profile.get("username") or "")
        except Exception as exc:
            print(f"week winner names: {exc}")
    for row in rows:
        discord_id = str(row.get("discord_id") or "")
        if not discord_id:
            continue
        row["username"] = names.get(discord_id, "").strip() or "collector"


def save_week_winners(rows: list[dict[str, Any]]) -> None:
    """Keep a copy of each finished week so the archive survives a later ledger trim."""
    packed = [
        {
            "week": row["week"],
            "discord_id": row["discord_id"],
            "username": row["username"],
            "points": row["points"],
        }
        for row in rows
        if row.get("discord_id")
    ]
    client_db = supabase()
    if client_db is None:
        MEM.data["week_winners"] = packed
        MEM.save()
        return
    for row in packed:
        try:
            client_db.table("verify_nonces").upsert(
                {
                    "nonce": f"week-winner:{row['week']}",
                    "discord_id": json.dumps(
                        {"id": row["discord_id"], "name": row["username"], "points": row["points"]},
                        ensure_ascii=False,
                    ),
                    "expires_at": PAID_UNTIL,
                },
                on_conflict="nonce",
            ).execute()
        except Exception as exc:
            print(f"week winner save: {exc}")
            return


def weekly_winner_rows(count: int = 25) -> list[dict[str, Any]]:
    now = datetime.now(timezone.utc)
    keys = past_week_keys(now, count)
    ledger = ledger_earns_since(week_start(keys[-1]).isoformat())
    rows = winners_from_rows(ledger, now, count)
    attach_winner_names(rows)
    save_week_winners(rows)
    return rows


BOARD_WEEK_NONCE = "board-week"


def stored_board_week() -> str | None:
    client_db = supabase()
    if client_db is None:
        raw = str(MEM.data.get("board_week") or "")
        return raw if re.fullmatch(r"\d{4}-W\d{2}", raw) else None
    found = client_db.table("verify_nonces").select("discord_id").eq("nonce", BOARD_WEEK_NONCE).limit(1).execute()
    rows = found.data or []
    if not rows:
        return None
    raw = str(rows[0].get("discord_id") or "")
    return raw if re.fullmatch(r"\d{4}-W\d{2}", raw) else None


def save_board_week(key: str) -> None:
    client_db = supabase()
    if client_db is None:
        MEM.data["board_week"] = key
        MEM.save()
        return
    client_db.table("verify_nonces").upsert(
        {"nonce": BOARD_WEEK_NONCE, "discord_id": key, "expires_at": PAID_UNTIL},
        on_conflict="nonce",
    ).execute()


def zero_weekly_points() -> None:
    """Clears the weekly score only. The points balance stays."""
    client_db = supabase()
    if client_db is None:
        for row in MEM.data["profiles"].values():
            row["weekly_points"] = 0
            row["weekly_casino_net"] = 0
        MEM.save()
        return
    try:
        client_db.table("profiles").update({"weekly_points": 0, "weekly_casino_net": 0}).or_(
            "weekly_points.neq.0,weekly_casino_net.neq.0"
        ).execute()
    except Exception as exc:
        # weekly-casino-net.sql not run yet: clear the score the old way.
        print(f"weekly reset: {exc}")
        client_db.table("profiles").update({"weekly_points": 0}).neq("weekly_points", 0).execute()


def roll_weekly() -> dict[str, Any]:
    key = week_key()
    previous = stored_board_week()
    if previous == key:
        return {"ok": True, "reset": False, "week": key}
    zero_weekly_points()
    save_board_week(key)
    print(f"weekly board reset {previous or 'unset'} -> {key}")
    return {"ok": True, "reset": True, "week": key}


def board_rows() -> list[dict[str, Any]]:
    roll_weekly()
    client_db = supabase()
    if client_db is None:
        rows = list(MEM.data["profiles"].values())
    else:
        rows = (
            client_db.table("profiles")
            .select("discord_id,username,avatar_url,country,points,weekly_points,banned_until")
            .order("weekly_points", desc=True)
            .limit(200)
            .execute()
            .data
            or []
        )
    now = time.time()
    board = []
    for row in rows:
        discord_id = str(row.get("discord_id") or "")
        if not discord_id.isdigit() or stamp_of(row.get("banned_until")) > now:
            continue
        picture = str(row.get("avatar_url") or "")
        board.append(
            {
                "discord_id": discord_id,
                "username": str(row.get("username") or "").strip() or "collector",
                "avatar_url": picture if picture.startswith("https://") else "",
                "country": row.get("country"),
                "points": as_int(row.get("points")),
                "weekly_points": as_int(row.get("weekly_points")),
            }
        )
    board.sort(key=lambda item: (item["weekly_points"], item["points"]), reverse=True)
    return board


_shared_reads: dict[str, tuple[float, Any]] = {}
_shared_locks: dict[str, asyncio.Lock] = {}


async def shared_read(key: str, ttl: float, compute) -> Any:
    """Public lists everyone asks for: computed in a worker thread, so the database never blocks
    the bot (and its Discord connection), and reused by every caller for a few seconds."""
    hit = _shared_reads.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    lock = _shared_locks.setdefault(key, asyncio.Lock())
    async with lock:
        hit = _shared_reads.get(key)
        if hit and time.time() - hit[0] < ttl:
            return hit[1]
        value = await off(compute)
        _shared_reads[key] = (time.time(), value)
        return value


def without_wallets(raffles: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The raffle list everyone sees: entrants' wallet addresses stay with staff."""
    out = []
    for raffle in raffles:
        copy = dict(raffle)
        copy["entries"] = [{k: v for k, v in entry.items() if k not in {"wallet_evm", "wallet_sol"}} for entry in raffle.get("entries", [])]
        out.append(copy)
    return out


def fresh_raffles() -> list[dict[str, Any]]:
    _shared_reads.pop("raffles", None)
    return without_wallets(shared_raffles())


async def http_leaderboard(_: web.Request) -> web.Response:
    try:
        rows = await shared_read("board", 5, board_rows)
        return web.json_response({"ok": True, "rows": rows, "week": week_key()})
    except Exception as exc:
        print(f"board: {exc}")
        return web.json_response({"ok": False, "error": "The board could not be read.", "rows": []}, status=500)


async def http_leaderboard_roll(_: web.Request) -> web.Response:
    try:
        return web.json_response(await off(roll_weekly))
    except Exception as exc:
        print(f"weekly reset: {exc}")
        return web.json_response({"ok": False, "error": "The weekly board could not be reset."}, status=500)


async def http_avatar(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    picture = str(body.get("avatar_url") or "").strip()
    if picture and (not picture.startswith("https://") or len(picture) > 500):
        return web.json_response({"ok": False, "error": "Use an https image URL."}, status=400)
    await off(save_avatar, discord_id, picture)
    return web.json_response({"ok": True})


def save_avatar(discord_id: str, picture: str) -> None:
    client = supabase()
    if client is None:
        saved = MEM.profile(discord_id, "collector")
        saved["avatar_url"] = picture
        MEM.save()
        return
    client.table("profiles").update({"avatar_url": picture or None}).eq("discord_id", discord_id).execute()


async def erc721_balance(session: aiohttp.ClientSession, chain: str, contract: str, owner: str) -> int:
    data = "0x70a08231" + owner.lower().removeprefix("0x").rjust(64, "0")
    payload = {"jsonrpc": "2.0", "id": 1, "method": "eth_call", "params": [{"to": contract, "data": data}, "latest"]}
    last = "RPC failed"
    for url in RPCS.get(chain, []):
        try:
            async with session.post(url, json=payload, timeout=aiohttp.ClientTimeout(total=12)) as res:
                body = await res.json(content_type=None)
            if isinstance(body, dict) and isinstance(body.get("result"), str) and body["result"] not in {"0x", ""}:
                return int(body["result"], 16)
            if isinstance(body, dict) and body.get("error"):
                last = "That contract did not answer balanceOf."
                continue
        except Exception:
            last = "The chain RPC did not answer."
    raise RuntimeError(last)


async def solana_collection_count(session: aiohttp.ClientSession, collection: str, owner: str) -> int:
    total = 0
    continuation = None
    for _ in range(5):
        body: dict[str, Any] = {
            "size": 50,
            "filter": {"blockchains": ["SOLANA"], "collections": [f"SOLANA:{collection}"], "owners": [f"SOLANA:{owner}"]},
        }
        if continuation:
            body["continuation"] = continuation
        async with session.post(
            "https://api.rarible.org/v0.1/items/search",
            json=body,
            headers={"accept": "application/json", "content-type": "application/json", "X-API-KEY": RARIBLE_KEY},
            timeout=aiohttp.ClientTimeout(total=20),
        ) as res:
            payload = await res.json(content_type=None)
            if res.status == 429:
                raise RuntimeError("Rarible is rate limiting Solana checks.")
            if res.status != 200 or not isinstance(payload, dict):
                raise RuntimeError("Rarible could not read that Solana collection.")
        items = payload.get("items") if isinstance(payload.get("items"), list) else []
        total += len(items)
        continuation = payload.get("continuation")
        if not continuation or not items:
            break
    return total


async def gacha_pulls(session: aiohttp.ClientSession, wallet: str, need: int, days: int = 0) -> int:
    found = 0
    cursor = ""
    cutoff = time.time() - days * 86400 if days > 0 else 0
    for _ in range(20):
        if found >= need:
            break
        query = {"slug": "rare", "count": 100}
        if cursor:
            query["cursor"] = cursor
        async with session.get(f"{GACHA_PAGES}?{urlencode(query)}", timeout=aiohttp.ClientTimeout(total=20)) as res:
            if res.status != 200:
                break
            body = await res.json(content_type=None)
        rows = body.get("data") if isinstance(body, dict) and isinstance(body.get("data"), list) else []
        older = False
        for row in rows:
            if not isinstance(row, dict):
                continue
            if cutoff:
                at = _epoch(_text(row.get("created_at")))
                if at and at < cutoff:
                    older = True
                    break
            if _text(row.get("winner")) == wallet:
                found += 1
                if found >= need:
                    break
        if older or not isinstance(body, dict) or not body.get("hasMore"):
            break
        cursor = str(body.get("nextCursor") or "")
        if not cursor:
            break
    return found


async def og_rarible_verified(session: aiohttp.ClientSession, evm: str) -> tuple[bool, str]:
    url = f"https://og.rarible.com/marketplace/api/v4/users/{evm}"
    async with session.get(url, headers={"accept": "application/json", "user-agent": "RaribleDroid/1.0"}, timeout=aiohttp.ClientTimeout(total=15)) as res:
        if res.status != 200:
            raise RuntimeError("OG Rarible did not answer.")
        body = await res.json(content_type=None)
    if not isinstance(body, dict):
        raise RuntimeError("OG Rarible did not answer.")
    if body.get("blacklisted") is True:
        return False, "That OG Rarible profile is blacklisted."
    badges = {str(item).upper() for item in body.get("badges") or []} if isinstance(body.get("badges"), list) else set()
    name = str(body.get("username") or body.get("shortUrl") or "").strip()
    if "VERIFIED" in badges:
        who = f" ({name})" if name else ""
        return True, f"Yellow check on OG Rarible{who}."
    if not name:
        return False, "No OG Rarible profile on this EVM wallet."
    return False, f"{name} has no yellow check."


async def holding_count(chain: str, collection: str, evm: str, sol: str) -> int:
    async with aiohttp.ClientSession() as session:
        if chain == "solana":
            return await solana_collection_count(session, collection, sol)
        return await erc721_balance(session, chain, collection, evm)


def already_paid(discord_id: str, reason: str) -> bool:
    client = supabase()
    if client is None:
        return any(row.get("discord_id") == discord_id and row.get("reason") == reason for row in MEM.data["ledger"])
    rows = client.table("point_ledger").select("id").eq("discord_id", discord_id).eq("reason", reason).limit(1).execute().data or []
    return bool(rows)


def pay_role_once(discord_id: str, pay: int, reason: str) -> int:
    """Pay a role's points unless this member was paid for it before. Returns what was paid."""
    if already_paid(discord_id, reason):
        return 0
    award(discord_id, pay, reason, "earn")
    return pay


async def discord_member_role_ids(discord_id: str) -> set[str]:
    if not GUILD_ID or not TOKEN or not str(discord_id).isdigit():
        return set()
    async with aiohttp.ClientSession() as session:
        async with session.get(
            f"https://discord.com/api/v10/guilds/{GUILD_ID}/members/{discord_id}",
            headers={"Authorization": f"Bot {TOKEN}"},
            timeout=aiohttp.ClientTimeout(total=12),
        ) as res:
            if res.status != 200:
                return set()
            body = await res.json(content_type=None)
    roles = body.get("roles") if isinstance(body, dict) else None
    return {str(role) for role in roles} if isinstance(roles, list) else set()


def saved_role_grants(discord_id: str) -> tuple[set[str], list[dict[str, Any]]]:
    client = supabase()
    granted: set[str] = set()
    catalog: list[dict[str, Any]] = []
    if client is not None:
        try:
            rows = client.table("user_roles").select("role_id,granted").eq("discord_id", discord_id).execute().data or []
            granted.update(str(row.get("role_id")) for row in rows if row.get("granted") and row.get("role_id"))
            catalog = client.table("roles").select("id,discord_role_id").execute().data or []
        except Exception as exc:
            print(f"roles read: {exc}")
    return granted, catalog


def save_role_grants(discord_id: str, role_ids: list[str]) -> None:
    client = supabase()
    if client is None or not role_ids:
        return
    try:
        client.table("user_roles").upsert(
            [{"discord_id": discord_id, "role_id": role_id, "granted": True} for role_id in role_ids],
            on_conflict="discord_id,role_id",
        ).execute()
    except Exception as exc:
        print(f"roles sync: {exc}")


async def held_site_roles(discord_id: str) -> list[str]:
    granted, catalog = await off(saved_role_grants, discord_id)
    try:
        discord_roles = await discord_member_role_ids(discord_id)
    except Exception as exc:
        print(f"discord roles: {exc}")
        discord_roles = set()
    extra: list[str] = []
    for role in catalog:
        role_id = str(role.get("id") or "")
        discord_role = str(role.get("discord_role_id") or "")
        if role_id and discord_role and discord_role in discord_roles and role_id not in granted:
            granted.add(role_id)
            extra.append(role_id)
    if extra:
        await off(save_role_grants, discord_id, extra)
    return sorted(granted)


async def set_discord_role(discord_id: str, role_id: str, grant: bool, held: set[str] | None = None) -> str:
    if not GUILD_ID or not role_id.isdigit() or not TOKEN:
        return ""
    if held is not None and (role_id in held) == grant:
        return ""
    path = f"https://discord.com/api/v10/guilds/{GUILD_ID}/members/{discord_id}/roles/{role_id}"
    async with aiohttp.ClientSession() as session:
        method = session.put if grant else session.delete
        for attempt in range(4):
            async with method(path, headers={"Authorization": f"Bot {TOKEN}"}, timeout=aiohttp.ClientTimeout(total=15)) as res:
                if res.status in {200, 204}:
                    if held is not None:
                        if grant:
                            held.add(role_id)
                        else:
                            held.discard(role_id)
                    return ""
                detail = ""
                code = 0
                retry_after = 0.0
                try:
                    payload = await res.json(content_type=None)
                    if isinstance(payload, dict):
                        detail = str(payload.get("message") or "")
                        code = int(payload.get("code") or 0)
                        retry_after = float(payload.get("retry_after") or 0)
                except Exception:
                    detail = ""
                limited = res.status == 429 or "rate limited" in detail.lower()
                if limited and attempt < 3:
                    header_wait = res.headers.get("Retry-After") or res.headers.get("X-RateLimit-Reset-After") or ""
                    try:
                        retry_after = retry_after or float(header_wait)
                    except ValueError:
                        pass
                    wait = min(max(retry_after or 1, 0.25), 4)
                    print(f"discord role rate limit {role_id} wait={wait}")
                    await asyncio.sleep(wait)
                    continue
                print(f"discord role {role_id} for {discord_id} grant={grant} status={res.status} code={code} {detail}")
                if code == 50013 or "Missing Permissions" in detail:
                    return "Move this role under the Rarible Droid bot in Server Settings → Roles, then check again."
                if code == 10011 or "Unknown Role" in detail:
                    return "That role ID is not in this Discord server."
                if limited:
                    return "Discord is busy. Wait a few seconds and check roles again."
                return detail or "Discord did not change that role. The bot needs Manage Roles, and its role must sit above this one."
    return "Discord did not change that role."


def assigned_message(role_ids: list[str], blocked: list[str] | None = None) -> str:
    ids = [role_id for role_id in role_ids if role_id.isdigit()]
    parts: list[str] = []
    if ids:
        parts.append("Roles added:\n" + "\n".join(f"<@&{role_id}>" for role_id in ids))
    else:
        parts.append("No roles were added.")
    if blocked:
        parts.append("Not added in Discord:\n" + "\n".join(blocked))
    return "\n\n".join(parts)


async def edit_verify_reply(discord_id: str, role_ids: list[str], blocked: list[str] | None = None) -> str:
    saved = VERIFY_REPLIES.get(discord_id)
    if not saved:
        return "Run /verify again, then check roles. I can only update that message."
    if time.time() - float(saved.get("at") or 0) > 14 * 60:
        return "That /verify message is older than 15 minutes. Run /verify again, then check roles."
    app_id = str(saved.get("app_id") or "")
    token = str(saved.get("token") or "")
    if not app_id.isdigit() or not token:
        return "Run /verify again, then check roles."
    ids = [role_id for role_id in role_ids if role_id.isdigit()]
    payload = {
        "content": assigned_message(ids, blocked),
        "embeds": [],
        "allowed_mentions": {"parse": [], "roles": ids},
    }
    url = f"https://discord.com/api/v10/webhooks/{app_id}/{quote(token, safe='')}/messages/@original"
    try:
        async with aiohttp.ClientSession() as session:
            async with session.patch(url, json=payload, timeout=aiohttp.ClientTimeout(total=15)) as res:
                if res.status in {200, 204}:
                    return ""
    except aiohttp.ClientError:
        return "I could not update the /verify message. Run /verify again, then check roles."
    return "I could not update the /verify message. Run /verify again, then check roles."


@one_per_member("wallets")
async def http_roles_check(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    evm = str(body.get("wallet_evm") or "").strip()
    sol = str(body.get("wallet_sol") or "").strip()
    country = str(body.get("country") or "").strip()[:8]
    # The display name is never taken from the browser (it is not signed); the bot saves it from Discord at /verify.
    evm_ok = valid_evm(evm)
    sol_ok = valid_sol(sol)
    if not evm_ok and not sol_ok:
        return web.json_response({"ok": False, "error": "Save an EVM or a Solana wallet before roles can be checked."}, status=400)
    if not evm_ok:
        evm = ""
    if not sol_ok:
        sol = ""
    existing = await off(profile_row, discord_id)
    proofs, warning, problem = await settle_wallets(discord_id, body, evm, sol, existing)
    if problem:
        return web.json_response({"ok": False, "error": problem}, status=400)
    client = supabase()
    profile = {"discord_id": discord_id, "wallet": evm or sol, "wallet_evm": evm, "wallet_sol": sol, **proofs}
    # Holder roles only look at wallets this account proved it owns.
    role_evm = evm if proofs.get("wallet_evm_proved_at") else ""
    role_sol = sol if proofs.get("wallet_sol_proved_at") else ""
    unsigned = "Connect this wallet again and sign the message to prove it is yours."
    if country:
        profile["country"] = country

    def save_profile() -> int:
        if client is None:
            saved = MEM.profile(discord_id)
            saved.update(profile)
            return int(saved.get("points") or 0)
        client.table("profiles").upsert(profile, on_conflict="discord_id").execute()
        return int((profile_row(discord_id).get("points") or 0))

    points = await off(save_profile)
    staff = await member_is_staff(discord_id)
    if client is not None:
        await off(lambda: client.table("profiles").update({"is_admin": staff}).eq("discord_id", discord_id).execute())
    hits = []
    awarded = []
    added_names: list[str] = []
    added_roles: list[str] = []
    blocked_names: list[str] = []
    try:
        held_discord = await discord_member_role_ids(discord_id)
    except Exception as exc:
        print(f"discord roles: {exc}")
        held_discord = set()
    for role in await off(load_roles):
        rule = role_rule(role.get("rule"))
        kind = str(rule.get("type") or "manual")
        granted = False
        why = "Not matched."
        pay = 0
        try:
            if kind == "manual":
                continue
            if kind == "game_played":
                count = await off(game_play_count, discord_id, str(rule.get("game") or ""))
                need = int(rule.get("min") or 1)
                granted = count >= need
                why = f"{count} recorded plays; needs {need}."
            elif kind == "min_points":
                need = int(rule.get("min") or 0)
                granted = points >= need
                why = f"{points} points, needs {need}."
            elif kind == "allowlist":
                addresses = [str(item).strip().lower() for item in rule.get("addresses") or [] if str(item).strip()]
                owned = {item.lower() for item in (role_evm, role_sol) if item}
                granted = bool(owned & set(addresses))
                why = "Wallet is on the list." if granted else (unsigned if (evm or sol) and not owned else "Wallet is not on the list.")
            elif kind == "nft":
                chain = str(rule.get("chain") or "")
                if chain == "solana" and not role_sol:
                    why = unsigned if sol else "No Solana wallet on this account."
                elif chain != "solana" and not role_evm:
                    why = unsigned if evm else "No EVM wallet on this account."
                else:
                    count = await holding_count(chain, str(rule.get("collection")), role_evm, role_sol)
                    need = int(rule.get("min") or 1)
                    granted = count >= need
                    pay = int(rule.get("points") or 0)
                    why = f"Holds {count}. Needs {need}."
            elif kind == "gacha":
                need = int(rule.get("min") or 1)
                days = int(rule.get("days") or 0)
                if not role_sol:
                    why = unsigned if sol else "No Solana wallet on this account."
                else:
                    async with aiohttp.ClientSession() as session:
                        count = await gacha_pulls(session, role_sol, need, days)
                    granted = count >= need
                    pay = int(rule.get("points") or 0)
                    window = f" in the last {days} days" if days else ""
                    why = f"{count} rare pulls{window} on the Solana wallet. Needs {need}."
            elif kind == "og_verified":
                if not role_evm:
                    why = unsigned if evm else "No EVM wallet on this account."
                else:
                    async with aiohttp.ClientSession() as session:
                        granted, why = await og_rarible_verified(session, role_evm)
                    pay = int(rule.get("points") or 0)
        except Exception as exc:
            hits.append(
                {
                    "id": str(role.get("id")),
                    "name": role.get("name") or str(role.get("id")),
                    "granted": False,
                    "why": str(exc),
                    "points": 0,
                }
            )
            continue
        role_id = str(role.get("id"))
        reason = f"Role {role_id}"
        given = 0
        if granted and pay > 0:
            try:
                given = await off(pay_role_once, discord_id, pay, reason)
                if given:
                    awarded.append({"reason": str(role.get("name") or role_id), "points": pay})
            except Exception:
                why = f"{why} Points could not be added."
        if client is not None:
            await off(
                lambda: client.table("user_roles").upsert(
                    {"discord_id": discord_id, "role_id": role_id, "granted": granted},
                    on_conflict="discord_id,role_id",
                ).execute()
            )
        label = str(role.get("name") or role_id)
        discord_role = str(role.get("discord_role_id") or "")
        note = await set_discord_role(discord_id, discord_role, granted, held_discord)
        if granted:
            if not discord_role.isdigit():
                blocked_names.append(f"{label} (no Discord role is linked to this rule)")
            elif note:
                blocked_names.append(f"{label} ({note})")
                why = f"{why} {note}"
            else:
                added_names.append(label)
                added_roles.append(discord_role)
        hits.append({"id": role_id, "name": label, "granted": granted, "why": why, "points": given})
    notice = await edit_verify_reply(discord_id, added_roles, blocked_names)
    return web.json_response({"ok": True, "is_admin": staff, "hits": hits, "awarded": awarded, "added": added_names, "dm": notice, "warning": warning})


async def env_channel(name: str) -> discord.TextChannel | None:
    raw = clean_snowflake(os.environ.get(name, ""))
    if not raw.isdigit():
        return None
    found = client.get_channel(int(raw))
    if isinstance(found, discord.TextChannel):
        return found
    try:
        fetched = await client.fetch_channel(int(raw))
    except discord.HTTPException:
        return None
    return fetched if isinstance(fetched, discord.TextChannel) else None


async def http_raffle_open(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can open a raffle."}, status=403)
    title = " ".join(str(body.get("title") or "").split())[:80]
    detail = " ".join(str(body.get("detail") or "").split())[:400]
    image = str(body.get("image") or "").strip()
    link = str(body.get("link") or "").strip()
    try:
        ends = int(body.get("ends_at") or 0)
    except (TypeError, ValueError):
        ends = 0
    if not title or not image.startswith("https://") or not link.startswith("https://") or ends <= int(time.time() * 1000):
        return web.json_response({"ok": False, "error": "The raffle needs a name, two https links, and a future draw."}, status=400)
    channel = await env_channel("RAFFLE_CHANNEL_ID")
    if channel is None:
        return web.json_response({"ok": False, "error": "Set RAFFLE_CHANNEL_ID on Heroku to a text channel the bot can post in."}, status=400)
    when = datetime.fromtimestamp(ends / 1000).strftime("%d %b %Y %H:%M UTC")
    embed = discord.Embed(title=title, url=link, description=detail or "A floor raffle is open.", color=0xD6FF00)
    embed.set_image(url=image)
    embed.add_field(name="Draw", value=when, inline=True)
    embed.add_field(name="Ticket", value="100 points", inline=True)
    if SITE_URL:
        embed.add_field(name="Enter", value=f"{SITE_URL}/raffles", inline=False)
    try:
        await channel.send(embed=embed)
    except discord.HTTPException:
        return web.json_response({"ok": False, "error": "Discord refused the post. The bot needs Send Messages and Embed Links in that channel."}, status=400)
    return web.json_response({"ok": True})


def _pack_gate(max_tickets: int, role_ids: list[str]) -> str:
    clean: list[str] = []
    for role_id in role_ids:
        item = re.sub(r"[^A-Za-z0-9_-]", "", str(role_id or ""))[:64]
        if item and item not in clean:
            clean.append(item)
    cap = max(1, min(100, int(max_tickets or 20)))
    return "cap:%d|%s" % (cap, "|".join(clean))


def _unpack_gate(raw: Any) -> tuple[int, list[str]]:
    text = str(raw or "")
    if text.startswith("cap:"):
        parts = text.split("|")
        try:
            cap = int(parts[0][4:])
        except ValueError:
            cap = 20
        return max(1, min(100, cap)), [part for part in parts[1:] if part]
    return 20, [text] if text else []


def _epoch_ms(value: Any) -> int:
    if isinstance(value, (int, float)):
        return int(value if value > 10_000_000_000 else value * 1000)
    text = str(value or "")
    if text.isdigit():
        return int(text)
    try:
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        return int(datetime.fromisoformat(text).timestamp() * 1000)
    except ValueError:
        return 0


def settle_raffle(client, raffle_id: str, again: bool = False) -> str:
    """Draw an open raffle once. A second call keeps the saved winner unless staff redraws."""
    found = client.table("raffles").select("id,status,shuffle_hash").eq("id", raffle_id).limit(1).execute().data or []
    if not found:
        return "missing"
    if found[0].get("status") == "drawn" and not again:
        return "kept"
    tickets = client.table("raffle_tickets").select("ticket,discord_id").eq("raffle_id", raffle_id).execute().data or []
    if not tickets:
        query = client.table("raffles").update({"status": "drawn", "winning_ticket": 0, "winner_id": ""}).eq("id", raffle_id)
        if not again:
            query = query.eq("status", "open")
        query.execute()
        return "empty"
    holders = list({str(row.get("discord_id") or "") for row in tickets if row.get("discord_id")})
    banned: set[str] = set()
    if holders:
        profiles = client.table("profiles").select("discord_id,banned_until").in_("discord_id", holders).execute().data or []
        now = time.time()
        banned = {str(row.get("discord_id") or "") for row in profiles if stamp_of(row.get("banned_until")) > now}
    eligible = [row for row in tickets if str(row.get("discord_id") or "") not in banned]
    if not eligible:
        return "paused"
    # A redraw uses the seed saved with the first draw, so a later secret change cannot alter it.
    seed = stored_draw(found[0].get("shuffle_hash"))[0] or raffle_seed(raffle_id)
    drawn = fair_draw(seed, raffle_id, [int(row["ticket"]) for row in eligible])
    winner = next(str(row["discord_id"]) for row in eligible if int(row["ticket"]) == drawn["ticket"])
    payload = {
        "status": "drawn",
        "shuffle_hash": f"{STORED_DRAW}{seed}.{drawn['hash']}",   # the seed is kept with the result
        "draw_index": drawn["index"],
        "winning_ticket": drawn["ticket"],
        "winner_id": winner,
    }
    query = client.table("raffles").update(payload).eq("id", raffle_id)
    if not again:
        query = query.eq("status", "open")
    saved = query.execute().data or []
    if not saved and not again:
        return "kept"
    return "skipped" if len(eligible) < len(tickets) else "drawn"


def settle_due_raffles(client) -> None:
    now_iso = datetime.now(timezone.utc).isoformat()
    try:
        due = client.table("raffles").select("id").eq("status", "open").lte("ends_at", now_iso).limit(12).execute().data or []
    except Exception as exc:
        print(f"settle raffles: {exc}")
        return
    for row in due:
        raffle_id = str(row.get("id") or "")
        if not raffle_id:
            continue
        try:
            settle_raffle(client, raffle_id)
        except Exception as exc:
            print(f"settle raffle {raffle_id}: {exc}")


def shared_raffles() -> list[dict[str, Any]]:
    client = supabase()
    if client is None:
        return []
    settle_due_raffles(client)
    rows = client.table("raffles").select("id,title,prize,detail,image_url,nft_url,role_id,ends_at,status,shuffle_hash,draw_index,winning_ticket,winner_id").limit(12).execute().data or []
    ids = [str(row.get("id")) for row in rows if row.get("id")]
    tickets = client.table("raffle_tickets").select("raffle_id,ticket,discord_id").in_("raffle_id", ids).execute().data or [] if ids else []
    people: dict[str, dict[str, Any]] = {}
    discord_ids = list({str(row.get("discord_id")) for row in tickets if row.get("discord_id")})
    if discord_ids:
        profiles = client.table("profiles").select("discord_id,username,wallet_evm,wallet_sol,banned_until").in_("discord_id", discord_ids).execute().data or []
        people = {str(row.get("discord_id")): row for row in profiles}
    reasons: dict[str, str] = {}
    if discord_ids:
        try:
            ban_rows = client.table("bans").select("discord_id,reason").in_("discord_id", discord_ids).execute().data or []
            reasons = {str(row.get("discord_id") or ""): str(row.get("reason") or "") for row in ban_rows}
        except Exception as exc:
            print(f"raffle bans: {exc}")
    grouped: dict[str, list[dict[str, Any]]] = {}
    for row in tickets:
        grouped.setdefault(str(row.get("raffle_id")), []).append(row)
    board = []
    for row in rows:
        cap, roles = _unpack_gate(row.get("role_id"))
        entries = []
        for ticket in grouped.get(str(row.get("id")), []):
            who = people.get(str(ticket.get("discord_id")), {})
            discord_id = str(ticket.get("discord_id") or "")
            reason = reasons.get(discord_id, "")
            disqualified = stamp_of(who.get("banned_until")) > time.time() and reason.startswith("Duplicate IP")
            entries.append(
                {
                    "ticket": int(ticket.get("ticket") or 0),
                    "discord_id": discord_id,
                    "name": str(who.get("username") or "collector"),
                    "wallet_evm": who.get("wallet_evm") or "",
                    "wallet_sol": who.get("wallet_sol") or "",
                    "disqualified": disqualified,
                }
            )
        entries.sort(key=lambda item: item["ticket"])
        pool = [item for item in entries if stamp_of(people.get(item["discord_id"], {}).get("banned_until")) <= time.time()]
        board.append(
            {
                "id": str(row.get("id")),
                "title": str(row.get("title") or ""),
                "detail": str(row.get("detail") or ""),
                "image": str(row.get("image_url") or ""),
                "link": str(row.get("nft_url") or ""),
                "role_ids": roles,
                "max_tickets": cap,
                "ends_at": _epoch_ms(row.get("ends_at")),
                "status": "drawn" if row.get("status") == "drawn" else "open",
                "commitment": raffle_proof(row)[0],
                "entries": entries,
                "draw": {
                    "winning_ticket": int(row.get("winning_ticket") or 0),
                    "winner_discord_id": str(row.get("winner_id") or ""),
                    "shuffle_hash": stored_draw(row.get("shuffle_hash"))[1],
                    "seed": raffle_proof(row)[1],
                    "index": int(row.get("draw_index") or 0),
                    "pool": len(pool),
                }
                if row.get("status") == "drawn"
                else None,
            }
        )
    board.sort(key=lambda item: (item["status"] != "open", item["ends_at"]))
    return board


def _insert_shared_raffle(body: dict[str, Any]) -> dict[str, Any]:
    client = supabase()
    if client is None:
        raise RuntimeError("Supabase is not configured.")
    title = " ".join(str(body.get("title") or "").split())[:80]
    detail = " ".join(str(body.get("detail") or "").split())[:400]
    image = str(body.get("image") or "").strip()
    link = str(body.get("link") or "").strip()
    try:
        ends = int(body.get("ends_at") or 0)
        cap = int(body.get("max_tickets") or 20)
    except (TypeError, ValueError):
        ends, cap = 0, 20
    roles = body.get("role_ids") if isinstance(body.get("role_ids"), list) else []
    if not title or not image.startswith("https://") or not link.startswith("https://") or ends <= int(time.time() * 1000):
        raise ValueError("The raffle needs a name, two https links, and a future draw.")
    row = {
        "title": title,
        "prize": title,
        "detail": detail,
        "image_url": image,
        "nft_url": link,
        "role_id": _pack_gate(cap, [str(role) for role in roles]),
        "ends_at": datetime.fromtimestamp(ends / 1000, timezone.utc).isoformat(),
        "status": "open",
    }
    saved = client.table("raffles").insert(row).execute().data or []
    if not saved:
        raise RuntimeError("The raffle was not saved.")
    return saved[0]


async def http_raffles_list(_: web.Request) -> web.Response:
    try:
        return web.json_response({"ok": True, "raffles": without_wallets(await shared_read("raffles", 5, shared_raffles))})
    except Exception as exc:
        print(f"raffles: {exc}")
        return web.json_response({"ok": False, "error": "The raffles could not be read.", "raffles": []}, status=500)


async def http_raffles_staff(request: web.Request) -> web.Response:
    """The full raffle list, with entrants' wallets, for staff paying out a prize."""
    body, problem = await _dg_signed(request)
    if problem is not None:
        return problem
    if not await staff_request(str(body.get("discord_id")), body):
        return web.json_response({"ok": False, "error": "Only staff can see entrants' wallets."}, status=403)
    return web.json_response({"ok": True, "raffles": await shared_read("raffles", 5, shared_raffles)})


async def http_raffles_save(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can open a raffle."}, status=403)
    try:
        await off(_insert_shared_raffle, body)
    except ValueError as exc:
        return web.json_response({"ok": False, "error": str(exc)}, status=400)
    except Exception as exc:
        print(f"raffle save: {exc}")
        return web.json_response({"ok": False, "error": "The raffle could not be saved for everyone."}, status=500)
    return web.json_response({"ok": True, "raffles": await off(fresh_raffles)})


def drop_open_tickets(discord_id: str) -> int:
    client = supabase()
    if client is None or not discord_id:
        return 0
    open_rows = client.table("raffles").select("id").eq("status", "open").execute().data or []
    open_ids = [str(row.get("id")) for row in open_rows if row.get("id")]
    if not open_ids:
        return 0
    held = client.table("raffle_tickets").select("ticket").eq("discord_id", discord_id).in_("raffle_id", open_ids).execute().data or []
    if not held:
        return 0
    client.table("raffle_tickets").delete().eq("discord_id", discord_id).in_("raffle_id", open_ids).execute()
    print(f"removed {len(held)} open raffle tickets for {discord_id}")
    return len(held)


def sweep_banned_tickets() -> None:
    client = supabase()
    if client is None:
        return
    try:
        rows = client.table("profiles").select("discord_id,banned_until").not_.is_("banned_until", "null").limit(500).execute().data or []
    except Exception as exc:
        print(f"banned ticket sweep: {exc}")
        return
    now = time.time()
    for row in rows:
        who = str(row.get("discord_id") or "")
        if who and stamp_of(row.get("banned_until")) > now:
            try:
                drop_open_tickets(who)
            except Exception as exc:
                print(f"banned ticket drop: {exc}")


def prepare_ip_log() -> None:
    load_aws_ranges()
    forget_hosting_visits()
    sweep_banned_tickets()


RAFFLE_TICKET_POINTS = 100


# ---- A raffle sale the database never answered for ------------------------------------
# A sale takes the points, then saves the tickets. When a reply is lost, only the database knows
# which of the two happened, and during an outage it cannot be asked. The sale is then kept here
# and settled as soon as the database answers: the tickets stay, or the points go back, once.
# One per member; until it is settled that member cannot buy more tickets.
_open_sales: dict[str, dict[str, Any]] = {}
SALE_RETRY = 10       # seconds between two attempts to settle what is left
SALE_WAITS = ("The database is not answering, so this sale is still being checked. You will not lose points: "
              "either your tickets are saved or your points come back by themselves in a few minutes.")


def sale_rows(sale: dict[str, Any]) -> tuple[int, int]:
    """How many times this member paid for, and was refunded for, a raffle of this title since shortly
    before the sale. Compared with the same count from just before the sale, it shows what happened."""
    rows = supabase().table("point_ledger").select("reason,kind").eq("discord_id", sale["discord_id"]).in_("kind", ["spend", "refund"]).gte("created_at", sale["since"]).limit(5000).execute().data or []
    paid = sum(1 for r in rows if r.get("kind") == "spend" and r.get("reason") == f"Raffle ticket · {sale['title']}")
    back = sum(1 for r in rows if r.get("kind") == "refund" and r.get("reason") == f"Raffle refund · {sale['title']}")
    return paid, back


def settle_sale(sale: dict[str, Any]) -> str:
    """Finish a sale that broke off: "unpaid" (nothing was taken), "sold" (the tickets are saved) or
    "returned" (the points are back). Raises when the database does not answer; safe to call again."""
    paid, back = sale_rows(sale)
    if paid <= sale["paid"]:
        return "unpaid"
    if back > sale["back"]:
        return "returned"     # an earlier attempt, or a removed raffle, already gave the points back
    saved = supabase().table("raffle_tickets").select("ticket").eq("raffle_id", sale["raffle_id"]).eq("discord_id", sale["discord_id"]).execute().data or []
    if set(sale["tickets"]) <= {int(row.get("ticket") or 0) for row in saved}:
        return "sold"
    award(sale["discord_id"], sale["cost"], f"Raffle refund · {sale['title']}", "refund")
    return "returned"


def settle_or_keep(sale: dict[str, Any]) -> str:
    """settle_sale(), or "" when the database did not answer and the sale has to wait."""
    who = sale["discord_id"]
    try:
        done = settle_sale(sale)
    except Exception as exc:
        if who not in _open_sales:
            print(f"raffle sale waiting for the database: {who}, raffle {sale['raffle_id']}, {sale['cost']} points, tickets {sale['tickets']}: {exc}")
        _open_sales[who] = sale
        return ""
    if _open_sales.pop(who, None) is not None:
        print(f"raffle sale settled: {who}, raffle {sale['raffle_id']}, {sale['cost']} points: {done}")
    return done


async def settle_open_sales() -> None:
    for who in list(_open_sales):
        async with member_locks.hold(f"raffle:{who}"):
            sale = _open_sales.get(who)
            if sale is None:
                continue
            async with raffle_locks.hold(sale["raffle_id"]):
                if await off(settle_or_keep, sale):
                    _shared_reads.pop("raffles", None)


async def keep_sales() -> None:
    while True:
        await asyncio.sleep(SALE_RETRY)
        try:
            await settle_open_sales()
        except Exception as exc:
            print(f"raffle sales: {exc}")


async def buy_raffle_tickets(discord_id: str, raffle_id: str, count: int) -> tuple[str, int, int, int]:
    """Sell raffle tickets. The website and Discord's /raffle buy both come through here, so price,
    closing time, ticket limit and required roles are the same in both.

    Returns (error, HTTP status, balance, first ticket number)."""
    client = supabase()

    def raffle_and_pause() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        found = client.table("raffles").select("id,title,role_id,ends_at,status").eq("id", raffle_id).limit(1).execute().data or []
        paused = client.table("profiles").select("banned_until").eq("discord_id", discord_id).limit(1).execute().data or []
        return found, paused

    def is_open(found: list[dict[str, Any]]) -> bool:
        return bool(found) and found[0].get("status") == "open" and _epoch_ms(found[0].get("ends_at")) > int(time.time() * 1000)

    found, paused = await off(raffle_and_pause)
    if not is_open(found):
        return "That raffle is closed.", 400, 0, 0
    if paused and stamp_of(paused[0].get("banned_until")) > time.time():
        return "Paused accounts cannot buy tickets.", 403, 0, 0
    cap, roles = _unpack_gate(found[0].get("role_id"))
    if roles:
        held = set(await held_site_roles(discord_id))
        if any(role not in held for role in roles):
            return "That raffle needs a role this account does not have.", 403, 0, 0
    cost = count * RAFFLE_TICKET_POINTS
    title = found[0].get("title")

    def buy() -> tuple[str, int, int, int]:
        waiting = _open_sales.get(discord_id)
        if waiting is not None and not settle_or_keep(waiting):
            return SALE_WAITS, 503, 0, 0
        # Staff may have drawn or removed it while this sale waited its turn.
        if not is_open(raffle_and_pause()[0]):
            return "That raffle is closed.", 400, 0, 0
        mine = client.table("raffle_tickets").select("ticket").eq("raffle_id", raffle_id).eq("discord_id", discord_id).execute().data or []
        room = cap - len(mine)
        if count < 1 or count > room:
            return (f"{cap} tickets is the limit on this raffle." if room < 1 else f"You can lock {room} more."), 400, 0, 0
        existing = client.table("raffle_tickets").select("ticket").eq("raffle_id", raffle_id).execute().data or []
        start = max([int(row.get("ticket") or 0) for row in existing], default=0) + 1
        tickets = [start + i for i in range(count)]
        sale = {"discord_id": discord_id, "raffle_id": raffle_id, "title": title, "cost": cost, "tickets": tickets,
                "since": (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()}
        sale["paid"], sale["back"] = sale_rows(sale)
        try:
            points = award(discord_id, -cost, f"Raffle ticket · {title}", "spend")
        except Exception as exc:
            if "insufficient" in str(exc):
                return f"{RAFFLE_TICKET_POINTS} points buys one ticket.", 400, 0, 0
            print(f"raffle payment {raffle_id} for {discord_id}: {exc}")
            # The points can be gone even so: the reply may have been lost after they were taken.
            done = settle_or_keep(sale)
            if not done:
                return SALE_WAITS, 503, 0, 0
            return "The tickets could not be bought. " + ("Your points were returned." if done == "returned" else "No points were taken."), 500, 0, 0
        try:
            client.table("raffle_tickets").insert([{"raffle_id": raffle_id, "ticket": number, "discord_id": discord_id} for number in tickets]).execute()
        except Exception as exc:
            print(f"raffle tickets {raffle_id} for {discord_id}: {exc}")
            # A lost reply can hide a saved sale: give the points back only if the tickets were not saved.
            done = settle_or_keep(sale)
            if not done:
                return SALE_WAITS, 503, 0, 0
            if done != "sold":
                return "The tickets could not be saved. Your points were returned.", 500, 0, 0
        return "", 200, points, start

    # One sale at a time per raffle: the ticket cap and the next ticket number are read, then written.
    # And one at a time per member, so a sale that broke off can be told apart from their next one.
    async with member_locks.hold(f"raffle:{discord_id}"):
        async with raffle_locks.hold(raffle_id):
            sold = await off(buy)
    _shared_reads.pop("raffles", None)
    return sold


async def http_raffles_buy(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    raffle_id = str(body.get("raffle_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    try:
        count = int(body.get("count") or 0)
    except (TypeError, ValueError):
        count = 0
    if supabase() is None:
        return web.json_response({"ok": False, "error": "Raffles are not shared yet."}, status=400)
    problem, status, points, _first = await buy_raffle_tickets(discord_id, raffle_id, count)
    if problem:
        return web.json_response({"ok": False, "error": problem}, status=status)
    return web.json_response({"ok": True, "points": points, "raffles": await off(fresh_raffles)})


async def http_raffles_draw(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    raffle_id = str(body.get("raffle_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can draw a raffle."}, status=403)
    client = supabase()
    if client is None:
        return web.json_response({"ok": False, "error": "Supabase is not configured."}, status=400)
    again = body.get("again") is True
    try:
        async with raffle_locks.hold(raffle_id):
            result = await off(settle_raffle, client, raffle_id, again=again)
    except Exception as exc:
        print(f"raffle draw: {exc}")
        return web.json_response({"ok": False, "error": "The draw did not finish."}, status=500)
    notes = {
        "kept": "Already drawn.",
        "empty": "No tickets. Closed empty.",
        "paused": "Every ticket holder is paused.",
        "drawn": "Drawn.",
        "skipped": "Drawn. Paused tickets were left out.",
        "missing": "That raffle is gone.",
    }
    if result == "paused":
        return web.json_response({"ok": False, "error": notes["paused"]}, status=400)
    if result == "missing":
        return web.json_response({"ok": False, "error": notes["missing"]}, status=404)
    return web.json_response({"ok": True, "note": notes.get(result, "Drawn."), "raffles": await off(fresh_raffles)})


async def http_raffles_remove(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    raffle_id = str(body.get("raffle_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can remove a raffle."}, status=403)
    client = supabase()
    if client is None:
        return web.json_response({"ok": False, "error": "Supabase is not configured."}, status=400)
    async with raffle_locks.hold(raffle_id):
        removed = await off(remove_raffle, client, raffle_id)
    return web.json_response({"ok": True, "note": "Removed.", "raffles": await off(fresh_raffles)} if removed else {"ok": True, "raffles": await off(fresh_raffles)})


def remove_raffle(client: Any, raffle_id: str) -> bool:
    """Delete a raffle, refunding every ticket of one that is still open. False if it was gone."""
    found = client.table("raffles").select("id,title,status").eq("id", raffle_id).limit(1).execute().data or []
    if not found:
        return False
    if found[0].get("status") == "open":
        tickets = client.table("raffle_tickets").select("discord_id").eq("raffle_id", raffle_id).execute().data or []
        counts: dict[str, int] = {}
        for row in tickets:
            who = str(row.get("discord_id") or "")
            if who:
                counts[who] = counts.get(who, 0) + 1
        for who, count in counts.items():
            try:
                award(who, count * RAFFLE_TICKET_POINTS, f"Raffle refund · {found[0].get('title')}", "refund")
            except Exception as exc:
                print(f"raffle refund: {exc}")
    client.table("raffles").delete().eq("id", raffle_id).execute()
    return True


_board_message_id: int | None = None


async def leaderboard_loop(bot: discord.Client) -> None:
    await bot.wait_until_ready()
    while not bot.is_closed():
        try:
            await publish_board(bot)
        except Exception as exc:
            print(f"leaderboard: {exc}")
        await asyncio.sleep(600)


async def publish_board(bot: discord.Client) -> None:
    global _board_message_id
    channel = await env_channel("LEADERBOARD_CHANNEL_ID")
    if channel is None:
        print("leaderboard: LEADERBOARD_CHANNEL_ID is missing, or the bot cannot see that channel")
        return
    rows = (await shared_read("board", 5, board_rows))[:10]
    lines = [f"**{i}.** {str(row['username']).replace('`', '')} — {int(row['weekly_points'])}" for i, row in enumerate(rows, 1)]
    embed = discord.Embed(title="Weekly board", description="\n".join(lines) or "No registered collectors yet.", color=0xD6FF00)
    embed.set_footer(text=f"{week_key()} · Top 10 · updates every 10 minutes")
    message = None
    if _board_message_id:
        try:
            message = await channel.fetch_message(_board_message_id)
        except discord.HTTPException:
            message = None
    if message is None and bot.user is not None:
        try:
            async for old in channel.history(limit=20):
                if old.author.id == bot.user.id and old.embeds and old.embeds[0].title == "Weekly board":
                    message = old
                    break
        except discord.HTTPException:
            message = None
    if message is not None:
        await message.edit(embed=embed)
        _board_message_id = message.id
        return
    sent = await channel.send(embed=embed)
    _board_message_id = sent.id


_client_earns: dict[str, list[tuple[float, int, str]]] = {}
_run_stakes: dict[str, list[float]] = {}
_run_paid: dict[str, int] = {}
_slot_spends: dict[str, list[float]] = {}
_ttt_spends: dict[str, list[tuple[float, int]]] = {}
_exact_earn_at: dict[str, float] = {}
_refill_at: dict[str, float] = {}

_STAKE_GAMES = {
    "Bust-A-Bot": 600,
    "R-Snakes": 200,
    "Orbit Rush": 500,
}
# Games that pay as the run goes (a cleared level or wave pays right away), so one paid run may
# bank several times, up to the game's cap in total. The others bank once, when the run ends.
_PAY_AS_YOU_GO = {"Bust-A-Bot", "Orbit Rush"}
PINBALL_GAME_CAP = 500    # the most one Pinball game pays (10 points per 10,000,000 score)
PINBALL_GAME_GAP = 60     # seconds: payments of one game arrive together when it ends
# R-Pool, R-Snooker and Curling Legends pay once when a game against the Droid ends: 200 for a win, 50 for a loss.
# A game takes minutes, so two game-end payouts of the same game closer than CUE_GAME_GAP are refused.
_CUE_PAYS = {"R-Pool": {200, 50}, "R-Snooker": {200, 50}, "Curling Legends": {200, 50}}
CUE_GAME_GAP = 120
_EXACT_EARNS = {
    "Klondike clear": 60,
    "FreeCell clear": 80,
    "TriPeaks clear": 50,
}
# The most a single claim can legitimately carry, from each game's own payout code.
# This rejects impossible scores only. It does not limit how often anyone earns.
_CLAIM_MAX = {
    "R-Stack": 400,
    "Rariman": 20,
    "Dump Guys": 100,  # an online win pays 1000, sent as ten claims of 100
    "R-Ari": 1000,
    "R-Snooker": 200,
    "R-Pool": 200,
    "Curling Legends": 200,
    "Solvable": 25,
}
# Points per second of play each game can really pay, set well above top play.
# A run can never pay faster than this, so a faked score takes as long as a real one.
RUN_RATES = {
    "R-Stack": 4, "Rariman": 4, "R-Ari": 4,
    "Dump Guys": 4, "Pinball": 6, "R-Pool": 2, "R-Snooker": 3, "Solvable": 2,
    "Klondike clear": 1, "FreeCell clear": 1.5, "TriPeaks clear": 2,
    "Bust-A-Bot": 6, "Orbit Rush": 6, "R-Snakes": 2, "Curling Legends": 2,
}
# Games with a leaderboard but no points: the bot times their runs, and never pays them.
BOARD_ONLY_RUNS = {"Rarible Golf", "Rarible Boxing Stars", "Trickmaster"}
RUN_GRACE = 90  # seconds a queued claim may still settle against the run you just left
# Unclaimed allowance stops growing after this long. A real run claims as it ends, so this only
# stops a game left open for hours from banking a day of points to cash in later.
RUN_BANK = 3600
_runs: dict[str, dict[str, Any]] = {}
# The most a member can bank in any 24 hours from timed games (everything in RUN_RATES together).
# A run never stops earning while the game is open, so without this an idle or scripted run banks
# RUN_RATES x 24 hours a day. Counted from the ledger, so a restart does not reset it.
DAILY_GAME_CAP = int(os.environ.get("DAILY_GAME_POINTS_CAP", "") or 20_000)
# Whether the top three of each game's daily board are paid points. Off unless set: scores come from
# the player's browser and cannot be proven (a Dump Guys win least of all), so a scripted member
# could collect the prizes without playing. The boards themselves are shown either way.
DAILY_GAME_PRIZES = os.environ.get("DAILY_GAME_PRIZES", "").strip().lower() in {"1", "true", "yes"}
_day_earns: dict[str, list[tuple[float, int]]] = {}
# Casino tables (Blackjack, Roulette, Slots, Tic-Tac-Toe) share the same daily limit, counted as
# net winnings: everything paid back minus everything bet. Winning back your own bet is not a gain.
CASINO_REASONS = {
    "Blackjack bet", "Blackjack double", "Blackjack stake", "Blackjack win",
    "Roulette stake", "Roulette leave", "Roulette win",
    "Slots spin", "Slots win", "Tic Tac Toe", "Tic Tac Toe win",
}
CASINO_WINS = {"Blackjack win", "Roulette win", "Slots win", "Tic Tac Toe win"}
_day_casino: dict[str, list[tuple[float, int]]] = {}
# Arcade claims, the slots and card tables, and the live tables pay from different threads. What is
# left of a member's day is therefore read and reserved in one step under that member's lock, before
# the payment; a payment that fails gives its reservation back. Nothing is paid while holding it.
_day_locks = [threading.RLock() for _ in range(64)]


def day_lock(discord_id: str) -> threading.RLock:
    return _day_locks[hash(discord_id) % len(_day_locks)]


def day_unreserve(book: dict[str, list[tuple[float, int]]], discord_id: str, entry: tuple[float, int]) -> None:
    with day_lock(discord_id):
        try:
            book[discord_id].remove(entry)
        except (KeyError, ValueError):
            pass


class DailyLimitReached(Exception):
    """A bet refused because the member has reached the daily limit. The message is shown to them."""
    public = True


def _ledger_day(discord_id: str, now: float) -> tuple[list[tuple[float, int]], list[tuple[float, int]]]:
    """(timed-game earnings, signed casino movements) of the last 24 hours, read from the ledger."""
    since = now - 86_400
    client = supabase()
    kinds = ("earn", "spend", "refund")
    if client is None:
        rows = [{"at": r.get("at"), "delta": r.get("delta"), "reason": r.get("reason"), "kind": r.get("kind")} for r in MEM.data.get("ledger", [])
                if str(r.get("discord_id")) == discord_id and r.get("kind") in kinds]
    else:
        iso = datetime.fromtimestamp(since, timezone.utc).isoformat()
        rows = client.table("point_ledger").select("created_at,delta,reason,kind").eq("discord_id", discord_id).in_("kind", list(kinds)).gte("created_at", iso).limit(5000).execute().data or []
        rows = [{"at": r.get("created_at"), "delta": r.get("delta"), "reason": r.get("reason"), "kind": r.get("kind")} for r in rows]
    arcade: list[tuple[float, int]] = []
    casino: list[tuple[float, int]] = []
    for r in rows:
        at = stamp_of(r.get("at"))
        if at <= since:
            continue
        reason = str(r.get("reason") or "")
        if reason in CASINO_REASONS:
            casino.append((at, int(r.get("delta") or 0)))
        elif r.get("kind") == "earn":
            game = (_stake_reason(reason) or (reason, False))[0]
            if game in RUN_RATES or reason in HAND_REASONS:
                arcade.append((at, int(r.get("delta") or 0)))
    return arcade, casino


def _ledger_day_earns(discord_id: str, now: float) -> list[tuple[float, int]]:
    """Timed-game earnings of the last 24 hours, read once per member after the bot starts."""
    return _ledger_day(discord_id, now)[0]


POKER_HAND_POINTS = 200
POKER_HAND_REASON = "Poker hand win"
BLACKJACK_HAND_POINTS = 50
BLACKJACK_HAND_REASON = "Blackjack hand win"
HAND_REASONS = {POKER_HAND_REASON, BLACKJACK_HAND_REASON}


def poker_hand_reward(discord_id: str) -> int:
    """Pays the reward for a hand won against the droids, inside the same daily limit as the timed
    games. Returns what was paid (0 at the limit)."""
    return hand_reward(discord_id, POKER_HAND_POINTS, POKER_HAND_REASON)


def blackjack_hand_reward(discord_id: str) -> int:
    """Pays the reward for a round won against the dealer at a solo blackjack table."""
    return hand_reward(discord_id, BLACKJACK_HAND_POINTS, BLACKJACK_HAND_REASON)


def games_limit_left(discord_id: str) -> int:
    """How many more points the member can gain from games in this 24-hour window."""
    return max(0, DAILY_GAME_CAP - day_game_points(discord_id, time.time()))


def hand_reward(discord_id: str, points: int, reason: str) -> int:
    """The amount is counted before it is paid, so two wins landing together cannot both slip
    under the limit."""
    now = time.time()
    with day_lock(discord_id):
        pay = min(points, DAILY_GAME_CAP - day_game_points(discord_id, now))
        if pay <= 0:
            return 0
        entry = (now, pay)
        _day_earns[discord_id].append(entry)
    try:
        award(discord_id, pay, reason, "earn")
    except Exception:
        day_unreserve(_day_earns, discord_id, entry)
        return 0
    return pay


def _day_rows(discord_id: str, now: float) -> tuple[list[tuple[float, int]], list[tuple[float, int]]]:
    with day_lock(discord_id):
        rows, casino = _day_earns.get(discord_id), _day_casino.get(discord_id)
        if rows is None or casino is None:
            loaded = _ledger_day(discord_id, now)
            rows = loaded[0] if rows is None else rows
            casino = loaded[1] if casino is None else casino
        rows = [row for row in rows if now - row[0] < 86_400]
        casino = [row for row in casino if now - row[0] < 86_400]
        _day_earns[discord_id], _day_casino[discord_id] = rows, casino
        return rows, casino


def day_game_points(discord_id: str, now: float) -> int:
    """Points gained from games in the last 24 hours: timed games and poker hands, plus casino net
    winnings when they are above zero. The Daily Fortune wheel is not counted: it comes on top."""
    with day_lock(discord_id):
        rows, casino = _day_rows(discord_id, now)
        return sum(delta for _at, delta in rows) + max(0, sum(delta for _at, delta in casino))


def casino_award(discord_id: str, delta: int, reason: str, kind: str, settle: bool = False) -> int:
    """award() for the casino tables, inside the daily limit. Returns what was actually paid.
    A bet is refused once the member is at the limit; a win pays only up to the limit.
    settle=True books a loss that has already happened (a blackjack visit), which is never refused."""
    if reason not in CASINO_REASONS:
        award(discord_id, delta, reason, kind)
        return delta
    now = time.time()
    with day_lock(discord_id):
        rows, casino = _day_rows(discord_id, now)
        arcade, net = sum(d for _a, d in rows), sum(d for _a, d in casino)
        if kind == "spend" and not settle and arcade + max(0, net) >= DAILY_GAME_CAP:
            raise DailyLimitReached(f"You've reached today's limit of {DAILY_GAME_CAP:,} points from games. The tables open again for you within 24 hours.")
        if reason in CASINO_WINS and delta > 0:
            delta = max(0, min(delta, DAILY_GAME_CAP - arcade - net))
            if delta == 0:
                return 0
        entry = (now, delta)
        if delta > 0:
            casino.append(entry)     # counted before it is paid, so two wins landing together cannot both fit
    try:
        award(discord_id, delta, reason, kind)
    except Exception:
        if delta > 0:
            day_unreserve(_day_casino, discord_id, entry)
        raise
    if delta <= 0:
        with day_lock(discord_id):   # a bet makes room for wins only once it has really been taken
            _day_rows(discord_id, now)[1].append(entry)
    return delta


def start_run(discord_id: str, game: str, now: float | None = None) -> None:
    """One game at a time: starting a run ends the one before it."""
    now = time.time() if now is None else now
    current = _runs.get(discord_id, {}).get("current")
    if game in BOARD_ONLY_RUNS and current and current["game"] == game:
        return   # a round of golf or a run of fights goes on when the player looks at another tab
    previous = {**current, "ended": now} if current and current["game"] != game else None
    _runs[discord_id] = {"current": {"game": game, "started": now, "paid": 0}, "previous": previous}


def run_budget_problem(discord_id: str, game: str, delta: int, now: float) -> tuple[str | None, dict[str, Any] | None]:
    """Return (error, run to charge). The run is charged only after the award succeeds."""
    slot = _runs.get(discord_id) or {}
    run = None
    for key in ("current", "previous"):
        found = slot.get(key)
        if found and found["game"] == game:
            if key == "previous" and now - found.get("ended", now) > RUN_GRACE:
                continue
            run = found
            break
    if run is None:
        return "Open the game again to keep earning points.", None
    until = run.get("ended", now)
    rate = RUN_RATES[game]
    if rate * max(0.0, until - run["started"]) - run["paid"] > rate * RUN_BANK:
        run["started"] = until - RUN_BANK - run["paid"] / rate   # forget the idle hours
    if run["paid"] + delta > rate * max(0.0, until - run["started"]):
        return "Points arrive as fast as the game can really pay them. Keep playing.", None
    return None, run


def _recent(rows: list[tuple[float, int, str]], now: float, window: float) -> list[tuple[float, int, str]]:
    return [row for row in rows if now - row[0] < window]


def _stake_reason(reason: str) -> tuple[str, bool] | None:
    """Return (game, partial). A trailing ' +' is a mid-run Bust-A-Bot credit."""
    if reason in _STAKE_GAMES:
        return reason, False
    if reason.endswith(" +") and reason[:-2] in _STAKE_GAMES:
        return reason[:-2], True
    return None


def day_limit_note() -> str:
    return f"That's the most points games can pay in a day ({DAILY_GAME_CAP:,}). Come back tomorrow."


def client_point_gate(discord_id: str, kind: str, delta: int, reason: str) -> str | None:
    """Reject browser point claims that are not a real, capped game payout.

    Returns an error, or None after reserving the payout. Call only once award() succeeds.
    """
    now = time.time()
    if kind == "refund":
        return "Refunds are paid by the bot, not the browser."
    if kind == "spend":
        stake = _stake_reason(reason)
        if stake and not stake[1]:
            game, _partial = stake
            if delta != -10:
                return "That stake was not accepted."
            key = f"{discord_id}|{game}"
            held = [stamp for stamp in _run_stakes.get(key, []) if now - stamp < 3600]
            if game in _PAY_AS_YOU_GO:
                while held and _run_paid.get(f"{key}|{held[0]}", 0) > 0:
                    _run_paid.pop(f"{key}|{held.pop(0)}", None)
            if held and now - held[-1] < 8:
                return "Wait a moment before starting another run."
            held.append(now)
            _run_stakes[key] = held
            return None
        if reason in {"Slots spin", "Tic Tac Toe"}:
            return "This game now runs on the server. Reload the page."
        return "That spend was not accepted."
    if kind != "earn" or delta < 1:
        return "That score was not accepted."
    run_game = (_stake_reason(reason) or (reason, False))[0]
    if run_game in RUN_RATES:
        problem, _run = run_budget_problem(discord_id, run_game, delta, now)
        if problem:
            return problem
        if day_game_points(discord_id, now) + delta > DAILY_GAME_CAP:
            return day_limit_note()
    history = _recent(_client_earns.get(discord_id, []), now, 6 * 3600)
    if reason == "Pinball":
        if delta != 10:
            return "That Pinball score was not accepted."
        # A game pays everything when it ends, in steps of 10, and at most PINBALL_GAME_CAP. A real
        # game cannot end twice within PINBALL_GAME_GAP, so more than that in the window is refused.
        recent = sum(d for at, d, r in history if r == "Pinball" and now - at < PINBALL_GAME_GAP)
        if recent + delta > PINBALL_GAME_CAP:
            return f"A Pinball game pays at most {PINBALL_GAME_CAP:,} points."
    elif (stake := _stake_reason(reason)):
        game, partial = stake
        cap = _STAKE_GAMES[game]
        key = f"{discord_id}|{game}"
        open_runs = [stamp for stamp in _run_stakes.get(key, []) if now - stamp < 3600]
        if not open_runs:
            return "Start a paid run before banking that score."
        if game in _PAY_AS_YOU_GO:
            stamp = open_runs[0]
            paid_key = f"{key}|{stamp}"
            used = _run_paid.get(paid_key, 0)
            if delta > cap or used + delta > cap:
                return "That score was not accepted."
            used += delta
            if used >= cap:
                open_runs.pop(0)
                _run_stakes[key] = open_runs
                _run_paid.pop(paid_key, None)
            else:
                _run_paid[paid_key] = used
                _run_stakes[key] = open_runs
        else:
            if partial or delta > cap:
                return "That score was not accepted."
            open_runs.pop(0)
            _run_stakes[key] = open_runs
    elif reason in _EXACT_EARNS:
        if delta != _EXACT_EARNS[reason]:
            return "That clear was not accepted."
    elif reason == "Floor refill":
        if delta != 40 or now - _refill_at.get(discord_id, 0) < 20 * 3600:
            return "Refill already used."
        if int(profile_row(discord_id).get("points") or 0) >= 20:
            return "You still have points."
        _refill_at[discord_id] = now
    elif reason in {"Slots win", "Tic Tac Toe win"}:
        return "This game now runs on the server. Reload the page."
    elif reason in _CUE_PAYS:
        if delta not in _CUE_PAYS[reason]:
            return "That score was not accepted."
        if any(r == reason and now - at < CUE_GAME_GAP for at, _d, r in history):
            return "That game was already paid."
    elif reason in _CLAIM_MAX:
        if delta > _CLAIM_MAX[reason]:
            return "That score was not accepted."
    else:
        return "That score was not accepted."
    history.append((now, delta, reason))
    _client_earns[discord_id] = history
    return None


@one_per_member("points")
async def http_points(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    kind = str(body.get("kind") or "")
    if kind not in {"earn", "spend", "refund"}:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    try:
        delta = int(body.get("delta"))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    if delta == 0:
        return web.json_response({"ok": False, "error": "Bad amount."}, status=400)
    if kind == "spend" and delta > 0:
        delta = -delta
    if kind != "spend" and delta < 0:
        return web.json_response({"ok": False, "error": "Bad amount."}, status=400)
    reason = " ".join(str(body.get("reason") or "Table").split())[:80] or "Table"
    # http_points runs one request per member at a time (@one_per_member), so this member's
    # allowance cannot change between the check and the payment.
    refused, balance = await off(settle_client_points, discord_id, kind, delta, reason)
    if refused:
        return web.json_response({"ok": False, "error": refused}, status=400)
    if kind in {"earn","spend"}:
        for game_id, needle in GAME_ROLE_REASONS.items():
            expected = "spend" if game_id in {"slots","roulette"} else "earn"
            if kind == expected and needle.lower() in reason.lower():
                await check_recorded_game_roles(discord_id, game_id)
                break
    weekly = int((await off(profile_row, discord_id)).get("weekly_points") or 0)
    return web.json_response({"ok": True, "points": balance, "weekly_points": weekly})


def settle_client_points(discord_id: str, kind: str, delta: int, reason: str) -> tuple[str | None, int]:
    """Check a browser point claim against the game's allowance, then pay it.

    Returns (error, balance). A refused payment gives the allowance back. Runs in a database
    thread; only this member's entries in the allowance tables are read or written."""
    paid_prefix = f"{discord_id}|"
    saved = {
        "earns": list(_client_earns.get(discord_id, [])),
        "slots": list(_slot_spends.get(discord_id, [])),
        "ttt": list(_ttt_spends.get(discord_id, [])),
        "refill": _refill_at.get(discord_id),
        "stakes": {f"{discord_id}|{name}": list(_run_stakes.get(f"{discord_id}|{name}", [])) for name in _STAKE_GAMES},
        "paid": {key: value for key, value in list(_run_paid.items()) if key.startswith(paid_prefix)},
        "exact": {f"{discord_id}|{name}": _exact_earn_at.get(f"{discord_id}|{name}") for name in _EXACT_EARNS},
    }
    run_game = (_stake_reason(reason) or (reason, False))[0] if kind == "earn" else ""
    refused = client_point_gate(discord_id, kind, delta, reason)
    if refused:
        return refused, 0

    def undo() -> None:
        _client_earns[discord_id] = saved["earns"]
        _slot_spends[discord_id] = saved["slots"]
        _ttt_spends[discord_id] = saved["ttt"]
        if saved["refill"] is None:
            _refill_at.pop(discord_id, None)
        else:
            _refill_at[discord_id] = saved["refill"]
        _run_stakes.update(saved["stakes"])
        for key in [key for key in list(_run_paid) if key.startswith(paid_prefix)]:
            _run_paid.pop(key, None)
        _run_paid.update(saved["paid"])
        for key, stamp in saved["exact"].items():
            if stamp is None:
                _exact_earn_at.pop(key, None)
            else:
                _exact_earn_at[key] = stamp

    reserved: tuple[float, int] | None = None
    if run_game in RUN_RATES:
        now = time.time()
        with day_lock(discord_id):   # a table may have paid this member since the gate looked
            if day_game_points(discord_id, now) + delta <= DAILY_GAME_CAP:
                reserved = (now, delta)
                _day_earns[discord_id].append(reserved)
        if reserved is None:
            undo()
            return day_limit_note(), 0
    try:
        balance = award(discord_id, delta, reason, kind)
    except Exception:
        undo()
        if reserved is not None:
            day_unreserve(_day_earns, discord_id, reserved)
        return "Not enough points.", 0
    if run_game in RUN_RATES:
        _problem, run = run_budget_problem(discord_id, run_game, 0, time.time())
        if run is not None:
            run["paid"] += delta
    return None, balance


@one_per_member("points")
async def http_run_start(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    game = str(body.get("game") or "")
    if game not in RUN_RATES and game not in BOARD_ONLY_RUNS:
        return web.json_response({"ok": False, "error": "Unknown game."}, status=400)
    start_run(discord_id, game)
    return web.json_response({"ok": True, "game": game})


# ---- Wallet app handoff ---------------------------------------------------------------
# Opening the site inside a wallet app (Phantom, Solflare, Backpack, OKX) sends the whole link
# through the wallet company's servers. The link carries this one-time code instead of the
# 7-day login: it works once, for ten minutes, and is useless after the wallet browser uses it.
HANDOFF_TTL = 600
_handoffs: dict[str, dict[str, Any]] = {}


def handoff_new(discord_id: str, stamp: str, digest: str, now: float | None = None) -> str:
    now = time.time() if now is None else now
    for code in [code for code, row in _handoffs.items() if now - row["at"] > HANDOFF_TTL]:
        _handoffs.pop(code, None)
    mine = [code for code, row in _handoffs.items() if row["d"] == discord_id]
    for code in mine[:-2]:   # keep at most three open codes per member
        _handoffs.pop(code, None)
    code = secrets.token_urlsafe(24)
    _handoffs[code] = {"d": discord_id, "t": stamp, "s": digest, "at": now}
    return code


def handoff_take(code: str, now: float | None = None) -> dict[str, Any] | None:
    now = time.time() if now is None else now
    row = _handoffs.pop(str(code or ""), None)
    if not row or now - row["at"] > HANDOFF_TTL:
        return None
    return row


async def http_handoff_new(request: web.Request) -> web.Response:
    body, problem = await _dg_signed(request)
    if problem is not None:
        return problem
    code = handoff_new(str(body.get("discord_id")), str(body.get("t")), str(body.get("s")))
    return web.json_response({"ok": True, "code": code, "ttl": HANDOFF_TTL})


async def http_handoff_take(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    row = handoff_take(str((body or {}).get("code") or "")) if isinstance(body, dict) else None
    if row is None or not await off(signature_ok, row["d"], row["t"], row["s"]):
        return web.json_response({"ok": False, "error": "That link was already used or has expired. Open the wallet again from the site."}, status=410)
    name = clean_name(str((await off(profile_row, row["d"])).get("username") or "")) or "collector"
    return web.json_response({"ok": True, "d": row["d"], "t": row["t"], "s": row["s"], "u": name})


# ---- Dump Guys: open multiplayer rooms -------------------------------------------------
# A host who leaves the room "open to everyone" re-announces it every few seconds; an entry that is
# not refreshed disappears by itself. Kept in memory only: it is a waiting list, not a record.
DG_ROOM_TTL = 40.0
DG_ROOM_MAX = 30
_dg_rooms: dict[str, dict] = {}
_DG_CODE = re.compile(r"^[A-Z0-9]{3,8}$")


def dg_room_set(host_id: str, code: str, players: int, name: str, is_open: bool, now: float | None = None) -> bool:
    """Announce (or withdraw) the room this member hosts. One room per member."""
    now = time.time() if now is None else now
    if not is_open:
        _dg_rooms.pop(host_id, None)
        return True
    code = str(code or "").strip().upper()
    if not _DG_CODE.match(code):
        return False
    clean = re.sub(r"[^\w .\-]", "", str(name or ""))[:14].strip() or "Player"
    _dg_rooms[host_id] = {"code": code, "players": max(1, min(DG_ROOM_MAX, int(players or 1))), "host": clean, "seen": now}
    return True


def dg_room_list(now: float | None = None) -> list[dict]:
    now = time.time() if now is None else now
    for key in [key for key, room in _dg_rooms.items() if now - room["seen"] > DG_ROOM_TTL]:
        _dg_rooms.pop(key, None)
    seen_codes: set[str] = set()
    rooms = []
    for room in sorted(_dg_rooms.values(), key=lambda room: -room["players"]):
        if room["code"] in seen_codes or room["players"] >= DG_ROOM_MAX:
            continue
        seen_codes.add(room["code"])
        rooms.append({"code": room["code"], "host": room["host"], "players": room["players"], "max": DG_ROOM_MAX})
    return rooms[:20]


async def _dg_signed(request: web.Request):
    try:
        body = await request.json()
    except Exception:
        return None, web.json_response({"ok": False, "error": "Bad request."}, status=400)
    if not isinstance(body, dict):
        return None, web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return None, web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    return body, None


async def http_dg_rooms_list(request: web.Request) -> web.Response:
    # Reading the list needs no verify link: an open room is an invitation to everyone, and a member
    # whose link has aged out must still be able to find a game. Announcing a room stays signed.
    return web.json_response({"ok": True, "rooms": dg_room_list()})


async def http_dg_rooms_set(request: web.Request) -> web.Response:
    body, problem = await _dg_signed(request)
    if problem is not None:
        return problem
    try:
        players = int(body.get("players") or 1)
    except (TypeError, ValueError):
        players = 1
    done = dg_room_set(str(body.get("discord_id")), str(body.get("code") or ""), players, await off(known_name, str(body.get("discord_id"))), body.get("open") is True)
    if not done:
        return web.json_response({"ok": False, "error": "That room code is not valid."}, status=400)
    return web.json_response({"ok": True})


async def http_points_adjust(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can adjust points."}, status=403)
    target = str(body.get("target") or "")
    if not target.isdigit():
        return web.json_response({"ok": False, "error": "That member is not a Discord account."}, status=400)
    try:
        delta = int(body.get("delta"))
    except (TypeError, ValueError):
        return web.json_response({"ok": False, "error": "Bad amount."}, status=400)
    if delta == 0 or abs(delta) > 100000:
        return web.json_response({"ok": False, "error": "Bad amount."}, status=400)
    reason = " ".join(str(body.get("reason") or "Staff adjustment").split())[:80] or "Staff adjustment"

    def adjust() -> tuple[str, int, int]:
        if delta < 0 and int(profile_row(target).get("points") or 0) + delta < 0:
            return "That would take the balance below zero.", 0, 0
        try:
            balance = award(target, delta, reason, "admin")
        except Exception:
            return "That account could not be updated.", 0, 0
        return "", balance, int(profile_row(target).get("weekly_points") or 0)

    # The balance is read, then changed: the member's own point claims wait meanwhile.
    async with member_locks.hold(f"points:{target}"):
        problem, balance, weekly = await off(adjust)
    if problem:
        return web.json_response({"ok": False, "error": problem}, status=400)
    return web.json_response({"ok": True, "points": balance, "weekly_points": weekly, "discord_id": target})


# Set on the table thread when the bot stops. After that no table moves again: what is still on one
# is written to open_stakes and refunded at the next start, so it must not be paid out here as well.
_tables_stopped = False


def tick_tables() -> None:
    if not _tables_stopped:
        rooms.tick()


def act_at_table(*args: Any) -> dict[str, Any]:
    if _tables_stopped:
        return {"ok": False, "error": "The bot is restarting. Your points are safe. Try again in a minute."}
    return rooms.act(*args)


def close_tables() -> None:
    """Cancel poker and blackjack hands in play and pay every points table out. Runs on the table
    thread like every other table action, so no hand can move while it is being paid out."""
    global _tables_stopped
    if _tables_stopped:
        return
    _tables_stopped = True
    for name, tables in (("poker", rooms.TABLES), ("blackjack", rooms.BJ_TABLES)):
        for table in list(tables.values()):
            try:
                table.close()
            except Exception as exc:
                print(f"{name} close: {exc}")


async def room_loop() -> None:
    if rooms is None:
        return
    while not _tables_stopped:
        try:
            await at_tables(tick_tables)   # a payout waits for the database, so never on the loop
        except Exception as exc:
            print(f"rooms: {exc}")
        await asyncio.sleep(0.25)


async def http_room(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    game = str(body.get("game") or "")
    action = str(body.get("action") or "state")
    if rooms is None:
        return web.json_response({"ok": False, "error": "Tables run on the website."}, status=404)
    if rooms.SETTLE is None:
        rooms.configure(award, poker_hand_reward, casino_award, blackjack_hand_reward, games_limit_left)
    stakes_points = action in NEW_STAKES.get(game, ()) and body.get("table") not in FREE_TABLES \
        and not (action == "open" and body.get("mode") == "chips")
    refused = tables_closed() if stakes_points else ""
    try:
        name = await off(known_name, discord_id)
        view = await at_tables(act_at_table, game, discord_id, name, "state" if refused else action, body)
        if refused:
            view = {**view, "ok": False, "error": refused}
    except Exception as exc:
        print(f"rooms: {exc}")
        return web.json_response({"ok": False, "error": "The table stalled."}, status=500)
    return web.json_response(view)


B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
AUDIENCE_EVM_RE = re.compile(r"0x[a-fA-F0-9]{40}")
AUDIENCE_SOL_RE = re.compile(r"(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])")
PENDING_DRAWS: dict[int, "PendingAudience"] = {}
DRAW_TOKEN = 0
EXPIRY_TASKS: set[asyncio.Task[None]] = set()


class PendingAudience:
    def __init__(
        self,
        draw_id: str,
        user_id: int,
        winner_name: str,
        stage_name: str,
        stage_id: int,
        drawn_by_id: int,
        audience_size: int,
        created_at: str,
        expires_at: float,
        token: int,
    ) -> None:
        self.draw_id = draw_id
        self.user_id = user_id
        self.winner_name = winner_name
        self.stage_name = stage_name
        self.stage_id = stage_id
        self.drawn_by_id = drawn_by_id
        self.audience_size = audience_size
        self.created_at = created_at
        self.expires_at = expires_at
        self.token = token
        self.solana = ""
        self.evm = ""
        self.submitted = False


def wallet_minutes() -> int:
    raw = os.environ.get("WALLET_TIMEOUT_MINUTES", "30").strip()
    try:
        minutes = int(raw)
    except ValueError:
        minutes = 30
    return max(5, min(minutes, 180))


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def stamp_of(value: Any) -> float:
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value or "")
    if not text:
        return 0
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return 0


def audience_solana(value: str) -> bool:
    if not 32 <= len(value) <= 44 or any(ch not in B58_ALPHABET for ch in value):
        return False
    number = 0
    for ch in value:
        number = number * 58 + B58_ALPHABET.index(ch)
    body = number.to_bytes((number.bit_length() + 7) // 8, "big") if number else b""
    padding = 0
    for ch in value:
        if ch == "1":
            padding += 1
        else:
            break
    return len(b"\x00" * padding + body) == 32


def parse_audience_wallets(text: str) -> tuple[str | None, str | None]:
    cleaned = "".join(ch for ch in text if ch.isprintable() or ch in "\n\t ")
    evm_match = AUDIENCE_EVM_RE.search(cleaned)
    evm = evm_match.group(0) if evm_match else None
    if evm_match:
        cleaned = cleaned[: evm_match.start()] + " " + cleaned[evm_match.end() :]
    solana = None
    for candidate in AUDIENCE_SOL_RE.findall(cleaned):
        if audience_solana(candidate):
            solana = candidate
            break
    return solana, evm


def draw_record(pending: PendingAudience, status: str) -> dict[str, Any]:
    return {
        "id": pending.draw_id,
        "winner_id": str(pending.user_id),
        "winner_name": pending.winner_name[:80],
        "stage_name": pending.stage_name[:80],
        "stage_id": str(pending.stage_id),
        "drawn_by_id": str(pending.drawn_by_id),
        "audience_size": int(pending.audience_size),
        "solana": pending.solana,
        "evm": pending.evm,
        "status": status,
        "created_at": pending.created_at,
        "expires_at": datetime.fromtimestamp(pending.expires_at, timezone.utc).isoformat(),
        "submitted_at": iso_now() if status == "submitted" else None,
    }


def store_audience_draw(row: dict[str, Any]) -> None:
    with MEM.lock:
        rows = MEM.data.setdefault("audience_draws", [])
        for index, existing in enumerate(rows):
            if existing.get("id") == row["id"]:
                rows[index] = {**existing, **row}
                break
        else:
            rows.insert(0, row)
        del rows[200:]
        MEM.save()
    sb_client = supabase()
    if sb_client is None:
        return
    try:
        sb_client.table("audience_draws").upsert(row, on_conflict="id").execute()
    except Exception as exc:
        print(f"audience draw store failed: {exc}")


async def keep_audience_draw(row: dict[str, Any]) -> None:
    await off(store_audience_draw, row)


def load_audience_draws() -> list[dict[str, Any]]:
    sb_client = supabase()
    if sb_client is not None:
        try:
            data = (
                sb_client.table("audience_draws")
                .select("id,winner_id,winner_name,stage_name,stage_id,drawn_by_id,audience_size,solana,evm,status,created_at,expires_at,submitted_at")
                .order("created_at", desc=True)
                .limit(200)
                .execute()
                .data
            )
            if isinstance(data, list):
                return data
        except Exception as exc:
            print(f"audience draw list failed: {exc}")
    return list(MEM.data.get("audience_draws") or [])


def is_stage_audience(state: discord.VoiceState, stage_id: int) -> bool:
    if state.channel is None or state.channel.id != stage_id:
        return False
    return bool(state.suppress)


def audience_ids(stage: discord.StageChannel) -> list[int]:
    me_id = stage.guild.me.id if stage.guild.me else None
    found: list[int] = []
    for user_id, state in stage.voice_states.items():
        if user_id == me_id:
            continue
        if is_stage_audience(state, stage.id):
            found.append(user_id)
    return found


def infer_stage(interaction: discord.Interaction) -> discord.StageChannel | str:
    guild = interaction.guild
    if guild is None:
        return "This command only works inside the server."
    actor = interaction.user
    if isinstance(actor, discord.Member):
        channel = actor.voice.channel if actor.voice else None
        if isinstance(channel, discord.StageChannel):
            return channel
    live = [channel for channel in guild.stage_channels if channel.instance is not None]
    if not live:
        live = [channel for channel in guild.stage_channels if audience_ids(channel)]
    if not live:
        return "No live stage found. Start the stage event, or join it, then run /audiencedraw again. You can also pass the stage channel."
    if len(live) == 1:
        return live[0]
    names = ", ".join(f"**{channel.name}**" for channel in live)
    return f"More than one stage is live ({names}). Pass the stage option, or join the right one and run it again."


async def pick_audience_winner(stage: discord.StageChannel, ids: list[int]) -> discord.Member | None:
    order = list(ids)
    random.shuffle(order)
    for user_id in order:
        person = stage.guild.get_member(user_id)
        if person is None:
            try:
                person = await stage.guild.fetch_member(user_id)
            except discord.HTTPException:
                continue
        if person.bot:
            continue
        return person
    return None


def audience_dm(stage_name: str, guild_name: str) -> str:
    minutes = wallet_minutes()
    return (
        f"You were drawn from the audience of **{stage_name}** in **{guild_name}**.\n\n"
        "Reply in this DM with both wallet addresses:\n"
        "1. Your Solana wallet\n"
        "2. Your EVM wallet (it starts with `0x`)\n\n"
        "One message is enough.\n\n"
        f"You have **{minutes} minutes**. Do not paste the wallets in the server."
    )


def schedule_audience_expiry(user_id: int, token: int, delay: float) -> None:
    async def run() -> None:
        await asyncio.sleep(max(0, delay))
        await expire_audience_draw(user_id, token)

    task = asyncio.create_task(run())
    EXPIRY_TASKS.add(task)
    task.add_done_callback(EXPIRY_TASKS.discard)


async def audience_admin_channel() -> discord.TextChannel | discord.Thread | None:
    if not ADMIN_CHANNEL_ID.isdigit():
        return None
    channel_id = int(ADMIN_CHANNEL_ID)
    channel = client.get_channel(channel_id)
    if channel is None:
        try:
            channel = await client.fetch_channel(channel_id)
        except discord.HTTPException:
            return None
    if isinstance(channel, (discord.TextChannel, discord.Thread)):
        return channel
    return None


async def post_audience_wallets(user: discord.abc.User, pending: PendingAudience) -> bool:
    channel = await audience_admin_channel()
    if channel is None:
        print(f"ADMIN_CHANNEL_ID is missing or not a text channel ({ADMIN_CHANNEL_ID or 'unset'})")
        return False
    stage = pending.stage_name.replace("`", "")
    title = "Audience draw wallets updated" if pending.submitted else "Audience draw wallets"
    embed = discord.Embed(title=title, color=0xFBF000)
    embed.add_field(name="Winner", value=f"<@{user.id}>\n`{user}`\n`{user.id}`", inline=False)
    embed.add_field(name="Solana", value=f"`{pending.solana}`", inline=False)
    embed.add_field(name="EVM", value=f"`{pending.evm}`", inline=False)
    embed.add_field(name="Stage", value=stage, inline=True)
    embed.add_field(name="Drawn by", value=f"<@{pending.drawn_by_id}>", inline=True)
    mentions = discord.AllowedMentions(users=True, roles=False, everyone=False)
    try:
        await channel.send(
            content=(
                f"{title} for <@{user.id}>\n"
                f"Solana: `{pending.solana}`\n"
                f"EVM: `{pending.evm}`\n"
                f"Stage: {stage}\n"
                f"Drawn by: <@{pending.drawn_by_id}>"
            ),
            embed=embed,
            allowed_mentions=mentions,
        )
    except discord.HTTPException:
        print(f"Could not post audience wallets for {user.id}")
        return False
    return True


async def expire_audience_draw(user_id: int, token: int) -> None:
    pending = PENDING_DRAWS.get(user_id)
    if pending is None or pending.token != token or pending.submitted:
        return
    PENDING_DRAWS.pop(user_id, None)
    await keep_audience_draw(draw_record(pending, "timeout"))
    channel = await audience_admin_channel()
    if channel is None:
        return
    try:
        await channel.send(
            f"Audience draw timed out. <@{user_id}> did not send both wallet addresses "
            f"within {wallet_minutes()} minutes. Stage: **{pending.stage_name}**.",
            allowed_mentions=discord.AllowedMentions(users=True, roles=False, everyone=False),
        )
    except discord.HTTPException:
        print(f"Could not post audience timeout for {user_id}")


async def run_audience_draw(interaction: discord.Interaction, stage: discord.StageChannel) -> None:
    global DRAW_TOKEN
    ids = audience_ids(stage)
    if not ids:
        await interaction.followup.send(
            f"**{stage.name}** has no audience to draw from. Speakers are excluded. Start the stage and wait until listeners have joined."
        )
        return
    winner = await pick_audience_winner(stage, ids)
    if winner is None:
        await interaction.followup.send(
            f"I could see {len(ids)} audience connection(s) in **{stage.name}**, but I couldn't resolve a real user to message."
        )
        return
    DRAW_TOKEN += 1
    minutes = wallet_minutes()
    pending = PendingAudience(
        draw_id=secrets.token_hex(16),
        user_id=winner.id,
        winner_name=winner.display_name,
        stage_name=stage.name,
        stage_id=stage.id,
        drawn_by_id=interaction.user.id,
        audience_size=len(ids),
        created_at=iso_now(),
        expires_at=time.time() + minutes * 60,
        token=DRAW_TOKEN,
    )
    PENDING_DRAWS[winner.id] = pending
    await keep_audience_draw(draw_record(pending, "pending"))
    schedule_audience_expiry(winner.id, pending.token, minutes * 60)
    guild_name = interaction.guild.name if interaction.guild else "the server"
    try:
        await winner.send(audience_dm(stage.name, guild_name))
    except discord.Forbidden:
        PENDING_DRAWS.pop(winner.id, None)
        await keep_audience_draw(draw_record(pending, "dm_closed"))
        await interaction.followup.send(
            f"Drew {winner.mention} (`{winner.id}`) from **{stage.name}**, but their DMs are closed.\n"
            "Ask them to allow DMs from server members, then draw again."
        )
        return
    except discord.HTTPException:
        PENDING_DRAWS.pop(winner.id, None)
        await interaction.followup.send(f"Drew {winner.mention} but Discord rejected the DM. Draw again in a moment.")
        return
    await interaction.followup.send(
        f"Audience draw in **{stage.name}** — {len(ids)} in the audience.\n"
        f"Winner: {winner.mention}\n"
        "I DMed them for a Solana wallet and an EVM wallet. Both addresses are saved for the staff deck."
    )


async def audience_on_dm(message: discord.Message) -> None:
    pending = PENDING_DRAWS.get(message.author.id)
    if pending is None:
        return
    if time.time() > pending.expires_at:
        PENDING_DRAWS.pop(message.author.id, None)
        await keep_audience_draw(draw_record(pending, "timeout"))
        await message.channel.send("That draw has expired. Ask a moderator to draw again.")
        return
    if not message.content.strip():
        await message.channel.send("Type both addresses as text. I can't read screenshots.")
        return
    solana, evm = parse_audience_wallets(message.content)
    if solana:
        pending.solana = solana
    if evm:
        pending.evm = evm
    if not pending.solana or not pending.evm:
        missing = []
        if not pending.solana:
            missing.append("a Solana address")
        if not pending.evm:
            missing.append("an EVM address starting with 0x")
        got = []
        if pending.solana:
            got.append(f"Solana `{pending.solana}`")
        if pending.evm:
            got.append(f"EVM `{pending.evm}`")
        saved = f" Saved so far: {', '.join(got)}." if got else ""
        await keep_audience_draw(draw_record(pending, "pending"))
        await message.channel.send("I still need " + " and ".join(missing) + "." + saved + "\nReply with the missing address.")
        return
    already = pending.submitted
    await keep_audience_draw(draw_record(pending, "submitted"))
    posted = await post_audience_wallets(message.author, pending)
    if not posted:
        await message.channel.send(
            "I read both addresses and saved them for staff, but I couldn't post them in the admin channel. "
            "A moderator can read them on the admin deck."
        )
        pending.submitted = True
        return
    pending.submitted = True
    lead = "Updated." if already else "Got them."
    await message.channel.send(
        f"{lead} I sent these to the team:\n"
        f"Solana: `{pending.solana}`\n"
        f"EVM: `{pending.evm}`\n"
        "If either one is wrong, reply again with both corrected addresses "
        f"before the {wallet_minutes()} minute window ends."
    )


async def resume_audience_draws() -> None:
    global DRAW_TOKEN
    now = time.time()
    for row in await off(load_audience_draws):
        if str(row.get("status") or "") != "pending":
            continue
        winner = str(row.get("winner_id") or "")
        if not winner.isdigit() or int(winner) in PENDING_DRAWS:
            continue
        expires = stamp_of(row.get("expires_at"))
        DRAW_TOKEN += 1
        pending = PendingAudience(
            draw_id=str(row.get("id") or secrets.token_hex(16)),
            user_id=int(winner),
            winner_name=str(row.get("winner_name") or ""),
            stage_name=str(row.get("stage_name") or ""),
            stage_id=int(row["stage_id"]) if str(row.get("stage_id") or "").isdigit() else 0,
            drawn_by_id=int(row["drawn_by_id"]) if str(row.get("drawn_by_id") or "").isdigit() else 0,
            audience_size=int(row.get("audience_size") or 0),
            created_at=str(row.get("created_at") or iso_now()),
            expires_at=expires or now,
            token=DRAW_TOKEN,
        )
        pending.solana = str(row.get("solana") or "")
        pending.evm = str(row.get("evm") or "")
        if expires and expires <= now:
            await keep_audience_draw(draw_record(pending, "timeout"))
            continue
        PENDING_DRAWS[pending.user_id] = pending
        schedule_audience_expiry(pending.user_id, pending.token, (expires - now) if expires else wallet_minutes() * 60)


ANALYTICS_RANGES = ("24h", "7d", "30d", "365d")
GAME_NAMES = (
    ("blackjack", "Blackjack"),
    ("poker", "Poker"),
    ("roulette", "Roulette"),
    ("slots", "Slots"),
    ("mint rush", "Mint Rush"),
    ("orbit", "Orbit Rush"),
    ("rariman", "Rariman"),
    ("volt dodge", "Volt Dodge"),
    ("the abyss", "The Abyss"),
    ("snakes", "Snakes"),
    ("klondike", "Klondike"),
    ("freecell", "FreeCell"),
    ("tripeaks", "TriPeaks"),
    ("tic tac toe", "Tic Tac Toe"),
    ("raffle", "Raffles"),
    ("stage", "Stage"),
    ("floor", "Floor"),
)


def analytics_edges(range_key: str, now: float) -> list[datetime]:
    clock = datetime.fromtimestamp(now, timezone.utc)
    if range_key == "24h":
        end = clock.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)
        return [end - timedelta(hours=24 - i) for i in range(25)]
    if range_key == "365d":
        month = clock.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        start_index = month.month - 1 - 11
        year = month.year + start_index // 12
        month_no = start_index % 12 + 1
        cursor = month.replace(year=year, month=month_no)
        edges = []
        for _ in range(13):
            edges.append(cursor)
            month_no += 1
            if month_no == 13:
                month_no = 1
                year += 1
            cursor = cursor.replace(year=year, month=month_no)
        return edges
    days = 7 if range_key == "7d" else 30
    end = clock.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
    return [end - timedelta(days=days - i) for i in range(days + 1)]


def analytics_label(range_key: str, start: datetime) -> str:
    if range_key == "24h":
        return start.strftime("%H:%M")
    if range_key == "365d":
        return start.strftime("%b %Y")
    return start.strftime("%d %b")


def game_name(reason: str) -> str:
    if "hex & match" in reason.lower(): return "Hex & Match"
    text = reason.lower()
    for needle, name in GAME_NAMES:
        if needle in text:
            return name
    return "Other"


def page_rows(client: Any, table: str, columns: str, since_iso: str | None = None) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    start = 0
    while start < 8000:
        try:
            query = client.table(table).select(columns)
            if since_iso:
                query = query.gte("created_at", since_iso)
            batch = query.range(start, start + 999).execute().data or []
        except Exception as exc:
            print(f"analytics: {table} {exc}")
            return out
        out.extend(batch)
        if len(batch) < 1000:
            return out
        start += 1000
    return out


def analytics_sources(since_iso: str) -> tuple[list[dict[str, Any]], ...]:
    client = supabase()
    if client is None:
        return (
            list(MEM.data.get("profiles", {}).values()),
            list(MEM.data.get("ledger", [])),
            list(MEM.data.get("tickets", [])),
            list(MEM.data.get("raffles", [])),
            list(MEM.data.get("audience_draws", [])),
            list(MEM.data.get("attendance", [])),
            list(MEM.data.get("feed", [])),
        )
    return (
        page_rows(client, "profiles", "discord_id,created_at,points,wallet_evm,wallet_sol,country,banned_until"),
        page_rows(client, "point_ledger", "discord_id,delta,kind,reason,created_at", since_iso),
        page_rows(client, "raffle_tickets", "raffle_id,discord_id"),
        page_rows(client, "raffles", "id,status,ends_at"),
        page_rows(client, "audience_draws", "id,status,created_at,audience_size", since_iso),
        page_rows(client, "stage_attendance", "event_id,discord_id,awarded"),
        page_rows(client, "feed_events", "kind,created_at", since_iso),
    )


def analytics_report(range_key: str) -> dict[str, Any]:
    key = range_key if range_key in ANALYTICS_RANGES else "7d"
    edges = analytics_edges(key, time.time())
    since = edges[0].timestamp()
    until = edges[-1].timestamp()
    profiles, ledger, tickets, raffles, draws, attendance, feed = analytics_sources(edges[0].isoformat())
    buckets: list[dict[str, Any]] = [
        {"at": int(edges[i].timestamp() * 1000), "label": analytics_label(key, edges[i]), "active": set(), "signups": 0, "earned": 0, "spent": 0}
        for i in range(len(edges) - 1)
    ]

    def slot(at: float) -> int:
        if at < since or at >= until:
            return -1
        for i in range(len(edges) - 1):
            if edges[i].timestamp() <= at < edges[i + 1].timestamp():
                return i
        return -1

    active: set[str] = set()
    signups = earned = spent = wallets = evm = sol = paused = 0
    seen_countries: set[str] = set()
    now = time.time()
    for row in profiles:
        discord_id = str(row.get("discord_id") or "")
        created = stamp_of(row.get("created_at"))
        index = slot(created) if created else -1
        if index >= 0:
            signups += 1
            buckets[index]["signups"] += 1
            if discord_id:
                buckets[index]["active"].add(discord_id)
                active.add(discord_id)
        has_evm = bool(str(row.get("wallet_evm") or "").strip())
        has_sol = bool(str(row.get("wallet_sol") or "").strip())
        if has_evm:
            evm += 1
        if has_sol:
            sol += 1
        if has_evm or has_sol:
            wallets += 1
        country = str(row.get("country") or "").strip()
        if country:
            seen_countries.add(country.lower())
        if stamp_of(row.get("banned_until")) > now:
            paused += 1
    games: dict[str, dict[str, int]] = {}
    for row in ledger:
        at = stamp_of(row.get("created_at") or row.get("at"))
        index = slot(at)
        if index < 0:
            continue
        discord_id = str(row.get("discord_id") or "")
        delta = int(row.get("delta") or 0)
        kind = str(row.get("kind") or "")
        if discord_id:
            buckets[index]["active"].add(discord_id)
            active.add(discord_id)
        if kind == "earn" and delta > 0:
            earned += delta
            buckets[index]["earned"] += delta
        elif kind == "spend" and delta < 0:
            spent += -delta
            buckets[index]["spent"] += -delta
        name = game_name(str(row.get("reason") or ""))
        stat = games.setdefault(name, {"plays": 0, "earned": 0, "spent": 0})
        stat["plays"] += 1
        if delta > 0:
            stat["earned"] += delta
        elif delta < 0:
            stat["spent"] += -delta
    draw_count = sum(1 for row in draws if since <= stamp_of(row.get("created_at")) < until)
    sales = gacha = 0
    for row in feed:
        at = stamp_of(row.get("created_at") or row.get("at"))
        if not (since <= at < until):
            continue
        kind = str(row.get("kind") or "")
        if kind == "sale":
            sales += 1
        elif kind == "gacha":
            gacha += 1
    game_rows = [
        {"name": name, "plays": stat["plays"], "earned": stat["earned"], "spent": stat["spent"]}
        for name, stat in games.items()
        if stat["plays"]
    ]
    game_rows.sort(key=lambda item: item["plays"], reverse=True)
    return {
        "ok": True,
        "range": key,
        "buckets": [
            {
                "at": bucket["at"],
                "label": bucket["label"],
                "active": len(bucket["active"]),
                "signups": bucket["signups"],
                "earned": bucket["earned"],
                "spent": bucket["spent"],
            }
            for bucket in buckets
        ],
        "active": len(active),
        "signups": signups,
        "earned": earned,
        "spent": spent,
        "net": earned - spent,
        "collectors": len(profiles),
        "wallets": wallets,
        "evm": evm,
        "sol": sol,
        "countries": len(seen_countries),
        "paused": paused,
        "tickets": len(tickets),
        "raffles_open": sum(1 for row in raffles if str(row.get("status") or "") == "open"),
        "draws": draw_count,
        "stage_claims": sum(1 for row in attendance if row.get("awarded") in {True, "true", 1}),
        "sales": sales,
        "gacha": gacha,
        "games": game_rows[:12],
    }


async def http_analytics(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can read analytics."}, status=403)
    return web.json_response(await off(analytics_report, str(body.get("range") or "7d")))


async def http_weekly_winners(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can read weekly winners."}, status=403)
    try:
        return web.json_response({"ok": True, "weeks": await off(weekly_winner_rows)})
    except Exception as exc:
        print(f"week winners: {exc}")
        return web.json_response({"ok": False, "error": "Weekly winners could not be read."}, status=500)


def public_audience_draw(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(row.get("id") or ""),
        "winner_id": str(row.get("winner_id") or ""),
        "winner_name": str(row.get("winner_name") or ""),
        "stage_name": str(row.get("stage_name") or ""),
        "drawn_by_id": str(row.get("drawn_by_id") or ""),
        "audience_size": int(row.get("audience_size") or 0),
        "solana": str(row.get("solana") or ""),
        "evm": str(row.get("evm") or ""),
        "status": str(row.get("status") or "pending"),
        "created_at": str(row.get("created_at") or ""),
        "submitted_at": str(row.get("submitted_at") or ""),
    }


async def http_audience_draws(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can read audience draws."}, status=403)
    return web.json_response({"ok": True, "draws": [public_audience_draw(row) for row in await off(load_audience_draws)]})


def _member_query(value: str) -> str:
    return re.sub(r"[^A-Za-z0-9 .-]", "", str(value or ""))[:32].strip()


def _public_member(row: dict[str, Any], roles: list[str]) -> dict[str, Any]:
    picture = str(row.get("avatar_url") or "")
    evm = str(row.get("wallet_evm") or "").strip()
    sol = str(row.get("wallet_sol") or "").strip()
    legacy = str(row.get("wallet") or "").strip()
    if legacy and not evm and legacy.lower().startswith("0x"):
        evm = legacy
    elif legacy and not sol and not legacy.lower().startswith("0x"):
        sol = legacy
    return {
        "discord_id": str(row.get("discord_id") or ""),
        "username": str(row.get("username") or "").strip() or "collector",
        "avatar_url": picture if picture.startswith("https://") else "",
        "country": str(row.get("country") or ""),
        "points": as_int(row.get("points")),
        "weekly_points": as_int(row.get("weekly_points")),
        "wallet_evm": evm,
        "wallet_sol": sol,
        "roles": [role for role in roles if role],
        "banned_until": int(stamp_of(row.get("banned_until")) * 1000) if stamp_of(row.get("banned_until")) > time.time() else 0,
    }


def member_page(page: int, size: int, role_id: str, query: str) -> dict[str, Any]:
    start = (page - 1) * size
    client_db = supabase()
    if client_db is None:
        rows = list(MEM.data.get("profiles", {}).values())
        if query:
            needle = query.lower()
            rows = [row for row in rows if needle in str(row.get("username") or "").lower() or needle in str(row.get("discord_id") or "")]
        rows.sort(key=lambda row: str(row.get("username") or "").lower())
        return {"total": len(rows), "members": [_public_member(row, []) for row in rows[start : start + size]]}
    if role_id:
        return _members_for_role(client_db, role_id, start, size, query)
    request = client_db.table("profiles").select(
        "discord_id,username,avatar_url,country,points,weekly_points,wallet,wallet_evm,wallet_sol,banned_until",
        count="exact",
    )
    if query:
        request = request.or_(f"username.ilike.%{query}%,discord_id.ilike.%{query}%")
    found = request.order("username").range(start, start + size - 1).execute()
    return _members_from_profiles(client_db, found.data or [], int(found.count or 0))


def _members_for_role(client_db: Any, role_id: str, start: int, size: int, query: str) -> dict[str, Any]:
    counted = (
        client_db.table("user_roles")
        .select("discord_id", count="exact")
        .eq("role_id", role_id)
        .eq("granted", True)
        .limit(1)
        .execute()
    )
    total = int(counted.count or 0)
    if not total:
        return {"total": 0, "members": []}
    grant_rows = (
        client_db.table("user_roles")
        .select("discord_id")
        .eq("role_id", role_id)
        .eq("granted", True)
        .range(start, start + size - 1)
        .execute()
        .data
        or []
    )
    ids = [str(row.get("discord_id")) for row in grant_rows if str(row.get("discord_id") or "").isdigit()]
    if not ids:
        return {"total": total, "members": []}
    request = client_db.table("profiles").select(
        "discord_id,username,avatar_url,country,points,weekly_points,wallet,wallet_evm,wallet_sol,banned_until",
    ).in_("discord_id", ids)
    if query:
        request = request.or_(f"username.ilike.%{query}%,discord_id.ilike.%{query}%")
    found = {str(row.get("discord_id")): row for row in (request.execute().data or [])}
    rows = [found[discord_id] for discord_id in ids if discord_id in found]
    return _members_from_profiles(client_db, rows, total if not query else len(rows))


def _members_from_profiles(client_db: Any, rows: list[dict[str, Any]], total: int) -> dict[str, Any]:
    ids = [str(row.get("discord_id")) for row in rows if str(row.get("discord_id") or "").isdigit()]
    grants: dict[str, list[str]] = {}
    if ids:
        try:
            role_rows = (
                client_db.table("user_roles")
                .select("discord_id,role_id")
                .in_("discord_id", ids)
                .eq("granted", True)
                .execute()
                .data
                or []
            )
        except Exception as exc:
            print(f"members roles: {exc}")
            role_rows = []
        for row in role_rows:
            grants.setdefault(str(row.get("discord_id")), []).append(str(row.get("role_id") or ""))
    return {"total": total, "members": [_public_member(row, grants.get(str(row.get("discord_id")), [])) for row in rows]}


def role_census(role_ids: list[str]) -> dict[str, Any]:
    client_db = supabase()
    counts: dict[str, int] = {}
    samples: dict[str, list[str]] = {}
    if client_db is None:
        return {"counts": {role_id: 0 for role_id in role_ids}, "people": {role_id: [] for role_id in role_ids}}
    for role_id in role_ids:
        counted = (
            client_db.table("user_roles")
            .select("discord_id", count="exact")
            .eq("role_id", role_id)
            .eq("granted", True)
            .limit(1)
            .execute()
        )
        counts[role_id] = int(counted.count or 0)
        sample = (
            client_db.table("user_roles")
            .select("discord_id")
            .eq("role_id", role_id)
            .eq("granted", True)
            .limit(6)
            .execute()
            .data
            or []
        )
        samples[role_id] = [str(row.get("discord_id")) for row in sample if str(row.get("discord_id") or "").isdigit()]
    wanted = list(dict.fromkeys(discord_id for ids in samples.values() for discord_id in ids))[:80]
    profiles: dict[str, dict[str, Any]] = {}
    if wanted:
        rows = (
            client_db.table("profiles")
            .select("discord_id,username,avatar_url")
            .in_("discord_id", wanted)
            .execute()
            .data
            or []
        )
        profiles = {str(row.get("discord_id")): row for row in rows}
    people: dict[str, list[dict[str, str]]] = {}
    for role_id, ids in samples.items():
        faces = []
        for discord_id in ids:
            row = profiles.get(discord_id) or {}
            picture = str(row.get("avatar_url") or "")
            faces.append({
                "discord_id": discord_id,
                "username": str(row.get("username") or "").strip() or "collector",
                "avatar_url": picture if picture.startswith("https://") else "",
            })
        people[role_id] = faces
    return {"counts": counts, "people": people}


async def http_members(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can read the member list."}, status=403)
    try:
        page = max(1, int(body.get("page") or 1))
    except (TypeError, ValueError):
        page = 1
    try:
        size = int(body.get("size") or 10)
    except (TypeError, ValueError):
        size = 10
    if size not in {10, 25, 100}:
        size = 10
    role_id = re.sub(r"[^A-Za-z0-9_-]", "", str(body.get("role") or ""))[:64]
    try:
        result = await off(member_page, page, size, role_id, _member_query(str(body.get("q") or "")))
    except Exception as exc:
        print(f"members: {exc}")
        return web.json_response({"ok": False, "error": "The member list could not be read."}, status=500)
    return web.json_response({"ok": True, "page": page, "size": size, **result})


async def http_role_census(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can read role holders."}, status=403)
    raw = body.get("roles") if isinstance(body.get("roles"), list) else []
    role_ids = []
    for item in raw[:40]:
        role_id = re.sub(r"[^A-Za-z0-9_-]", "", str(item or ""))[:64]
        if role_id and role_id not in role_ids:
            role_ids.append(role_id)
    try:
        result = await off(role_census, role_ids)
    except Exception as exc:
        print(f"role census: {exc}")
        return web.json_response({"ok": False, "error": "Role holders could not be read."}, status=500)
    return web.json_response({"ok": True, **result})


_ip_seen: dict[str, list[str]] = {}
_ip_recent: dict[str, float] = {}
_ip_allow: set[str] = set()
_banned_done: set[str] = set()
_staff_cache: dict[str, tuple[float, bool]] = {}
_ip_table_ready = True


def public_ip(value: str) -> str:
    for part in str(value or "").split(","):
        text = part.strip().split("%", 1)[0].strip("[]")
        if not text:
            continue
        try:
            parsed = ipaddress.ip_address(text)
        except ValueError:
            continue
        if parsed.is_private or parsed.is_loopback or parsed.is_link_local or parsed.is_reserved or parsed.is_multicast or parsed.is_unspecified:
            continue
        return str(parsed)
    return ""


_aws_nets: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []


def load_aws_ranges() -> None:
    global _aws_nets
    try:
        with urllib.request.urlopen("https://ip-ranges.amazonaws.com/ip-ranges.json", timeout=8) as res:
            data = json.loads(res.read().decode())
        nets = []
        for row in data.get("prefixes") or []:
            try:
                nets.append(ipaddress.ip_network(str(row.get("ip_prefix") or "")))
            except ValueError:
                continue
        _aws_nets = nets
        print(f"aws ranges {len(nets)}")
    except Exception as exc:
        print(f"aws ranges unavailable: {exc}")


def is_hosting(ip: str) -> bool:
    try:
        parsed = ipaddress.ip_address(ip)
    except ValueError:
        return True
    return any(parsed in net for net in _aws_nets)


def one_public_ip(value: str) -> str:
    text = str(value or "").strip().split("%", 1)[0].strip("[]")
    if not text:
        return ""
    try:
        parsed = ipaddress.ip_address(text)
    except ValueError:
        return ""
    if parsed.is_private or parsed.is_loopback or parsed.is_link_local or parsed.is_reserved or parsed.is_multicast or parsed.is_unspecified:
        return ""
    return str(parsed)


def forwarded_client_ip(request: web.Request) -> str:
    for part in str(request.headers.get("X-RD-Client-IP", "")).split(","):
        ip = one_public_ip(part)
        if ip and not is_hosting(ip):
            return ip
    return ""


def peer_ip(request: web.Request) -> str:
    """The address that connected to Heroku. Heroku's router appends it last."""
    parts = [part.strip() for part in str(request.headers.get("X-Forwarded-For", "")).split(",") if part.strip()]
    return one_public_ip(parts[-1] if parts else (request.remote or ""))


def request_ip(request: web.Request) -> str:
    """The visitor's address, from a source the caller cannot choose.

    X-RD-Client-IP is believed only from the website proxy: a caller with the
    API token, or, until BOT_REQUIRE_TOKEN is on, a cloud address such as the
    website's own servers. Anyone calling the bot from home is logged at the
    address they connected from, whatever header they send.
    """
    if authorized(request):
        return forwarded_client_ip(request)
    if REQUIRE_TOKEN:
        return ""
    peer = peer_ip(request)
    if not peer or not _aws_nets:
        return ""
    if is_hosting(peer):
        return forwarded_client_ip(request)
    return peer


def forget_hosting_visits() -> None:
    client = supabase()
    if client is None or not _aws_nets:
        return
    try:
        rows = client.table("ip_visits").select("id,ip").limit(1000).execute().data or []
    except Exception as exc:
        print(f"hosting visit read: {exc}")
        return
    bad = [row.get("id") for row in rows if is_hosting(str(row.get("ip") or ""))]
    if not bad:
        return
    try:
        client.table("ip_visits").delete().in_("id", bad).execute()
        print(f"removed {len(bad)} hosting addresses")
    except Exception as exc:
        print(f"hosting visit delete: {exc}")


async def staff_cached(discord_id: str) -> bool:
    return await member_is_staff(discord_id)


async def release_automatic_pause(discord_id: str) -> None:
    """Open a staff account the duplicate-IP rule paused. A deliberate staff pause stays."""
    if not str(discord_id).isdigit():
        return
    _ip_allow.add(discord_id)
    _banned_done.discard(discord_id)
    await off(open_automatic_pause, discord_id)


def open_automatic_pause(discord_id: str) -> None:
    client = supabase()
    if client is None:
        row = MEM.data.get("profiles", {}).get(discord_id)
        if isinstance(row, dict):
            row["banned_until"] = None
        return
    try:
        found = client.table("bans").select("reason").eq("discord_id", discord_id).limit(1).execute().data or []
    except Exception as exc:
        print(f"staff pause read: {exc}")
        return
    if not found or not str(found[0].get("reason") or "").startswith("Duplicate IP"):
        return
    try:
        lift_pause(client, discord_id)
        print(f"opened staff account {discord_id}")
    except Exception as exc:
        print(f"staff pause release: {exc}")


def _remember_ip(ip: str, discord_id: str) -> list[str]:
    seen = _ip_seen.pop(ip, [])     # re-insert, so the oldest-seen addresses are dropped first
    _ip_seen[ip] = seen
    if discord_id not in seen:
        seen.append(discord_id)
    bound_cache(_ip_seen)
    return seen


async def ban_duplicate(discord_id: str, ip: str) -> None:
    if discord_id in _ip_allow or discord_id in _banned_done or await staff_cached(discord_id):
        return
    until = (datetime.now(timezone.utc) + timedelta(days=3650)).isoformat()
    reason = f"Duplicate IP {ip}"
    client = supabase()
    if client is None:
        row = MEM.profile(discord_id)
        row["banned_until"] = time.time() + 3650 * 86400
        _banned_done.add(discord_id)
        await strip_catalog_roles(discord_id)
        return

    def pause() -> None:
        client.table("profiles").upsert({"discord_id": discord_id}, on_conflict="discord_id").execute()
        client.table("profiles").update({"banned_until": until}).eq("discord_id", discord_id).execute()
        client.table("bans").upsert({"discord_id": discord_id, "until": until, "reason": reason}, on_conflict="discord_id").execute()
        drop_open_tickets(discord_id)

    try:
        await off(pause)
        await strip_catalog_roles(discord_id)
        print(f"duplicate ip ban {discord_id} {ip}")
        _banned_done.add(discord_id)
    except Exception as exc:
        print(f"duplicate ip ban failed: {exc}")


def log_visit(client: Any, discord_id: str, ip: str) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Save one visit. Returns the accounts seen at this address, and the accounts allowed to share one."""
    client.table("ip_visits").insert({"discord_id": discord_id, "ip": ip}).execute()
    rows = client.table("ip_visits").select("discord_id,seen_at").eq("ip", ip).order("seen_at").limit(40).execute().data or []
    allowed = client.table("ip_allows").select("discord_id").limit(500).execute().data or []
    return rows, allowed


async def note_visit(discord_id: str, ip: str) -> None:
    global _ip_table_ready
    if not discord_id.isdigit() or not ip or discord_id in _ip_allow:
        return
    now = time.time()
    key = f"{discord_id}|{ip}"
    fresh = now - _ip_recent.get(key, 0) >= 600
    seen = _remember_ip(ip, discord_id)
    if fresh:
        _ip_recent.pop(key, None)
        _ip_recent[key] = now
        bound_cache(_ip_recent)
        client = supabase()
        if client is not None and _ip_table_ready:
            try:
                rows, allowed = await off(log_visit, client, discord_id, ip)
                for row in allowed:
                    who = str(row.get("discord_id") or "")
                    if who:
                        _ip_allow.add(who)
                ordered: list[str] = []
                for row in rows:
                    who = str(row.get("discord_id") or "")
                    if who and who not in ordered:
                        ordered.append(who)
                if ordered:
                    _ip_seen[ip] = ordered
                    seen = ordered
            except Exception as exc:
                _ip_table_ready = False
                print(f"ip log unavailable, run deploy/supabase/ip-log.sql: {exc}")
    if len(seen) < 2 or len(seen) > 6:
        return
    if not DUPLICATE_IP_PAUSE:
        note = f"{ip}|{','.join(seen)}"
        if note not in _dup_logged:
            if len(_dup_logged) >= CACHE_LIMIT:
                _dup_logged.clear()     # only stops repeat log lines; forgetting just logs again
            _dup_logged.add(note)
            print(f"shared address {ip}: {', '.join(seen)} (not paused; review in the IP log)")
        return
    for who in seen[1:]:
        await ban_duplicate(who, ip)


@web.middleware
async def token_mw(request: web.Request, handler):
    if REQUIRE_TOKEN and request.path.startswith("/v1/") and not authorized(request):
        return web.json_response({"ok": False, "error": "unauthorized"}, status=401)
    return await handler(request)


_buckets: dict[str, tuple[float, float]] = {}
_member_buckets: dict[str, tuple[float, float]] = {}
RATE_PER_SECOND = 8.0
RATE_BURST = 40.0


def _take(buckets: dict[str, tuple[float, float]], key: str, now: float) -> bool:
    """One request from `key`'s token bucket. False when it is empty."""
    level, last = buckets.pop(key, (RATE_BURST, now))
    level = min(RATE_BURST, level + (now - last) * RATE_PER_SECOND)
    allowed = level >= 1
    buckets[key] = (level - 1 if allowed else level, now)   # most recent last, so trimming drops idle keys
    bound_cache(buckets)
    return allowed


def signed_member(body: Any) -> str:
    """The Discord ID a request is signed for, or "". Only the HMAC is checked (no database call):
    enough to know whose link it is, so nobody can use up another member's allowance."""
    if not isinstance(body, dict) or not VERIFY_SECRET:
        return ""
    discord_id, stamp, digest = str(body.get("discord_id") or ""), str(body.get("t") or ""), str(body.get("s") or "")
    if not discord_id.isdigit() or not stamp.isdigit() or abs(time.time() - int(stamp)) > LOGIN_MAX_AGE:
        return ""
    expected = hmac.new(VERIFY_SECRET.encode(), f"{discord_id}.{stamp}".encode(), hashlib.sha256).hexdigest()
    return discord_id if hmac.compare_digest(expected, digest) else ""


@web.middleware
async def rate_mw(request: web.Request, handler):
    """Each visitor address and each signed-in member gets a steady 8 requests a second (40 in a
    burst), so one flood can no longer tie up the bot for everyone else, and a member cannot get
    around the limit by switching addresses."""
    if not request.path.startswith("/v1/"):
        return await handler(request)
    # Key on the visitor, never on the website's own servers (that would throttle everyone together).
    forwarded = str(request.headers.get("X-RD-Client-IP", "")).split(",")[0].strip()[:64]
    who = request_ip(request) or (f"fwd:{forwarded}" if forwarded else "") or peer_ip(request) or "?"
    now = time.monotonic()
    slow = web.json_response({"ok": False, "error": "Slow down a moment."}, status=429)
    if not _take(_buckets, who, now):
        return slow
    if request.method == "POST" and request.can_read_body:
        try:
            body = await request.json()   # aiohttp keeps the body, so the handler can read it again
        except Exception:
            body = None
        member = signed_member(body)
        if member and not _take(_member_buckets, member, now):
            return slow
    return await handler(request)


@web.middleware
async def visit_mw(request: web.Request, handler):
    response = await handler(request)
    if request.method == "POST" and request.path.startswith("/v1/"):
        try:
            body = await request.json()
        except Exception:
            body = None
        if isinstance(body, dict):
            discord_id = str(body.get("discord_id") or "")
            if discord_id.isdigit() and await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
                try:
                    await note_visit(discord_id, request_ip(request))
                except Exception as exc:
                    print(f"ip visit: {exc}")
    return response


async def http_ip_log(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can read addresses."}, status=403)
    try:
        page = max(1, int(body.get("page") or 1))
    except (TypeError, ValueError):
        page = 1
    client = supabase()
    payload, status = await off(ip_log_page, client, str(body.get("view") or ""), page)
    return web.json_response(payload, status=status)


def ip_log_page(client: Any, view: str, page: int) -> tuple[dict[str, Any], int]:
    """One page of the visit log, or of paused accounts, for the staff IP log."""
    size = 10
    if client is None or not _ip_table_ready:
        return {"ok": True, "total": 0, "page": page, "rows": []}, 200
    if view == "visits":
        start = (page - 1) * size
        try:
            found = (
                client.table("ip_visits")
                .select("id,discord_id,ip,seen_at", count="exact")
                .order("seen_at", desc=True)
                .range(start, start + size - 1)
                .execute()
            )
        except Exception as exc:
            print(f"visit log: {exc}")
            return {"ok": False, "error": "Visits could not be read."}, 500
        raw = found.data or []
        ids = list({str(row.get("discord_id") or "") for row in raw if row.get("discord_id")})
        names: dict[str, dict[str, Any]] = {}
        if ids:
            try:
                profiles = client.table("profiles").select("discord_id,username,avatar_url,country,banned_until").in_("discord_id", ids).execute().data or []
                names = {str(row.get("discord_id") or ""): row for row in profiles}
            except Exception as exc:
                print(f"visit names: {exc}")
        rows = []
        for row in raw:
            who = str(row.get("discord_id") or "")
            profile = names.get(who, {})
            picture = str(profile.get("avatar_url") or "")
            rows.append(
                {
                    "id": row.get("id"),
                    "discord_id": who,
                    "username": str(profile.get("username") or ""),
                    "avatar_url": picture if picture.startswith("https://") else "",
                    "country": str(profile.get("country") or ""),
                    "ip": str(row.get("ip") or ""),
                    "at": str(row.get("seen_at") or ""),
                    "banned": stamp_of(profile.get("banned_until")) > time.time(),
                }
            )
        return {"ok": True, "total": int(found.count or 0), "page": page, "rows": rows}, 200
    try:
        found = client.table("profiles").select("discord_id,username,avatar_url,country,banned_until").not_.is_("banned_until", "null").limit(500).execute().data or []
    except Exception as exc:
        print(f"ip log read: {exc}")
        return {"ok": False, "error": "Paused accounts could not be read."}, 500
    now = time.time()
    live = [row for row in found if stamp_of(row.get("banned_until")) > now]
    live.sort(key=lambda row: str(row.get("username") or "").lower())
    total = len(live)
    window = live[(page - 1) * size : page * size]
    ids = [str(row.get("discord_id") or "") for row in window if row.get("discord_id")]
    reasons: dict[str, str] = {}
    latest: dict[str, str] = {}
    if ids:
        try:
            ban_rows = client.table("bans").select("discord_id,reason").in_("discord_id", ids).execute().data or []
            for row in ban_rows:
                reasons[str(row.get("discord_id") or "")] = str(row.get("reason") or "")
        except Exception as exc:
            print(f"ban reasons: {exc}")
        try:
            visits = client.table("ip_visits").select("discord_id,ip,seen_at").in_("discord_id", ids).order("seen_at", desc=True).limit(200).execute().data or []
            for row in visits:
                who = str(row.get("discord_id") or "")
                if who and who not in latest:
                    latest[who] = str(row.get("ip") or "")
        except Exception as exc:
            print(f"ban addresses: {exc}")
    rows = []
    for row in window:
        who = str(row.get("discord_id") or "")
        picture = str(row.get("avatar_url") or "")
        reason = reasons.get(who) or "Paused"
        ip = latest.get(who) or ""
        if not ip and reason.startswith("Duplicate IP "):
            ip = reason.removeprefix("Duplicate IP ").strip()
        rows.append(
            {
                "discord_id": who,
                "username": str(row.get("username") or ""),
                "avatar_url": picture if picture.startswith("https://") else "",
                "country": str(row.get("country") or ""),
                "ip": ip,
                "reason": reason,
                "until": int(stamp_of(row.get("banned_until")) * 1000),
                "banned": True,
            }
        )
    return {"ok": True, "total": total, "page": page, "rows": rows}, 200


async def http_ban_set(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can pause an account."}, status=403)
    target = str(body.get("target") or "")
    if not target.isdigit():
        return web.json_response({"ok": False, "error": "That member is not a Discord account."}, status=400)
    if target == discord_id or await member_is_staff(target):
        return web.json_response({"ok": False, "error": "Staff accounts stay open."}, status=403)
    try:
        days = int(body.get("days") or 0)
    except (TypeError, ValueError):
        days = 0
    if days not in {1, 10, 30, 90, 365}:
        return web.json_response({"ok": False, "error": "Pick 1 day, 10 days, 30 days, 3 months, or 1 year."}, status=400)
    until = (datetime.now(timezone.utc) + timedelta(days=days)).isoformat()
    client = supabase()
    if client is None:
        return web.json_response({"ok": False, "error": "Supabase is not configured."}, status=400)
    def pause() -> None:
        client.table("profiles").update({"banned_until": until}).eq("discord_id", target).execute()
        client.table("bans").upsert({"discord_id": target, "until": until, "reason": "Staff pause"}, on_conflict="discord_id").execute()
        drop_open_tickets(target)

    try:
        await off(pause)
        _banned_done.add(target)
    except Exception as exc:
        print(f"staff ban: {exc}")
        return web.json_response({"ok": False, "error": "The account could not be paused."}, status=500)
    return web.json_response({"ok": True})


def lift_pause(client: Any, target: str) -> None:
    client.table("profiles").update({"banned_until": None}).eq("discord_id", target).execute()
    client.table("bans").delete().eq("discord_id", target).execute()
    client.table("ip_allows").upsert({"discord_id": target}, on_conflict="discord_id").execute()


async def http_ban_lift(request: web.Request) -> web.Response:
    try:
        body = await request.json()
    except Exception:
        return web.json_response({"ok": False, "error": "Bad request."}, status=400)
    discord_id = str(body.get("discord_id") or "")
    if not await off(signature_ok, discord_id, str(body.get("t") or ""), str(body.get("s") or "")):
        return web.json_response({"ok": False, "error": "That verify link expired. Run /verify again."}, status=401)
    if not await staff_request(discord_id, body):
        return web.json_response({"ok": False, "error": "Only staff can lift a pause."}, status=403)
    target = str(body.get("target") or "")
    if not target.isdigit():
        return web.json_response({"ok": False, "error": "That member is not a Discord account."}, status=400)
    _ip_allow.add(target)
    _banned_done.discard(target)
    client = supabase()
    if client is not None:
        try:
            await off(lift_pause, client, target)
        except Exception as exc:
            print(f"ban lift: {exc}")
            return web.json_response({"ok": False, "error": "The pause could not be lifted. Run the IP log SQL."}, status=500)
    else:
        row = MEM.data["profiles"].get(target)
        if isinstance(row, dict):
            row["banned_until"] = None
    return web.json_response({"ok": True})


# ---- Points held at the tables survive restarts --------------------------------------
# Table chips and open bets live in memory. A copy of what each member has at stake is kept in
# the open_stakes table (deploy/supabase/open-stakes.sql). On start, refund_open_stakes() gives it
# all back and clears it in one transaction, so a restart, deploy or crash never eats points.
_stakes_written: dict[tuple[str, str], int] = {}
_stakes_ready = False
# While stakes cannot be saved, a restart would lose them, so the tables take no new ones.
# Hands already running can finish, and anyone can leave with their chips.
STAKES_GRACE = 30       # seconds of failed saves before the tables close: a short blip is not worth it
NEW_STAKES = {"poker": {"open", "sit", "rebuy"}, "blackjack": {"open", "sit", "rebuy"}, "roulette": {"bet", "repeat"}}
FREE_TABLES = {"droids", "solo"}   # private tables against the house's bots or dealer: no points are held there
_tables_closed = False
_stakes_failing_since = 0.0
_stakes_error = ""
_staff_told_closed = False


def tables_closed() -> str:
    """Why the tables take no new stakes, or "" when they are open."""
    return "The tables are closed for now: points at the table cannot be protected. Try again in a few minutes." if _tables_closed or _tables_stopped else ""


def stakes_saved() -> None:
    global _tables_closed, _stakes_failing_since, _stakes_error
    _tables_closed, _stakes_failing_since, _stakes_error = False, 0.0, ""


def stakes_failed(exc: BaseException, grace: float = STAKES_GRACE) -> None:
    global _tables_closed, _stakes_failing_since, _stakes_error
    now = time.time()
    if not _stakes_failing_since:
        _stakes_failing_since = now
    if str(exc) != _stakes_error:
        print(f"open stakes: {exc}")
    _stakes_error = str(exc) or type(exc).__name__
    if now - _stakes_failing_since >= grace:
        _tables_closed = True


async def tell_staff_about_tables() -> None:
    """One message in the admin channel when the tables close, and one when they open again."""
    global _staff_told_closed
    if _tables_closed == _staff_told_closed or not client.is_ready():
        return
    closed = _tables_closed
    _staff_told_closed = closed      # one attempt per change: a broken channel must not repeat every second
    note = (
        "⚠️ Poker, blackjack, roulette and the card table are closed to new bets. Points at the tables cannot be saved, so a restart would lose them.\n"
        "Check that `deploy/supabase/open-stakes.sql` has been run in Supabase. The tables open again by themselves within a minute of it working."
        if closed
        else "✅ The tables are open again. Points at the tables are being saved."
    )
    try:
        channel = await audience_admin_channel()
        if channel is None:
            print("ADMIN_CHANNEL_ID is missing or not readable, so staff were not told: " + note)
            return
        await channel.send(note)
    except Exception as exc:
        print(f"tables notice: {exc}")


def with_card_tables(table_stakes: dict[tuple[str, str], int]) -> dict[tuple[str, str], int]:
    import house_games

    out = dict(table_stakes)
    for key, amount in house_games.held().items():
        out[key] = out.get(key, 0) + amount
    return out


def tables_holding() -> dict[tuple[str, str], int]:
    return with_card_tables(rooms.held() if rooms is not None else {})


async def stakes_now() -> dict[tuple[str, str], int]:
    """tables_holding() for the running bot: poker, blackjack and roulette state is read on the
    table thread, and the card tables on the loop, which is where each of them changes."""
    return with_card_tables(await at_tables(rooms.held) if rooms is not None else {})


def write_stakes(now: dict[tuple[str, str], int], before: dict[tuple[str, str], int]) -> None:
    client = supabase()
    if client is None:
        return
    gone = [key for key in before if key not in now]
    changed = [{"discord_id": pid, "game": game, "amount": amount} for (pid, game), amount in now.items() if before.get((pid, game)) != amount]
    if changed:
        client.table("open_stakes").upsert(changed, on_conflict="discord_id,game").execute()
    for pid, game in gone:
        client.table("open_stakes").delete().eq("discord_id", pid).eq("game", game).execute()


def refund_left_stakes() -> int:
    client = supabase()
    if client is None:
        return 0
    return int(client.rpc("refund_open_stakes", {}).execute().data or 0)


async def keep_stakes() -> None:
    retry_at = time.time() + 60
    while True:
        await asyncio.sleep(1)
        if _stakes_ready or time.time() >= retry_at:
            retry_at = time.time() + 60
            await save_stakes_once()
        await tell_staff_about_tables()


async def save_stakes_once() -> None:
    global _stakes_written, _stakes_ready
    try:
        if not _stakes_ready:
            # The start-up refund failed (database briefly away?). Nothing new has been written,
            # so retrying only ever refunds rows left from before the restart.
            await off(refund_left_stakes)
            _stakes_ready = True
        now = await stakes_now()
        if now != _stakes_written:
            await off(write_stakes, now, dict(_stakes_written))
            _stakes_written = now
            stakes_saved()
        elif not _stakes_failing_since:
            return
        else:
            # Nothing to write, but saving was broken: prove the table answers before opening again.
            await off(check_stakes_table)
            stakes_saved()
    except Exception as exc:
        stakes_failed(exc)


def check_stakes_table() -> None:
    client = supabase()
    if client is not None:
        client.table("open_stakes").select("discord_id").limit(1).execute()


async def flush_stakes() -> None:
    """Last write before Heroku stops the bot (it sends SIGTERM and waits up to 30 seconds)."""
    global _stakes_written
    if not _stakes_ready:
        return
    try:
        now = await stakes_now()
        await off(write_stakes, now, dict(_stakes_written))
        _stakes_written = now
    except Exception as exc:
        print(f"open stakes flush: {exc}")


async def start_http() -> None:
    app = web.Application(client_max_size=16_384, middlewares=[token_mw, rate_mw, visit_mw])
    app.router.add_get("/health", health)
    app.router.add_get("/v1/leaderboard", http_leaderboard)
    app.router.add_post("/v1/leaderboard/roll", http_leaderboard_roll)
    app.router.add_get("/v1/roles", http_roles_list)
    app.router.add_post("/v1/join", http_join)
    app.router.add_post("/v1/access", http_access)
    app.router.add_post("/v1/avatar", http_avatar)
    app.router.add_post("/v1/roles/save", http_roles_save)
    app.router.add_post("/v1/roles/delete", http_roles_delete)
    app.router.add_post("/v1/roles/check", http_roles_check)
    app.router.add_post("/v1/raffles/open", http_raffle_open)
    app.router.add_get("/v1/raffles", http_raffles_list)
    app.router.add_post("/v1/raffles/save", http_raffles_save)
    app.router.add_post("/v1/raffles/buy", http_raffles_buy)
    app.router.add_post("/v1/raffles/draw", http_raffles_draw)
    app.router.add_post("/v1/raffles/remove", http_raffles_remove)
    app.router.add_post("/v1/points", http_points)
    app.router.add_post("/v1/points/adjust", http_points_adjust)
    app.router.add_post("/v1/runs/start", http_run_start)
    app.router.add_post("/v1/dg/rooms/list", http_dg_rooms_list)
    app.router.add_post("/v1/dg/rooms/set", http_dg_rooms_set)
    app.router.add_post("/v1/handoff/new", http_handoff_new)
    app.router.add_post("/v1/raffles/staff", http_raffles_staff)
    app.router.add_post("/v1/handoff/take", http_handoff_take)
    app.router.add_post("/v1/rooms", http_room)
    app.router.add_post("/v1/stage/open", http_stage_open)
    app.router.add_post("/v1/stage/claim", http_stage_claim)
    app.router.add_post("/v1/audience/draws", http_audience_draws)
    app.router.add_post("/v1/members", http_members)
    app.router.add_post("/v1/roles/census", http_role_census)
    app.router.add_post("/v1/analytics", http_analytics)
    app.router.add_post("/v1/weekly-winners", http_weekly_winners)
    app.router.add_post("/v1/ip-log", http_ip_log)
    app.router.add_post("/v1/bans/lift", http_ban_lift)
    app.router.add_post("/v1/bans/set", http_ban_set)
    import house_games
    house_games.register(app, signature_ok, casino_award, profile_row, check_recorded_game_roles, tables_closed)
    import game_boards
    game_boards.register(app, signature_ok=signature_ok, staff_request=staff_request, supabase=supabase, runs=_runs,
                         shared_read=shared_read, forget=lambda key: _shared_reads.pop(key, None), mem=lambda: MEM.data,
                         award=award if DAILY_GAME_PRIZES else None)
    import daily_fortune_http
    daily_fortune_http.register(app, signature_ok, profile_row, supabase)
    # Give back whatever the tables held when the bot last stopped, before anyone can sit down.
    global _stakes_ready
    try:
        count = await off(refund_left_stakes)
        if count:
            print(f"refunded {count} open table stakes from before the restart")
        _stakes_ready = True
    except Exception as exc:
        # Without the open_stakes table a restart would lose every chip, so the tables stay closed.
        print("tables are closed until open stakes work (run deploy/supabase/open-stakes.sql)")
        stakes_failed(exc, grace=0)
    asyncio.create_task(keep_stakes())
    asyncio.create_task(keep_sales())
    try:
        import signal

        asyncio.get_running_loop().add_signal_handler(signal.SIGTERM, lambda: asyncio.create_task(stop_cleanly()))
    except (NotImplementedError, RuntimeError, ValueError):
        pass
    runner = web.AppRunner(app)
    await runner.setup()
    site = web.TCPSite(runner, "0.0.0.0", API_PORT)
    await site.start()
    asyncio.create_task(off(prepare_ip_log))


async def stop_cleanly() -> None:
    # Pay every points table out; whatever could not be paid stays in open_stakes and is refunded
    # at the next start.
    if rooms is not None:
        await at_tables(close_tables)
    await flush_stakes()
    try:
        await asyncio.wait_for(settle_open_sales(), 5)   # nothing here outlives the bot
    except Exception as exc:
        print(f"raffle sales: {exc}")
    try:
        await client.close()
    except Exception:
        pass


async def main() -> None:
    if not RARIBLE_KEY:
        print("RARIBLE_API_KEY is not set. Marketplace purchase rewards are off until it is.")
    if not TOKEN:
        # Still prove the draw and the HTTP app can be imported. Do not listen forever.
        sample = draw_raffle([1, 2, 3, 4, 5])
        print(json.dumps({"draw_ok": sample["ticket"] in sample["order"], "hash": sample["hash"][:12]}))
        print("DISCORD_TOKEN is not set. Bot did not log in.")
        return
    async with aiohttp.ClientSession():
        await start_http()
        await client.start(TOKEN)


if __name__ == "__main__":
    asyncio.run(main())
