"""The welcome bonus: 100 points once, when a member finishes setup; not while the account is paused."""
import asyncio
import time
import unittest
from unittest import mock

import rarible_droid as bot


class WelcomeBonus(unittest.TestCase):
    def setUp(self) -> None:
        self.assertIsNone(bot.supabase())          # memory mode: no database in tests
        self.saved = (dict(bot.MEM.data.get("profiles", {})), list(bot.MEM.data["ledger"]))
        self.save = mock.patch.object(bot.MEM, "save", lambda *a, **k: None); self.save.start()

    def tearDown(self) -> None:
        self.save.stop()
        bot.MEM.data["profiles"] = self.saved[0]
        bot.MEM.data["ledger"][:] = self.saved[1]

    def points(self, who: str) -> int:
        return int(bot.MEM.profile(who)["points"])

    def test_paid_once(self) -> None:
        before = self.points("w1")
        self.assertEqual(asyncio.run(bot.welcome_after_join("w1")), 100)
        self.assertEqual(self.points("w1"), before + 100)
        self.assertEqual(asyncio.run(bot.welcome_after_join("w1")), 0)     # saving the wallet again pays nothing
        self.assertEqual(self.points("w1"), before + 100)
        row = [r for r in bot.MEM.data["ledger"] if r.get("discord_id") == "w1"]
        self.assertEqual([(r["delta"], r["reason"], r["kind"]) for r in row], [(100, "Welcome bonus", "admin")])

    def test_not_counted_on_the_weekly_board(self) -> None:
        weekly = int(bot.MEM.profile("w2").get("weekly_points") or 0)
        asyncio.run(bot.welcome_after_join("w2"))
        self.assertEqual(int(bot.MEM.profile("w2").get("weekly_points") or 0), weekly)

    def test_paused_account_waits(self) -> None:
        bot.MEM.profile("w3")["banned_until"] = time.time() + 3600
        before = self.points("w3")
        self.assertEqual(asyncio.run(bot.welcome_after_join("w3")), 0)
        self.assertEqual(self.points("w3"), before)
        bot.MEM.profile("w3")["banned_until"] = None                          # pause lifted: finishing setup again pays
        self.assertEqual(asyncio.run(bot.welcome_after_join("w3")), 100)

    def test_two_saves_at_once_pay_once(self) -> None:
        async def both():
            return await asyncio.gather(bot.welcome_after_join("w4"), bot.welcome_after_join("w4"))
        self.assertEqual(sorted(asyncio.run(both())), [0, 100])


if __name__ == "__main__":
    unittest.main()
