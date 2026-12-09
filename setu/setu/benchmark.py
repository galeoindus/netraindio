"""Trap benchmark: checks that need no human reference.

chrF needs gold translations and the public Indian MT test sets (IN22, FLORES)
are gated, so quality claims here rest on two reference-free measurements:

* trap pass-rate — did the numbers, links, handles and glossary terms survive
  exactly as written, and is the output really in the target script;
* round-trip fidelity — translate back to English and score the result against
  the original, which measures how much meaning the round trip kept.
"""

from __future__ import annotations

import json
import re
import time

from . import segment as segmod
from .engine import Engine
from .langs import in_script, resolve, script_of
from .metrics import corpus_chrf, corpus_chrfpp
from .quality import _numbers

URL_RE = re.compile(r"(?:https?://|www\.)\S+|\b[\w.-]+\.(?:com|org|net|in|gov|io|co)\b(?:/\S*)?")
EMAIL_RE = re.compile(r"\b[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}\b")
HANDLE_RE = re.compile(r"(?<![\w])[@#][A-Za-z0-9_]{2,}")
TOKEN_RE = re.compile(r"[<\[]\s*[Ii][Dd]\s*\d{1,3}\s*[>\]]")


def load(path: str) -> list[dict]:
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def _script_purity(text: str, tag: str) -> float:
    """Share of letters in the target script, ignoring Latin (names, acronyms)."""
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return 1.0
    return sum(1 for c in letters if in_script(c, script_of(tag))) / len(letters)


def _script_ok(text: str, tag: str) -> bool:
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return True
    own = sum(1 for c in letters if in_script(c, script_of(tag)))
    latin = sum(1 for c in letters if in_script(c, "Latn"))
    other = len(letters) - own - latin
    return own > 0 and other <= own


def _numbers_kept(src: str, tgt: str) -> bool:
    want = _numbers(src)
    return not want or all(n in _numbers(tgt) for n in want)


def _spans_kept(pattern, src: str, tgt: str) -> bool:
    want = sorted(set(pattern.findall(src)))
    return not want or all(w in tgt for w in want)


def score_row(src: str, tgt: str, tgt_tag: str, glossary: dict | None = None) -> dict:
    row = {
        "numbers": _numbers_kept(src, tgt),
        "links": _spans_kept(URL_RE, src, tgt),
        "emails": _spans_kept(EMAIL_RE, src, tgt),
        "handles": _spans_kept(HANDLE_RE, src, tgt),
        "script": _script_ok(tgt, tgt_tag),
        "no_leak": not TOKEN_RE.search(tgt),
    }
    if glossary:
        wanted = [t for k, t in glossary.items() if k in src]
        if wanted:
            row["glossary"] = all(t in tgt for t in wanted)
    return row


def raw_mode(engine: Engine, rows: list[dict], tgt_tag: str) -> list[str]:
    sents: list[str] = []
    counts: list[int] = []
    for r in rows:
        pieces = segmod.split(r["source"])
        counts.append(len(pieces))
        sents.extend(pieces)
    out = engine.backend.translate(sents, "eng_Latn", tgt_tag)
    result, pos = [], 0
    for n in counts:
        result.append(" ".join(out[pos : pos + n]))
        pos += n
    return result


def setu_mode(engine: Engine, rows: list[dict], tgt_tag: str) -> list[str]:
    return [engine.translate(r["source"], "eng_Latn", tgt_tag).text for r in rows]


def run(traps_file: str, langs: list[str], model_dir=None, glossary: dict | None = None,
        roundtrip: bool = True, limit: int = 0, out: str | None = None) -> dict:
    rows = load(traps_file)
    if limit:
        rows = rows[:limit]
    sources = [r["source"] for r in rows]
    keys = ["numbers", "links", "emails", "handles", "script", "no_leak"]
    if glossary:
        keys.append("glossary")

    summary: dict = {"rows": len(rows), "langs": {}}
    engine = Engine(model_dir=model_dir, glossary=glossary, log=lambda m: print(m))
    try:
        for lang in langs:
            tag = resolve(lang)
            entry: dict = {}
            for mode in ("raw", "setu"):
                t0 = time.time()
                hyps = raw_mode(engine, rows, tag) if mode == "raw" else setu_mode(engine, rows, tag)
                scores = [score_row(s, h, tag, glossary) for s, h in zip(sources, hyps)]
                passed = {k: sum(1 for s in scores if s.get(k)) for k in keys}
                denom = {
                    k: sum(1 for s in scores if k in s) or 1 for k in keys
                }
                item = {
                    "pass": passed,
                    "n": len(rows),
                    "pct": {k: round(100 * passed[k] / denom[k], 1) for k in keys},
                    "sec": round(time.time() - t0, 1),
                }
                if roundtrip:
                    back = engine.backend.translate(hyps, tag, "eng_Latn")
                    item["roundtrip_chrf"] = round(corpus_chrf(back, sources), 2)
                    item["roundtrip_chrfpp"] = round(corpus_chrfpp(back, sources), 2)
                entry[mode] = item
                print(json.dumps({"lang": lang, "mode": mode, **item}, ensure_ascii=False))
            summary["langs"][lang] = entry
    finally:
        engine.close()

    if out:
        with open(out, "w", encoding="utf-8") as f:
            json.dump(summary, f, ensure_ascii=False, indent=2)
        print(f"summary written to {out}")
    return summary
