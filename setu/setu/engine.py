"""The engine: segmentation -> guards -> translation -> restore -> quality gate."""

from __future__ import annotations

import hashlib
import json
import time
from dataclasses import dataclass, field

from . import segment as segmod
from .cache import Cache
from .guards import Guard
from .langs import resolve
from .model import DEFAULT_CACHE, Backend
from .quality import check, check_glossary

ENGINE_SIGNATURE = "setu-1.1-guard2"


@dataclass
class Segment:
    source: str
    target: str
    score: int = 100
    issues: list[str] = field(default_factory=list)
    cached: bool = False

    def as_dict(self) -> dict:
        return {
            "source": self.source,
            "target": self.target,
            "score": self.score,
            "issues": self.issues,
            "cached": self.cached,
        }


@dataclass
class TranslationResult:
    text: str
    src: str
    tgt: str
    segments: list[Segment] = field(default_factory=list)
    seconds: float = 0.0
    cache_hits: int = 0

    @property
    def score(self) -> int:
        if not self.segments:
            return 100
        return min(s.score for s in self.segments)

    @property
    def flagged(self) -> list[Segment]:
        return [s for s in self.segments if s.score < 80]

    def report(self) -> dict:
        return {
            "src": self.src,
            "tgt": self.tgt,
            "score": self.score,
            "seconds": round(self.seconds, 2),
            "cache_hits": self.cache_hits,
            "flagged": len(self.flagged),
            "segments": [s.as_dict() for s in self.segments],
        }


class Engine:
    def __init__(self, model_dir: str | None = None, glossary: dict[str, str] | None = None,
                 protect_numbers: bool = True, use_cache: bool = True,
                 batch_size: int = 8, beams: int = 1, threads: int | None = None,
                 verify: bool = True, log=None):
        self.guard = Guard(protect_numbers=protect_numbers, glossary=glossary)
        self.backend = Backend(
            model_dir=model_dir or DEFAULT_CACHE,
            batch_size=batch_size, beams=beams, threads=threads, log=log,
        )
        self.use_cache = use_cache
        self.cache = Cache() if use_cache else None
        self.verify = verify
        self.log = log or (lambda *a: None)
        sig = json.dumps(
            [ENGINE_SIGNATURE, protect_numbers, sorted((glossary or {}).items()), beams]
        )
        self.signature = hashlib.sha1(sig.encode()).hexdigest()[:12]

    # ------------------------------------------------------------------
    def _translate_segments(self, sources: list[str], src_tag: str, tgt_tag: str
                            ) -> tuple[list[str], list[bool]]:
        masked = [self.guard.mask(s) for s in sources]
        results: list[str | None] = [None] * len(sources)
        cached: list[bool] = [False] * len(sources)
        todo: list[int] = []

        for i, m in enumerate(masked):
            if self.cache is not None:
                key = self.cache.key(m.text, src_tag, tgt_tag, self.signature)
                hit = self.cache.get(key)
                if hit is not None:
                    results[i] = hit
                    cached[i] = True
                    continue
            todo.append(i)

        if todo:
            batch = [masked[i].text for i in todo]
            out = self.backend.translate(batch, src_tag, tgt_tag)
            for pos, i in enumerate(todo):
                results[i] = out[pos]

        # restore protected spans; a lost token means we retry that segment plain
        restored: list[str] = []
        retry: list[int] = []
        for i, m in enumerate(masked):
            text, missing = m.restore(results[i] or "")
            if missing:
                retry.append(i)
                restored.append(text)
            else:
                restored.append(text)
                if self.cache is not None and not cached[i]:
                    self.cache.put(
                        self.cache.key(m.text, src_tag, tgt_tag, self.signature), results[i] or ""
                    )

        if retry:
            # Full masking lost a token. Fall back to a *lighter* mask that keeps
            # only the glossary terms, so a required term is never silently
            # dropped; numbers go back to the model, which usually keeps them.
            self.log(f"{len(retry)} segment(s) lost a protected span, retrying with glossary only")
            light = Guard(protect_numbers=False, protect_code=False,
                          glossary=self.guard.glossary)
            lm = [light.mask(sources[i]) for i in retry]
            out = self.backend.translate([m.text for m in lm], src_tag, tgt_tag)
            still_lost = set()
            for pos, i in enumerate(retry):
                text, missing = lm[pos].restore(out[pos])
                restored[i] = text
                if missing:
                    still_lost.add(i)
            self._lost_spans = still_lost
        else:
            self._lost_spans = set()

        return restored, cached

    # ------------------------------------------------------------------
    def translate(self, text: str, src: str, tgt: str) -> TranslationResult:
        src_tag, tgt_tag = resolve(src), resolve(tgt)
        t0 = time.time()
        result = TranslationResult(text=text, src=src_tag, tgt=tgt_tag)

        if src_tag == tgt_tag or not text.strip():
            result.text = text
            result.seconds = time.time() - t0
            return result

        lines = text.split("\n")
        per_line: list[list[int]] = []  # segment indexes belonging to each line
        all_sources: list[str] = []
        for idx, line in enumerate(lines):
            if not line.strip():
                per_line.append([])
                continue
            pieces = segmod.split(line)
            start = len(all_sources)
            all_sources.extend(pieces)
            per_line.append(list(range(start, len(all_sources))))

        targets, cached_flags = self._translate_segments(all_sources, src_tag, tgt_tag)

        for i, (s, t) in enumerate(zip(all_sources, targets)):
            seg = Segment(source=s, target=t, cached=cached_flags[i])
            if self.verify:
                rep = check(s, t, tgt_tag)
                gterms = [v for k, v in self.guard.glossary.items() if k in s]
                if gterms:
                    rep2 = check_glossary(t, gterms)
                    rep.issues.extend(rep2.issues)
                    rep.score = min(rep.score, rep2.score)
                seg.score, seg.issues = max(0, rep.score), rep.issues
                if i in getattr(self, "_lost_spans", set()):
                    seg.issues.append("protected_span_lost")
                    seg.score = min(seg.score, 78)
            result.segments.append(seg)

        rebuilt = []
        for idx, ids in enumerate(per_line):
            if not ids:
                rebuilt.append(lines[idx])
            else:
                rebuilt.append(" ".join(result.segments[i].target for i in ids))

        result.text = "\n".join(rebuilt)

        # Second pass: a segment that lost a number gets re-decoded with a wider
        # beam, which is the cheapest known fix for dropped numerals. Only
        # flagged segments pay for it.
        lost = [i for i, seg in enumerate(result.segments) if "number_lost" in seg.issues]
        if lost and self.backend.beams < 4:
            plain = [result.segments[i].source for i in lost]
            masks = [self.guard.mask(p) for p in plain]
            old = self.backend.beams
            self.backend.beams = 4
            try:
                raw_out = self.backend.translate([m.text for m in masks], src_tag, tgt_tag)
            finally:
                self.backend.beams = old
            retry = [m.restore(r)[0] for m, r in zip(masks, raw_out)]
            for pos, i in enumerate(lost):
                rep = check(result.segments[i].source, retry[pos], tgt_tag)
                if "number_lost" not in rep.issues:
                    result.segments[i].target = retry[pos]
                    result.segments[i].score = max(0, rep.score)
                    result.segments[i].issues = rep.issues

        result.text = "\n".join(
            " ".join(result.segments[i].target for i in ids) if ids else lines[idx]
            for idx, ids in enumerate(per_line)
        )
        result.seconds = time.time() - t0
        result.cache_hits = sum(1 for c in cached_flags if c)
        return result

    def translate_lines(self, lines: list[str], src: str, tgt: str) -> TranslationResult:
        return self.translate("\n".join(lines), src, tgt)

    def close(self):
        self.backend.unload()
        if self.cache is not None:
            self.cache.close()
