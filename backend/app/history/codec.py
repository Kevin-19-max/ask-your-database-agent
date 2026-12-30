"""Storage encoding for history fields (question, SQL, results).

The `*_encrypted` columns are designed for authenticated-encryption envelopes (SRS NFR-003).
Encryption is deferred for V1: `PlaintextHistoryCodec` stores UNENCRYPTED values behind a
versioned prefix so an encrypting codec can be introduced later and existing rows remain
distinguishable and readable during migration. Do not use plaintext storage in production.
"""

from typing import Protocol


class HistoryCodecError(Exception):
    def __init__(self) -> None:
        super().__init__("Stored history value could not be decoded.")


class HistoryCodec(Protocol):
    scheme: str

    def encode(self, value: bytes) -> bytes: ...

    def decode(self, envelope: bytes) -> bytes: ...


class PlaintextHistoryCodec:
    scheme = "plain"
    PREFIX = b"plain:v1:"

    def encode(self, value: bytes) -> bytes:
        return self.PREFIX + value

    def decode(self, envelope: bytes) -> bytes:
        if not envelope.startswith(self.PREFIX):
            raise HistoryCodecError()
        return envelope[len(self.PREFIX) :]
