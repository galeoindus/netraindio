"""Evaluation harness: the naive model path against the full Setu pipeline.

Same checkpoint, same test set, same beam width. The only difference is
everything Setu adds around the model, so any gap is attributable to the
pipeline and not to the weights.
"""

from __future__ import annotations

import json
import re
import time

from . import segment as segmod
from .engine import Engine
from .langs import in_script, script_of
from .metrics import corpus_chrf, sentence_chrf
from .quality import _numbers

_NUM = re.compile(r"\d+(?:[.,]\d+)*")


def load_testset(path: str, lang: str, limit: int = 0) -> list[dict]:
    rows = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            if lang and row.get("tgt") and row["tgt"] != lang:
                continue
            rows.append(row)
            if limit and len(rows) >= limit:
                break
    return rows


def _script_purity(text: str, tag: str) -> float:
    letters = [c for c in text if c.isalpha()]
    if not letters:
        return 1.0
    return sum(1 for c in letters if in_script(c, script_of(tag))) / len(letters)


def _number_ok(source: str, target: str) -> bool:
    want = _numbers(source)
    if not want:
        return True
    got = _numbers(target)
    return all(n in got for n in want)


def raw_translate(engine: Engine, rows: list[dict], tgt_tag: str) -> list[str]:
    """The baseline everyone ships: split, send, join. No guards, no gate."""
    sents = []
    for row in rows:
        sents.extend(segmod.split(row["source"]))
    out = engine.backend.translate(sents, "eng_Latn", tgt_tag)
    # reassemble in the original sentence counts
    result, pos = [], 0
    for row in rows:
        n = len(segmod.split(row["source"]))
        result.append(" ".join(out[pos : pos + n]))
        pos += n
    return result


def setu_translate(engine: Engine, rows: list[dict], tgt_tag: str) -> list[str]:
    return [engine.translate(r["source"], "eng_Latn", tgt_tag).text for r in rows]


def run_eval(testset: str, langs: list[str], limit: int = 0, model_dir=None,
             modes=("raw", "setu"), out: str | None = None, beams: int = 1) -> int:
    engine = Engine(model_dir=model_dir, beams=beams, log=lambda m: print(m))
    table = []
    try:
        for lang in langs:
            rows = load_testset(testset, lang, limit)
            if not rows:
                print(f"no rows for {lang}")
                continue
            refs = [r["reference"] for r in rows]
            line = {"lang": lang, "n": len(rows)}
            for mode in modes:
                t0 = time.time()
                hyps = (
                    raw_translate(engine, rows, lang)
                    if mode == "raw"
                    else setu_translate(engine, rows, lang)
                )
                elapsed = time.time() - t0
                line[mode] = {
                    "chrf": corpus_chrf(hyps, refs),
                    "sent_chrf": sum(
                        sentence_chrf(h, r) for h, r in zip(hyps, refs)
                    ) / len(rows),
                    "numbers": sum(_number_ok(r["source"], h) for r, h in zip(rows, hyps)) / len(rows) * 100,
                    "script": sum(_script_purity(h, lang) for h in hyps) / len(rows) * 100,
                    "sec": elapsed,
                }
            table.append(line)
            print(json.dumps(line, ensure_ascii=False))
    finally:
        engine.close()

    if out:
        write_markdown(table, modes, out)
        print(f"report written to {out}")
    return 0


def write_markdown(table: list[dict], modes, out: str):
    names = {"raw": "Raw model", "setu": "Setu engine"}
    lines = ["# Setu evaluation", "", "| Language | Segments |"]
    header = "|---|"
    for m in modes:
        lines[2] += f" {names.get(m, m)} chrF |"
        header += "---|"
    lines[3] = header
    body = []
    for row in table:
        cells = [row["lang"], str(row["n"])]
        for m in modes:
            cells.append(f"{row[m]['chrf']:.2f}")
        body.append("| " + " | ".join(cells) + " |")
    lines.extend(body)
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
