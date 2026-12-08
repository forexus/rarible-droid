import asyncio
import copy
import unittest

import rarible_droid as bot

EVM = "0x" + "ab" * 20
SOL = "So11111111111111111111111111111111111111112"


class WalletShareTest(unittest.TestCase):
    def setUp(self) -> None:
        self.backup = copy.deepcopy(bot.MEM.data)
        bot.MEM.data["profiles"] = {
            "111": {"discord_id": "111", "username": "old", "wallet_evm": EVM, "wallet_sol": "", "wallet": EVM},
            "222": {"discord_id": "222", "username": "older", "wallet_evm": EVM.upper(), "wallet_sol": SOL, "wallet": ""},
        }
        bot.MEM.data["user_roles"] = [
            {"discord_id": "111", "role_id": "ape", "granted": True},
            {"discord_id": "222", "role_id": "ape", "granted": True},
        ]

    def tearDown(self) -> None:
        bot.MEM.data = self.backup
        bot.MEM.save()

    def test_reused_wallet_clears_previous_accounts(self) -> None:
        note = asyncio.run(bot.release_shared_wallets(EVM, "", "333"))
        self.assertIn("2 other", note)
        self.assertEqual(bot.MEM.data["profiles"]["111"]["wallet_evm"], "")
        self.assertEqual(bot.MEM.data["profiles"]["222"]["wallet_evm"], "")
        self.assertEqual(bot.MEM.data["profiles"]["222"]["wallet_sol"], SOL)
        self.assertTrue(all(row["granted"] is False for row in bot.MEM.data["user_roles"]))

    def test_same_account_is_left_alone(self) -> None:
        bot.MEM.data["profiles"]["222"]["wallet_evm"] = "0x" + "cd" * 20
        note = asyncio.run(bot.release_shared_wallets(EVM, "", "111"))
        self.assertEqual(note, "")
        self.assertEqual(bot.MEM.data["profiles"]["111"]["wallet_evm"], EVM)
        self.assertTrue(bot.MEM.data["user_roles"][0]["granted"])


if __name__ == "__main__":
    unittest.main()
