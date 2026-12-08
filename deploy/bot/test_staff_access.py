import unittest

import rarible_droid as bot


class StaffAccount(unittest.TestCase):
    def setUp(self):
        self.role = bot.ADMIN_ROLE_ID
        bot.ADMIN_ROLE_ID = "111"

    def tearDown(self):
        bot.ADMIN_ROLE_ID = self.role

    def test_configured_role_is_staff(self):
        self.assertTrue(bot.account_is_staff("100000000000000099", "", {"111"}, set(), "someone"))

    def test_server_owner_without_the_role_is_staff(self):
        self.assertTrue(bot.account_is_staff("100000000000000042", "100000000000000042", set(), set(), "alex"))

    def test_administrator_permission_is_staff(self):
        self.assertTrue(bot.account_is_staff("100000000000000007", "1", {"55"}, {"55"}, "boss"))

    def test_official_rarible_username_is_staff(self):
        self.assertTrue(bot.account_is_staff("100000000000000007", "1", set(), set(), "rarible"))
        self.assertTrue(bot.account_is_staff("100000000000000007", "1", set(), set(), "@Rarible"))

    def test_lookalike_name_is_not_staff(self):
        self.assertFalse(bot.account_is_staff("100000000000000007", "1", set(), set(), "rarible_fan"))
        self.assertFalse(bot.account_is_staff("100000000000000007", "1", {"9"}, {"8"}, "collector"))

    def test_administrator_bit(self):
        self.assertTrue(bot.role_has_administrator("8"))
        self.assertTrue(bot.role_has_administrator(8 | 1024))
        self.assertFalse(bot.role_has_administrator("16"))
        self.assertFalse(bot.role_has_administrator("nope"))


if __name__ == "__main__":
    unittest.main()
