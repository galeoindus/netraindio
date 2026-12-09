# Setu — our own Indic translation engine

Setu (सेतु, "bridge") is a translation engine we own: our segmentation, our text
guards, our glossary, our quality gate, our cache, our evaluation harness. The
neural weights are an open-weight component underneath, the way a browser ships
with a rendering engine inside it.

Version 1.0.0 · Python 3.10+ · CPU only · 22 scheduled Indian languages + English

---

## 1. Why this exists

Wrapping a model in a CLI is not a product. On a 16-sentence business/government
trap set the raw model, given clean input, did this:

| Failure | Raw model |
|---|---|
| Numbers changed or dropped | 3 of 16 sentences wrong (₹1,20,000 crore, 90 items, 7.2%) |
| Glossary terms respected | 1 of 3 |
| Token leakage, script breakage | clean, but unchecked — nobody was watching |

Setu adds the layer that catches those, and then proves it with a measurement
instead of a claim.

## 2. What the engine does

```
text ──► segment ──► guard(mask) ──► model ──► restore ──► quality gate ──► text
             │            │                                    │
             │            └ glossary terms, numbers, links,     └ script, numbers,
             │              emails, handles, code spans           length, repetition,
             │                                                   glossary, leakage
             └ danda-aware splitter with abbreviation and
               decimal rules, 256-token safety net
                                    │
                              cache (SQLite, per segment)
```

Seven things we do that the bare model does not:

1. **Full numeric protection.** Every number is masked before translation —
   Indian grouping (`1,20,000`), paise, percentages, `₹`/`Rs.` amounts, dates,
   times — and restored exactly. The stock toolkit only masks numerals of four
   characters or more.
2. **Token variants understood on the way back.** The model sometimes writes a
   placeholder in Indic letters (`<आईडी901>`); restore accepts those, and also
   counts a value the model reproduced on its own.
3. **Layered fallback.** If full masking loses a token, we retry with a lighter
   mask that keeps only the glossary, so a required term is never silently
   dropped.
4. **Quality-driven re-decode.** A segment that lost a number is re-decoded with
   a wider beam and kept only if the number comes back.
5. **Glossary enforcement.** Terms are masked and replaced with the term you
   specified, so terminology is a contract, not a hope.
6. **Danda-aware segmentation.** `।` and `॥` end sentences; `Dr.`, `Rs.`,
   `A. P. J.`, `7.2` and `example.com` do not. A 700-character cap protects the
   256-token window.
7. **A quality gate on every segment.** Script purity, number fidelity, length
   ratio, 4-gram repetition, placeholder leakage, glossary adherence — a score
   and an issue list per segment, so a reviewer knows where to look first.

Plus: SQLite segment cache (repeat traffic is free), length-sorted batching, and
one model held in memory at a time so a 2 GB machine survives.

## 3. Measured results

16 English trap sentences (business, news, government register) stressing
numbers, currency, dates, links, emails, handles and glossary terms. Same
checkpoint, same beam width, one process. Hindi additionally uses
`data/glossary_hi.json`. Round-trip chrF compares a translation taken back to
English against the original sentence.

| Target | Mode | Numbers kept | Glossary kept | Round-trip chrF | Round-trip chrF++ |
|---|---|---|---|---|---|
| Hindi | raw model | 81.2% | 33.3% | 83.93 | 77.85 |
| Hindi | **Setu** | **100%** | **100%** | **86.01** | **80.82** |
| Tamil | raw model | 87.5% | — | 78.62 | 69.51 |
| Tamil | **Setu** | **100%** | — | **81.39** | **73.65** |
| Bengali | raw model | 81.2% | — | 81.53 | 74.10 |
| Bengali | **Setu** | **93.8%** | — | **85.68** | **79.69** |

Bengali keeps one number wrong out of sixteen: an honest gap, not a rounding
trick — the retry could not recover `90 items` in that sentence.

Raw JSON: `bench_hi.json`, `bench_ta.json`, `bench_bn.json` (produced by
`python -m setu bench`, see §6).

**What this is not.** The gold-reference Indian MT sets (IN22-Gen, IN22-Conv,
FLORES-200) are gated behind a Hugging Face login, so no human-reference chrF is
reported here. Round-trip chrF and trap pass-rates are reference-free proxies:
they measure fidelity and safety, not fluency. Treat them as a regression gate,
not as a leaderboard score.

## 4. What we studied, and what we took

| Source | Licence | What we took | What we rejected |
|---|---|---|---|
| **IndicTrans2** (AI4Bharat) — the weights we run | MIT, code and checkpoints | Distilled 200M is the only size that fits 2 GB; script unification; `eng_Latn`/`hin_Deva` tags | Its preprocessing stops at URLs, emails and long numerals — replaced by our guard |
| **IndicTransToolkit** | MIT | Placeholder mechanism, postprocess transliteration | Its plain-string placeholder restore — we accept Indic-letter variants instead |
| **indicMT** (IIT Bombay) | Apache-2.0 | One shared vocabulary + target tag is the right shape for a small model; int8 costs almost nothing (47.16 vs 47.15 chrF++ on IN22-Gen) | 170 MB CTranslate2 build — a strong next step, not yet wired in |
| **NLLB-200** | **CC-BY-NC-4.0** | Nothing usable | Not licensed for commercial use; excluded on purpose |
| **Bhashini / ULCA** | Govt terms, PoC-only | Nothing | Cannot be a production dependency; we run offline |
| **Project Anuvaad** | MIT | Glossary and translation-memory layering buys more perceived quality on real documents than a bigger model | Its server-side platform scope |
| **CTranslate2** | MIT | int8 quantisation as a measured default | Not applied yet (see §7) |

## 5. Install

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
```

`transformers` is pinned to 4.46.3: the 5.x line breaks `IndicTransToolkit`.
First run downloads about 1.6 GB of weights into `~/.cache/setu`
(override with `--model-dir` or `SETU_MODEL_DIR`).

## 6. Use

```bash
# one sentence
python -m setu translate --text "The meeting is at 11 am." --src en --tgt hi

# a file, structure preserved
python -m setu translate --file report.txt --src en --tgt ta --out report_ta.txt

# with a glossary and a quality report
python -m setu translate --file notice.txt --src en --tgt hi \
    --glossary data/glossary_hi.json --report report_quality.json

# machine-readable output (text + per-segment score and issues)
python -m setu translate --text "Pay ₹5,000 by 31/12/2026." --src en --tgt bn --json

# languages, tests, benchmark
python -m setu langs
python -m unittest discover -s tests -v
python -m setu bench --file data/traps_en.jsonl --langs hi,ta,bn --out bench.json
```

Python API:

```python
from setu import Engine

engine = Engine(glossary={"Finance Ministry": "वित्त मंत्रालय"})
result = engine.translate("The Finance Ministry has allocated ₹1,20,000 crore.", "en", "hi")
print(result.text)          # translation
print(result.score)         # 0-100 confidence
for seg in result.flagged:  # what a reviewer should read first
    print(seg.source, seg.issues)
engine.close()
```

## 7. Limits — read this before trusting it

- **Distilled 200M weights.** Good for news, business and government prose;
  weaker on idiom, rare jargon and low-resource languages. The 1B checkpoints
  need about 8 GB and are not used here.
- **Speed on 2 cores:** roughly 2–4 seconds per sentence. Masking makes inputs
  shorter, but retries cost time; a cached sentence is instant.
- **Indic-to-Indic goes through English**, so quality is two-stage. A direct
  Indic-Indic checkpoint is gated and was not used.
- **Quality score is mechanical**, not a human judgement: it flags risk, it does
  not certify meaning.
- **Not done yet:** CTranslate2 int8 conversion (should cut latency 3–4× and RAM
  to about 300 MB), a document pipeline (DOCX/PDF layout preservation), and a
  COMET-based gate.
- **Not verified here:** behaviour above 2 GB of input text per run, GPU
  execution, and any language outside the 26 tags listed by `setu langs`.

## 8. Layout

```
setu/
  langs.py       language registry, scripts, aliases
  segment.py     danda-aware sentence splitter
  guards.py      masking and restoration of numbers, links, terms, code
  quality.py     per-segment acceptance checks
  model.py       model backend: batching, beams, memory lifetime
  cache.py       SQLite segment cache
  engine.py      the pipeline
  benchmark.py   reference-free trap + round-trip benchmark
  evaluate.py    chrF harness for sets that have references
  metrics.py     chrF / chrF++ (sacrebleu when present)
  cli.py         command line
data/            trap test set, Hindi glossary
tests/           21 unit tests, no model needed
```

## 9. Licence and credit

Setu's code: MIT. Model weights: IndicTrans2 distilled checkpoints, MIT, by
AI4Bharat (IIT Madras); this build downloads the openly published
Rotary-IndicTrans2 mirrors so no Hugging Face login is needed. Keep their notices
when you redistribute. IndicTransToolkit is MIT as well.

The official `ai4bharat/*` repositories are gated: free to use, but a free
Hugging Face account and one click on "Agree" are required to download from them
directly.
