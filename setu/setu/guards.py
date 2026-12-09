"""Text guards: our own masking layer.

The toolkit that ships with the open model protects emails, URLs and long
numerals only, and its restoration is a plain string replace. We mask a wider
set ourselves — every number, Indian grouping, currency, dates, times,
handles, paths and user glossary terms — with ``<IDn>`` tokens that the model
reproduces verbatim, then restore them exactly.

Why this matters: numbers and names are where MT is most dangerous and most
checked. A wrong number is a worse failure than an awkward sentence.

Implementation note: masking runs as ONE combined regex pass and stages its
tokens behind private-use sentinels, so a later pattern can never match the
digits inside a token it has just inserted.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

_TOKEN_BASE = 901
# the model sometimes transliterates the token's "ID" into an Indic script;
# restore must accept those variants or we would lose the value
_TOKEN_RE = re.compile(
    r"[<\[]\s*(?:[Ii]\s?[Dd]|आई\s?\.?\s?डी\s?\.?|आइडी|आयडी|আইডি|ஐடி)\s*(\d{1,3})\s*[>\]]"
)
_SENTINEL_RE = re.compile("\ue000([a-z]+)\ue001")

_NUM = r"(?:\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?)"

# order matters: narrower, more specific patterns first
_PARTS: list[tuple[str, str]] = [
    ("url", r"\b(?:https?://|www\.)[^\s<>\"]+|\b[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|in|gov|io|co|edu|nic)\b(?:/[^\s<>\"]*)?"),
    ("email", r"\b[\w.%+-]+@[\w-]+\.[A-Za-z]{2,}\b"),
    ("handle", r"(?<![\w])[@#][A-Za-z0-9_]{2,}"),
    ("money", r"(?:₹|Rs\.?|INR|\$|US\$|€|£)\s?" + _NUM),
    ("percent", _NUM + r"\s?%"),
    ("date", r"\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b"),
    ("time", r"\b\d{1,2}[:.]\d{2}\s?(?:am|pm|AM|PM|IST)?\b"),
    ("num", _NUM),
    ("code", r"\b[A-Za-z_]+(?:_[A-Za-z0-9]+)+\b|\b[a-z]+[A-Z][A-Za-z0-9]*\b"),
]
_PATTERN = re.compile("|".join(f"(?P<{k}>{p})" for k, p in _PARTS))
_KINDS = {k for k, _ in _PARTS}


@dataclass
class Masked:
    text: str
    tokens: dict[str, str] = field(default_factory=dict)

    def restore(self, translated: str) -> tuple[str, list[str]]:
        """Put the originals back. Returns (text, missing token keys)."""
        missing = [k for k in self.tokens if not _found(k, translated, self.tokens[k])]

        def sub(m: re.Match) -> str:
            key = f"<ID{m.group(1)}>"
            return self.tokens.get(key, m.group(0))

        return _TOKEN_RE.sub(sub, translated), missing


def _enc(n: int) -> str:
    """Serial -> letters only, so no pattern can match digits inside a token."""
    out = ""
    while n:
        n, r = divmod(n - 1, 26)
        out = chr(97 + r) + out
    return out


def _dec(s: str) -> int:
    n = 0
    for ch in s:
        n = n * 26 + (ord(ch) - 96)
    return n


def _found(key: str, text: str, value: str) -> bool:
    """A token counts as kept if the placeholder survived in any variant, or
    if the model reproduced the original value on its own."""
    num = key.strip("<>").lstrip("ID")
    if re.search(rf"[<\[]\s*\S{{0,12}}\s*{num}\s*[>\]]", text):
        return True
    return value in text


class Guard:
    """Masks protected spans before translation and restores them after."""

    def __init__(self, protect_numbers: bool = True, protect_code: bool = True,
                 glossary: dict[str, str] | None = None):
        self.protect_numbers = protect_numbers
        self.protect_code = protect_code
        self.glossary = {k: v for k, v in (glossary or {}).items() if k.strip()}
        if self.glossary:
            alts = sorted(self.glossary, key=len, reverse=True)
            self._gloss_re = re.compile(
                r"(?<![\w])(?:" + "|".join(re.escape(a) for a in alts) + r")(?![\w])"
            )
        else:
            self._gloss_re = None

    def mask(self, text: str) -> Masked:
        values: dict[int, str] = {}
        serial = _TOKEN_BASE

        def take(value: str, replacement: str | None = None) -> str:
            nonlocal serial
            values[serial] = replacement if replacement is not None else value
            token = f"\ue000{_enc(serial)}\ue001"
            serial += 1
            return token

        if self._gloss_re is not None:
            text = self._gloss_re.sub(
                lambda m: take(m.group(0), self.glossary.get(m.group(0))), text
            )

        def repl(m: re.Match) -> str:
            kind = m.lastgroup
            value = m.group(0)
            if kind == "num" and not self.protect_numbers:
                return value
            if kind == "code" and not self.protect_code:
                return value
            if not value.strip():
                return value
            return take(value)

        text = _PATTERN.sub(repl, text)
        tokens = {f"<ID{n}>": v for n, v in values.items()}
        text = _SENTINEL_RE.sub(lambda m: f"<ID{_dec(m.group(1))}>", text)
        return Masked(text=text, tokens=tokens)
