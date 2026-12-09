import unittest

import rarible_droid as bot


class OpenRoomsTest(unittest.TestCase):
    def setUp(self) -> None:
        bot._dg_rooms.clear()

    def test_room_is_listed_then_expires(self) -> None:
        self.assertTrue(bot.dg_room_set("1", "ab12", 3, "Leonoor", True, now=1000.0))
        rooms = bot.dg_room_list(now=1010.0)
        self.assertEqual(rooms, [{"code": "AB12", "host": "Leonoor", "players": 3, "max": 30}])
        self.assertEqual(bot.dg_room_list(now=1000.0 + bot.DG_ROOM_TTL + 1), [])

    def test_closing_removes_it(self) -> None:
        bot.dg_room_set("1", "AB12", 2, "A", True, now=1000.0)
        bot.dg_room_set("1", "AB12", 2, "A", False, now=1001.0)
        self.assertEqual(bot.dg_room_list(now=1002.0), [])

    def test_one_room_per_member_and_no_duplicates(self) -> None:
        bot.dg_room_set("1", "AAAA", 2, "A", True, now=1000.0)
        bot.dg_room_set("1", "BBBB", 2, "A", True, now=1001.0)
        bot.dg_room_set("2", "BBBB", 5, "B", True, now=1001.0)
        rooms = bot.dg_room_list(now=1002.0)
        self.assertEqual([room["code"] for room in rooms], ["BBBB"])
        self.assertEqual(rooms[0]["players"], 5)

    def test_bad_codes_and_names(self) -> None:
        self.assertFalse(bot.dg_room_set("1", "<script>", 2, "A", True, now=1000.0))
        self.assertFalse(bot.dg_room_set("1", "", 2, "A", True, now=1000.0))
        bot.dg_room_set("1", "AB12", 999, "<b>Eve</b> and a very long name", True, now=1000.0)
        self.assertEqual(bot.dg_room_list(now=1001.0), [])  # a full room is not offered
        bot.dg_room_set("1", "AB12", 4, "<b>Eve</b> and a very long name", True, now=1000.0)
        host = bot.dg_room_list(now=1001.0)[0]["host"]
        self.assertNotIn("<", host)
        self.assertLessEqual(len(host), 14)


if __name__ == "__main__":
    unittest.main()
