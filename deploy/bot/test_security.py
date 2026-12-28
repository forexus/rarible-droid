import asyncio
import base64
import time
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from eth_account import Account
from eth_account.messages import encode_defunct
from nacl.signing import SigningKey

import rarible_droid as bot
import wallet_proof

SITE = "https://rarible-droid.grok.me"
B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58encode(raw: bytes) -> str:
    number = int.from_bytes(raw, "big")
    out = ""
    while number:
        number, rem = divmod(number, 58)
        out = B58[rem] + out
    return "1" * (len(raw) - len(raw.lstrip(b"\x00"))) + out


def message(chain: str, wallet: str, discord_id: str, issued: datetime | None = None, site: str = "rarible-droid.grok.me") -> str:
    issued = issued or datetime.now(timezone.utc)
    return "\n".join([
        wallet_proof.HEADER,
        f"Discord: {discord_id}",
        f"Wallet: {wallet}",
        f"Chain: {chain}",
        f"Site: {site}",
        f"Issued: {issued.isoformat()}",
        "Nonce: 0011223344556677",
        "",
        "Signing proves this wallet is yours. It is free and sends no transaction.",
    ])


def evm_proof(account, discord_id: str, **kw) -> dict:
    text = message("evm", account.address, discord_id, **kw)
    signed = Account.sign_message(encode_defunct(text=text), account.key)
    return {"message": text, "signature": "0x" + signed.signature.hex().removeprefix("0x")}


def sol_proof(key: SigningKey, discord_id: str) -> tuple[str, dict]:
    address = b58encode(bytes(key.verify_key))
    text = message("solana", address, discord_id)
    signature = key.sign(text.encode()).signature
    return address, {"message": text, "signature": base64.b64encode(signature).decode()}


class WalletProofTest(unittest.TestCase):
    def test_evm_signature_from_the_wallet_passes(self) -> None:
        account = Account.create()
        proof = evm_proof(account, "111111111111111111")
        self.assertIsNone(wallet_proof.check("evm", account.address.lower(), "111111111111111111", proof, SITE, time.time()))

    def test_evm_signature_from_another_wallet_fails(self) -> None:
        owner, other = Account.create(), Account.create()
        proof = evm_proof(other, "111111111111111111")
        proof["message"] = proof["message"].replace(other.address, owner.address)
        self.assertIsNotNone(wallet_proof.check("evm", owner.address, "111111111111111111", proof, SITE, time.time()))

    def test_signature_for_another_discord_account_fails(self) -> None:
        account = Account.create()
        proof = evm_proof(account, "222222222222222222")
        self.assertIsNotNone(wallet_proof.check("evm", account.address, "111111111111111111", proof, SITE, time.time()))

    def test_old_or_foreign_site_signature_fails(self) -> None:
        account = Account.create()
        old = evm_proof(account, "1", issued=datetime.now(timezone.utc) - timedelta(hours=2))
        self.assertIsNotNone(wallet_proof.check("evm", account.address, "1", old, SITE, time.time()))
        foreign = evm_proof(account, "1", site="evil.example")
        self.assertIsNotNone(wallet_proof.check("evm", account.address, "1", foreign, SITE, time.time()))

    def test_solana_signature(self) -> None:
        key = SigningKey.generate()
        address, proof = sol_proof(key, "333333333333333333")
        self.assertIsNone(wallet_proof.check("solana", address, "333333333333333333", proof, SITE, time.time()))
        other, _ = sol_proof(SigningKey.generate(), "333333333333333333")
        self.assertIsNotNone(wallet_proof.check("solana", other, "333333333333333333", proof, SITE, time.time()))

    def test_missing_proof_is_refused(self) -> None:
        self.assertIsNotNone(wallet_proof.check("evm", "0x" + "1" * 40, "1", None, SITE, time.time()))


class SettleWalletsTest(unittest.TestCase):
    def setUp(self) -> None:
        bot.MEM.data["profiles"] = {}
        self.site = mock.patch.object(bot, "SITE_URL", SITE)
        self.site.start()
        self.supabase = mock.patch.object(bot, "supabase", lambda: None)
        self.supabase.start()
        self.strip = mock.patch.object(bot, "strip_catalog_roles", mock.AsyncMock())
        self.strip.start()
        self.save = mock.patch.object(bot.MEM, "save", lambda: None)
        self.save.start()

    def tearDown(self) -> None:
        mock.patch.stopall()
        bot.MEM.data["profiles"] = {}

    def test_unsigned_wallet_is_saved_but_not_proved(self) -> None:
        account = Account.create()
        patch, warning, problem = asyncio.run(bot.settle_wallets("1", {}, account.address, "", {}))
        self.assertEqual(problem, "")
        self.assertIsNone(patch["wallet_evm_proved_at"])

    def test_unsigned_wallet_cannot_take_someone_elses_address(self) -> None:
        account = Account.create()
        bot.MEM.data["profiles"]["2"] = {"discord_id": "2", "wallet_evm": account.address, "wallet_sol": "", "wallet": account.address}
        _patch, _warning, problem = asyncio.run(bot.settle_wallets("1", {}, account.address, "", {}))
        self.assertIn("another Discord account", problem)
        self.assertEqual(bot.MEM.data["profiles"]["2"]["wallet_evm"], account.address)

    def test_signed_wallet_moves_the_address_here(self) -> None:
        account = Account.create()
        bot.MEM.data["profiles"]["2"] = {"discord_id": "2", "wallet_evm": account.address, "wallet_sol": "", "wallet": account.address}
        body = {"proof_evm": evm_proof(account, "1")}
        patch, warning, problem = asyncio.run(bot.settle_wallets("1", body, account.address, "", {}))
        self.assertEqual(problem, "")
        self.assertTrue(patch["wallet_evm_proved_at"])
        self.assertTrue(warning)
        self.assertEqual(bot.MEM.data["profiles"]["2"]["wallet_evm"], "")

    def test_bad_signature_is_refused(self) -> None:
        owner, other = Account.create(), Account.create()
        body = {"proof_evm": evm_proof(other, "1")}
        _patch, _warning, problem = asyncio.run(bot.settle_wallets("1", body, owner.address, "", {}))
        self.assertTrue(problem)

    def test_proof_is_kept_while_the_wallet_stays_the_same(self) -> None:
        account = Account.create()
        existing = {"wallet_evm": account.address.lower(), "wallet_evm_proved_at": "2026-12-01T00:00:00+00:00"}
        patch, _warning, problem = asyncio.run(bot.settle_wallets("1", {}, account.address, "", existing))
        self.assertEqual(problem, "")
        self.assertEqual(patch["wallet_evm_proved_at"], "2026-12-01T00:00:00+00:00")


class FakeRequest:
    def __init__(self, headers: dict[str, str], remote: str = "10.0.0.1") -> None:
        self.headers = headers
        self.remote = remote


class RequestIpTest(unittest.TestCase):
    def setUp(self) -> None:
        self.nets = mock.patch.object(bot, "_aws_nets", [bot.ipaddress.ip_network("3.0.0.0/8")])
        self.nets.start()
        self.token = mock.patch.object(bot, "API_TOKEN", "secret-token")
        self.token.start()

    def tearDown(self) -> None:
        mock.patch.stopall()

    def test_direct_caller_cannot_choose_its_ip(self) -> None:
        req = FakeRequest({"X-RD-Client-IP": "8.8.8.8", "X-Forwarded-For": "1.1.1.1, 9.9.9.9"})
        self.assertEqual(bot.request_ip(req), "9.9.9.9")

    def test_website_proxy_with_token_is_believed(self) -> None:
        req = FakeRequest({"X-RD-Client-IP": "8.8.8.8", "X-Forwarded-For": "9.9.9.9", "Authorization": "Bearer secret-token"})
        self.assertEqual(bot.request_ip(req), "8.8.8.8")

    def test_website_servers_without_token_are_believed_until_strict(self) -> None:
        req = FakeRequest({"X-RD-Client-IP": "8.8.8.8", "X-Forwarded-For": "3.4.5.6"})
        self.assertEqual(bot.request_ip(req), "8.8.8.8")
        with mock.patch.object(bot, "REQUIRE_TOKEN", True):
            self.assertEqual(bot.request_ip(req), "")


class SessionTest(unittest.TestCase):
    def setUp(self) -> None:
        self.secret = mock.patch.object(bot, "VERIFY_SECRET", "test-secret")
        self.secret.start()
        bot._revoked_cache.clear()

    def tearDown(self) -> None:
        mock.patch.stopall()
        bot._revoked_cache.clear()

    def sign(self, discord_id: str, stamp: int) -> str:
        return bot.hmac.new(b"test-secret", f"{discord_id}.{stamp}".encode(), bot.hashlib.sha256).hexdigest()

    def test_one_verify_lasts_thirty_days_but_staff_actions_want_a_fresh_one(self) -> None:
        now = int(time.time())
        for days, good in ((1, True), (8, True), (29, True), (31, False)):
            stamp = now - days * 86_400
            self.assertEqual(bot.signature_ok("44", str(stamp), self.sign("44", stamp)), good, days)
            self.assertEqual(bool(bot.signed_member({"discord_id": "44", "t": str(stamp), "s": self.sign("44", stamp)})), good, days)
        self.assertEqual(bot.STAFF_LINK_MAX_AGE, 86_400)

    def test_signout_turns_off_older_links(self) -> None:
        old = int(time.time()) - 3600
        digest = self.sign("44", old)
        with mock.patch.object(bot, "profile_row", lambda _id: {}):
            self.assertTrue(bot.signature_ok("44", str(old), digest))
        bot._revoked_cache.clear()
        revoked = datetime.now(timezone.utc).isoformat()
        with mock.patch.object(bot, "profile_row", lambda _id: {"sessions_revoked_before": revoked}):
            self.assertFalse(bot.signature_ok("44", str(old), digest))
            fresh = int(time.time()) + 1
            self.assertTrue(bot.signature_ok("44", str(fresh), self.sign("44", fresh)))

    def test_staff_actions_need_a_recent_link(self) -> None:
        with mock.patch.object(bot, "member_is_staff", mock.AsyncMock(return_value=True)):
            self.assertTrue(asyncio.run(bot.staff_request("1", {"t": str(int(time.time()) - 60)})))
            self.assertFalse(asyncio.run(bot.staff_request("1", {"t": str(int(time.time()) - 2 * 86400)})))


if __name__ == "__main__":
    unittest.main()
