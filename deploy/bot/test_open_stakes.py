import unittest

import house_games
import rarible_droid as bot
import rooms


class OpenStakesTest(unittest.TestCase):
    def setUp(self) -> None:
        rooms.configure(lambda *a: 0)
        self.saved = (dict(rooms.TABLES), None, dict(rooms.BJ_TABLES), dict(rooms.WHEEL.players))
        rooms.BJ_TABLES.clear()
        rooms.TABLES.clear()
        rooms.TABLES["TEST"] = self.poker = rooms.Poker()

    def tearDown(self) -> None:
        rooms.TABLES.clear()
        rooms.TABLES.update(self.saved[0])
        rooms.BJ_TABLES.clear()
        rooms.BJ_TABLES.update(self.saved[2])
        rooms.WHEEL.players = self.saved[3]
        house_games.OPEN_TABLES.clear()
        rooms.configure(None)

    def test_counts_every_table(self) -> None:
        self.poker.sit("1", "A", 0)
        seat = self.poker.seats[0]
        seat.stack, seat.put, seat.in_hand = 9700, 300, True
        self.poker.street = "flop"
        blackjack = rooms.BJ_TABLES["BJTEST"] = rooms.Blackjack21("points")
        blackjack.sit("2", "B", 0)
        blackjack.seats[0].stack = 9_800          # 200 of the chips are bet on a hand in play
        blackjack.seats[0].hands = [rooms.Blackjack21.__init__.__globals__["Hand"](200)]
        blackjack.seats[0].in_round = True
        blackjack.phase = "play"
        rooms.WHEEL.players = {"3": {"name": "C", "bets": {"red": 10, "n7": 10}}}
        house_games.OPEN_TABLES["4"] = {"phase": "you", "seats": [{"put": 50}]}
        held = bot.tables_holding()
        self.assertEqual(held[("1", "Poker")], 10_000)    # chips plus what is in the pot
        self.assertEqual(held[("2", "Blackjack")], 10_000)   # chips plus the bet in play
        self.assertEqual(held[("3", "Roulette")], 20)
        self.assertEqual(held[("4", "Tic Tac Toe")], 50)

    def test_finished_hands_hold_nothing(self) -> None:
        self.poker.sit("1", "A", 0)
        self.poker.seats[0].put = 300
        self.poker.street = "done"   # pot already paid into stacks
        self.assertEqual(bot.tables_holding()[("1", "Poker")], 10_000)
        house_games.OPEN_TABLES["4"] = {"phase": "done", "seats": [{"put": 50}]}
        self.assertNotIn(("4", "Tic Tac Toe"), bot.tables_holding())


if __name__ == "__main__":
    unittest.main()
