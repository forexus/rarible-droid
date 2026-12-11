import unittest

import house_games
import rarible_droid as bot
import rooms


class OpenStakesTest(unittest.TestCase):
    def setUp(self) -> None:
        rooms.configure(lambda *a: 0)
        self.saved = (list(rooms.POKER.seats), rooms.POKER.street, list(rooms.BLACKJACK.seats), dict(rooms.WHEEL.players))

    def tearDown(self) -> None:
        rooms.POKER.seats, rooms.POKER.street, rooms.BLACKJACK.seats, rooms.WHEEL.players = self.saved[0], self.saved[1], self.saved[2], self.saved[3]
        house_games.OPEN_TABLES.clear()
        rooms.configure(None)

    def test_counts_every_table(self) -> None:
        rooms.POKER.seats = [None] * 8
        rooms.POKER.sit("1", "A", 0, 1000)
        seat = rooms.POKER.seats[0]
        seat["stack"], seat["totalIn"] = 70, 30
        rooms.POKER.street = "flop"
        rooms.BLACKJACK.seats = [None] * len(self.saved[2])
        rooms.BLACKJACK.sit("2", "B", 0)
        rooms.BLACKJACK.seats[0]["bet"] = 25
        rooms.WHEEL.players = {"3": {"name": "C", "bets": {"red": 10, "n7": 10}}}
        house_games.OPEN_TABLES["4"] = {"phase": "you", "seats": [{"put": 50}]}
        held = bot.tables_holding()
        self.assertEqual(held[("1", "Poker")], 100)       # chips plus what is in the pot
        self.assertEqual(held[("2", "Blackjack")], 25)
        self.assertEqual(held[("3", "Roulette")], 20)
        self.assertEqual(held[("4", "Tic Tac Toe")], 50)

    def test_finished_hands_hold_nothing(self) -> None:
        rooms.POKER.seats = [None] * 8
        rooms.POKER.sit("1", "A", 0, 1000)
        rooms.POKER.seats[0]["totalIn"] = 30
        rooms.POKER.street = "over"   # pot already paid into stacks
        self.assertEqual(bot.tables_holding()[("1", "Poker")], 100)
        house_games.OPEN_TABLES["4"] = {"phase": "done", "seats": [{"put": 50}]}
        self.assertNotIn(("4", "Tic Tac Toe"), bot.tables_holding())


if __name__ == "__main__":
    unittest.main()
