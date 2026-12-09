"""Our own sentence segmenter.

The model is trained on single sentences and truncates at 256 tokens, so
splitting is not cosmetic — it decides quality. Rules here:

* Devanagari danda (।) and double danda (॥) end a sentence, as do . ! ? and
  the Arabic question mark (؟).
* A full stop inside an abbreviation (Dr., Rs., i.e.), an initial (A. K.),
  a decimal (3.5) or a domain (example.com) does not.
* Closing quotes/brackets travel with the sentence they close.
* Segments are capped by word count as a safety net for 256-token inputs.
"""

from __future__ import annotations

import re

_ABBREV = {
    "dr", "mr", "mrs", "ms", "prof", "sr", "jr", "st", "vs", "etc", "inc",
    "ltd", "pvt", "co", "govt", "dept", "univ", "no", "rs", "shri", "smt",
    "i.e", "e.g", "viz", "approx", "fig", "art", "sec", "hon", "capt", "col",
    "gen", "lt", "maj", "rev", "fr", "adv", "sup", "est", "min", "max",
}
_ENDERS = ".!?।॥؟"
_CLOSERS = "\"'”’)]}»"


def _is_abbrev(word: str) -> bool:
    w = word.lower().strip("([{\"'")
    if w in _ABBREV:
        return True
    return len(w) == 1 and w.isalpha()  # initial: "A."


def split(text: str) -> list[str]:
    """Split a paragraph into sentences, keeping their end punctuation."""
    text = re.sub(r"[ \t]+", " ", text.replace("\r", "")).strip()
    if not text:
        return []

    out: list[str] = []
    buf: list[str] = []
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        buf.append(ch)
        if ch in _ENDERS:
            # swallow a run of enders ("?!", "॥")
            j = i + 1
            while j < n and text[j] in _ENDERS:
                buf.append(text[j])
                j += 1
            # take closing quotes/brackets
            while j < n and text[j] in _CLOSERS:
                buf.append(text[j])
                j += 1
            # decide whether this really ends the sentence
            nxt = text[j] if j < n else " "
            if ch == ".":
                word = "".join(buf).rstrip("".join(_ENDERS) + _CLOSERS)
                word = word.split()[-1] if word.split() else ""
                if _is_abbrev(word) or (j < n and text[j].isdigit()):
                    i = j
                    continue
                if not nxt.isspace() and nxt not in _CLOSERS:
                    i = j
                    continue
            if ch in "!?" and not nxt.isspace() and nxt not in _CLOSERS:
                i = j
                continue
            sent = "".join(buf).strip()
            if sent:
                out.append(sent)
            buf = []
            i = j
            continue
        i += 1

    tail = "".join(buf).strip()
    if tail:
        out.append(tail)

    # safety net: very long segments are broken on commas / spaces
    final: list[str] = []
    for s in out:
        while len(s) > 700:
            cut = max(s.rfind(", ", 0, 700), s.rfind(" ", 0, 700))
            cut = cut if cut > 200 else 700
            final.append(s[: cut + 1].strip())
            s = s[cut + 1 :].strip()
        if s:
            final.append(s)
    return final
