"""chrF scoring without a dependency, plus an optional sacrebleu path."""

from __future__ import annotations

import math
from collections import Counter


def _ngrams(text: str, n: int) -> Counter:
    text = " ".join(text.split())
    return Counter(text[i : i + n] for i in range(max(0, len(text) - n + 1)))


def _f(prec: float, rec: float, beta: float = 2.0) -> float:
    if prec + rec == 0:
        return 0.0
    b2 = beta * beta
    return (1 + b2) * prec * rec / (b2 * prec + rec)


def sentence_chrf(hypothesis: str, reference: str, max_n: int = 6, beta: float = 2.0) -> float:
    """Character n-gram F-score, averaged over n-grams (chrF, Popović 2015)."""
    if not hypothesis or not reference:
        return 0.0
    scores = []
    for n in range(1, max_n + 1):
        h, r = _ngrams(hypothesis, n), _ngrams(reference, n)
        overlap = sum((h & r).values())
        total_h, total_r = sum(h.values()), sum(r.values())
        prec = overlap / total_h if total_h else 0.0
        rec = overlap / total_r if total_r else 0.0
        scores.append(_f(prec, rec, beta))
    return sum(scores) / len(scores) * 100


def corpus_chrf(hyps: list[str], refs: list[str]) -> float:
    """Corpus chrF: character n-gram statistics pooled over the whole set."""
    if not hyps or len(hyps) != len(refs):
        return 0.0
    scores = []
    for n in range(1, 7):
        h_all, r_all = Counter(), Counter()
        for h, r in zip(hyps, refs):
            h_all.update(_ngrams(h, n))
            r_all.update(_ngrams(r, n))
        overlap = sum((h_all & r_all).values())
        prec = overlap / sum(h_all.values()) if h_all else 0.0
        rec = overlap / sum(r_all.values()) if r_all else 0.0
        scores.append(_f(prec, rec))
    return sum(scores) / len(scores) * 100


def sacrebleu_chrf(hyps: list[str], refs: list[str]) -> float | None:
    try:
        from sacrebleu.metrics import CHRF

        return CHRF().corpus_score(hyps, [refs]).score
    except Exception:
        return None


def mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def stderr(values: list[float]) -> float:
    if len(values) < 2:
        return 0.0
    m = mean(values)
    var = sum((v - m) ** 2 for v in values) / (len(values) - 1)
    return math.sqrt(var / len(values))


def corpus_chrfpp(hyps: list[str], refs: list[str]) -> float:
    """chrF++ (char 6-gram + word 2-gram) via sacrebleu when available."""
    try:
        from sacrebleu.metrics import CHRF

        return CHRF(char_order=6, word_order=2).corpus_score(hyps, [refs]).score
    except Exception:
        return corpus_chrf(hyps, refs)
