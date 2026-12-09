# Cloudflare capacity and language-pack sizing

This project deliberately keeps its language data compact. A language pack is a data
unit, not a reservation that must be padded to fill a hosting limit.

## The limits that apply

The old 3 MB Free / 10 MB paid Worker-size figures are obsolete. Cloudflare's current
Workers limits list a **64 MiB uncompressed Worker script size**. The limit applies to
the complete deployed Worker bundle, not to each language independently. Cloudflare
Pages separately documents a **25 MiB maximum for one static asset**.

- Workers limits: <https://developers.cloudflare.com/workers/platform/limits/>
- Pages limits: <https://developers.cloudflare.com/pages/platform/limits/>

The build now checks both constraints before it can produce a deployment directory:

- `scripts/build-worker.mjs` measures the UTF-8 byte count of the complete Worker bundle
  and fails above 64 MiB.
- `scripts/build-pages.mjs` fails if any static file exceeds 25 MiB and rechecks the
  `_worker.js` bundle before writing it.

These checks are safety rails. They do not mean every language should consume 64 MiB.
Filling a pack with duplicated words, guessed translations or padding would make the
site slower and lower quality without adding useful language coverage.

## What the repository currently ships

- 35 language packs total.
- 15 `core` packs and 14 `partial` packs contain vocabulary.
- 6 `template` packs currently have no concept vocabulary; they provide metadata and
  a place for native-speaker contributions, not full translation coverage.
- The shared concept table has 307 concepts. Pack-specific phrase, number, grammar,
  variant and language-identification data are stored alongside the pack.

Each generated `languages/<code>.json` is independently inspectable. The complete
runtime pack can also be fetched from `/api/language/<code>?full=1`. The default
`/api/language/<code>` response stays small and returns a summary/sample.

## Why language size is not the quality measure

A 64 MiB file full of arbitrary strings is not a translation model. Each lexicon entry
must map to the right concept; grammatical rules must be correct; and common forms,
inflections, phrases and regional variants must be tested with fluent speakers. The
engine therefore reports missing vocabulary rather than creating forms from a related
language or guessing at an unknown word.

The current engine is a local dictionary-and-rules translator, not a neural model. It
can be improved in layers without introducing a vendor API:

1. Add reviewed entries to `languages/_concepts.json` and phrases to the phrase table.
2. Add language-specific grammar, morphology and inflection rules only when supported
   by examples and native-speaker review.
3. Expand the source-language signal lists in `languages/_signals.json`; these signals
   aid language identification only and are not treated as translation words.
4. Add corpus-based regression tests for each language and each important language pair.
5. If broad free-text translation is needed, train and bundle a model locally. Model
   weights, runtime memory, CPU time and license constraints then become the real
   sizing questions; a JSON dictionary is not a substitute for that model.

## Performance strategy

The Worker is a single prebuilt module with generated language data. Per-language
reverse indexes and CJK segmentation tries are built lazily and cached in the Worker
isolate. The engine makes no external network request while translating. Keep the
lexicon and grammar data inside the pack; do not fetch third-party language files at
request time.
