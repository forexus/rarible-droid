"""Prove that a Discord account controls a wallet.

The website asks the wallet to sign a short plain-text message that names the
Discord account, the address, the site and the time. The bot checks the
signature here. A saved address that was never signed for is kept, but it does
not unlock holder roles, purchase rewards, or remove the address from anyone else.
"""

from __future__ import annotations

import base64
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

HEADER = "Rarible Droid wallet check"
MAX_AGE_SECONDS = 30 * 60
MAX_SKEW_SECONDS = 5 * 60
_B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def b58decode(text: str) -> bytes:
    number = 0
    for char in text:
        index = _B58.find(char)
        if index < 0:
            raise ValueError("not base58")
        number = number * 58 + index
    body = number.to_bytes((number.bit_length() + 7) // 8, "big") if number else b""
    zeroes = len(text) - len(text.lstrip("1"))
    return b"\x00" * zeroes + body


def parse_message(message: str) -> dict[str, str] | None:
    lines = [line.strip() for line in str(message or "").replace("\r\n", "\n").split("\n")]
    if not lines or lines[0] != HEADER:
        return None
    fields: dict[str, str] = {}
    for line in lines[1:]:
        if not line:
            break  # The fields end at the first blank line; a plain note may follow.
        key, sep, value = line.partition(":")
        if not sep:
            return None
        key = key.strip().lower()
        if key in fields:
            return None
        fields[key] = value.strip()
    return fields


def _issued_ok(value: str, now: float) -> bool:
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return False
    if stamp.tzinfo is None:
        stamp = stamp.replace(tzinfo=timezone.utc)
    age = now - stamp.timestamp()
    return -MAX_SKEW_SECONDS <= age <= MAX_AGE_SECONDS


def _site_ok(value: str, site_url: str) -> bool:
    expected = urlparse(site_url).netloc.lower() if site_url else ""
    return not expected or value.lower() == expected


def _evm_signer(message: str, signature: str) -> str:
    from eth_account import Account
    from eth_account.messages import encode_defunct

    return str(Account.recover_message(encode_defunct(text=message), signature=signature))


def _sol_signed(message: str, signature: str, address: str) -> bool:
    from nacl.exceptions import BadSignatureError
    from nacl.signing import VerifyKey

    key = b58decode(address)
    if len(key) != 32:
        return False
    try:
        raw = base64.b64decode(signature, validate=True)
    except ValueError:
        try:
            raw = b58decode(signature)
        except ValueError:
            return False
    if len(raw) != 64:
        return False
    try:
        VerifyKey(key).verify(message.encode("utf-8"), raw)
    except BadSignatureError:
        return False
    return True


def check(chain: str, address: str, discord_id: str, proof: Any, site_url: str, now: float) -> str | None:
    """Return None when the proof is good, otherwise a short reason."""
    if not isinstance(proof, dict):
        return "Sign the message in your wallet to prove it is yours."
    message = str(proof.get("message") or "")
    signature = str(proof.get("signature") or "").strip()
    if not message or not signature or len(message) > 600 or len(signature) > 200:
        return "That wallet signature was not readable."
    fields = parse_message(message)
    if fields is None:
        return "That wallet signature was not readable."
    if fields.get("discord") != discord_id or fields.get("chain") != chain:
        return "That signature was made for another account."
    signed_for = fields.get("wallet", "")
    same = signed_for.lower() == address.lower() if chain == "evm" else signed_for == address
    if not same:
        return "That signature was made for another wallet."
    if not _site_ok(fields.get("site", ""), site_url):
        return "That signature was made for another site."
    if not _issued_ok(fields.get("issued", ""), now):
        return "That signature expired. Connect the wallet again."
    try:
        if chain == "evm":
            if _evm_signer(message, signature).lower() != address.lower():
                return "The signature does not match this wallet."
        elif chain == "solana":
            if not _sol_signed(message, signature, address):
                return "The signature does not match this wallet."
        else:
            return "Unknown chain."
    except ImportError:
        return "Wallet checks are not installed on the bot."
    except Exception:
        return "The signature does not match this wallet."
    return None
