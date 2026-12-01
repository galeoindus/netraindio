# How much language data fits in 1 GB — and in 10 GB

You asked what can be stored inside 1 GB or 10 GB. Here is the arithmetic for this repository, measured, not estimated.

## What the repository holds today

| File | Bytes | What is in it |
|---|---|---|
| `languages/_concepts.json` | 174 KB | 307 concepts × 4,912 language cells |
| `languages/_names.json` | 25 KB | 214 people + 140 places |
| `languages/_grammar.json` | 6 KB | copula and case markers, 29 languages |
| `languages/<code>.json` (35 packs) | 378 KB | the same data, one file per language |
| `src/languages/packs.generated.js` | 401 KB | what the runtime imports |
| `dist/worker.js` (whole site) | 317 KB | engine + data + interface, one file |

So the entire translating system — 307 concepts in 16 Indian languages plus 12 world languages, 29 phrases, 29 numbers, 354 names, grammar for 29 languages — is **under 400 KB**. A single photograph is larger.

## The cost of one cell

4,912 cells occupy 174,199 bytes: **about 35 bytes per translated word**. Indic scripts are three bytes per character in UTF-8, and a typical entry is `"water":"पानी"` plus its share of the JSON punctuation.

That gives a straight answer to your question:

| Budget | Cells that fit | Concepts across 16 languages | Across 35 languages |
|---|---|---|---|
| 1 MB | ~30,000 | ~1,900 | ~860 |
| 10 MB | ~300,000 | ~19,000 | ~8,600 |
| 1 GB | ~30 million | ~1.9 million | ~860,000 |
| 10 GB | ~300 million | ~19 million | ~8.6 million |

## Why 1 GB is not the constraint

Two limits matter more than disk:

1. **The runtime.** A Cloudflare Worker may carry 3 MB of script on the free plan and 10 MB compressed on the paid plan. 1 GB of lexicon cannot travel in the bundle, whatever the disk allows. A lexicon that big has to be sharded — one file per language, fetched when a language is chosen — and the compact core stays in the bundle. The build already separates the two: `CORE_CONCEPTS` in `packs.generated.js` is the set every core pack must carry, and everything else is the extended tier that a shard can serve.
2. **Verification.** Every cell is a claim that *this* is the right word in *that* language. The reason this repository has 307 concepts and not 19,000 is not storage — it is that each one was written down deliberately, and a wrong cell is worse than a missing one. A 1 GB lexicon is roughly 30 million such claims. That is not a build problem, it is a staffing problem: native speakers, per language, checking cells.

So the honest answer is: **the structure now scales to 10 GB; the vocabulary does not fill it yet, and should not pretend to.** The system reports every gap instead of inventing a form, which is what makes a large table safe to grow into.

## What the next step would look like

When the extended vocabulary outgrows the bundle:

1. `scripts/build-languages.mjs` writes `languages/<code>.json` (already), plus `public/lexicon/<code>.json` holding only the extended tier.
2. The Worker keeps the core tier and answers from it; `/api/lexicon/:code` serves the shard.
3. The browser fetches one shard when a target language is chosen, caches it, and the engine swaps it in — the same interface, one more data source.
4. `npm run audit` reports core and extended coverage separately, so a shard that is only half-filled is visible before it ships.

That is a change of two files and one route, because the data model already separates "what every pack promises" from "what it has grown to include".
