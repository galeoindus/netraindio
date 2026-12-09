"""Quality gate: our own acceptance checks on every translated segment.

A translation nobody checked is a liability. Each segment is scored on things
that can be verified mechanically:

* script purity — output really is in the target script
* number fidelity — every number in the source survives, unchanged
* length ratio — output is not a truncation or a repetition loop
* repetition — no 4-gram repeats more than twice
* placeholder leakage — no internal <IDn> token reached the reader
* glossary adherence — requested terms are present

The score is a confidence signal, not a human judgement; it flags what a
reviewer should look at first.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from .langs import in_script, script_of

_NUM_RE = re.compile(r"\d+(?:[.,]\d+)*")
_TOKEN_RE = re.compile(r"[<\[]\s*[Ii][Dd]\s*\d{1,3}\s*[>\]]")
_DIGIT_MAP = {ord(c): str(i) for i, c in enumerate("०१२३४५६७८९")}
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("০১২৩৪৫৬৭৮৯")})
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("੦੧੨੩੪੫੬੭੮੯")})
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("૦૧૨૩૪૫૬૭૮૯")})
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("୦୧୨୩୪୫୬୭୮୯")})
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("௦௧௨௩௪௫௬௭௮௯")})
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("౦౧౨౩౪౫౬౭౮౯")})
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("೦೧೨೩೪೫೬೭೮೯")})
_DIGIT_MAP.update({ord(c): str(i) for i, c in enumerate("൦൧൨൩൪൫൬൭൮൯")})


def _numbers(text: str) -> list[str]:
    text = text.translate(_DIGIT_MAP)
    out = []
    for m in _NUM_RE.findall(text):
        out.append(m.replace(",", "").rstrip("."))
    return sorted(out)


@dataclass
class Report:
    score: int = 100
    issues: list[str] = field(default_factory=list)

    def fail(self, code: str, points: int):
        self.issues.append(code)
        self.score -= points

    @property
    def ok(self) -> bool:
        return self.score >= 80

    def as_dict(self) -> dict:
        return {"score": max(0, self.score), "ok": self.ok, "issues": self.issues}


def check(source: str, target: str, tgt_tag: str) -> Report:
    r = Report()

    if _TOKEN_RE.search(target):
        r.fail("placeholder_leaked", 40)

    # script purity — Latin words are allowed (names, acronyms, English terms),
    # a target that is mostly another script is not
    script = script_of(tgt_tag)
    letters = [c for c in target if c.isalpha()]
    if letters:
        own = sum(1 for c in letters if in_script(c, script))
        latin = sum(1 for c in letters if in_script(c, "Latn"))
        other_indic = len(letters) - own - latin
        share = own / len(letters)
        if own == 0:
            r.fail("wrong_script", 35)
        elif other_indic > own:
            r.fail("wrong_script", 35)
        elif share < 0.35 and latin < 0.65:
            r.fail("mixed_script", 12)

    # numbers must survive exactly
    src_nums, tgt_nums = _numbers(source), _numbers(target)
    if src_nums:
        missing = [n for n in src_nums if n not in tgt_nums]
        if missing:
            r.fail("number_lost", 30)

    # length sanity (characters, script-independent)
    s_len, t_len = len(source.strip()), len(target.strip())
    if s_len >= 20:
        ratio = t_len / s_len
        if ratio < 0.35:
            r.fail("too_short", 30)
        elif ratio > 3.0:
            r.fail("too_long", 20)

    # repetition loop
    words = target.split()
    if len(words) >= 12:
        grams = [" ".join(words[i : i + 4]) for i in range(len(words) - 3)]
        if grams:
            worst = max(grams.count(g) for g in set(grams))
            if worst >= 3:
                r.fail("repetition", 25)

    # empty or punctuation-only output
    if len(target.strip(" .,!?।॥;:\"'()[]-")) == 0:
        r.fail("empty_output", 60)

    return r


def check_glossary(target: str, terms: list[str]) -> Report:
    r = Report()
    for term in terms:
        if term and term not in target:
            r.fail(f"glossary_miss:{term}", 15)
    return r
