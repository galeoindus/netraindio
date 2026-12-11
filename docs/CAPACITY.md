# Cloudflare capacity and language-pack sizing

This project deliberately keeps its language data compact. A language pack is a data
unit, not a reservation that must be padded to fill a hosting limit.

## The limits that apply

The old 3 MB Free / 10 MB paid script-size figures are obsolete. Cloudflare's current
limits list a **64 MiB uncompressed script size** for the function bundle. The limit
applies to the complete deployed bundle, not to each language independently. Cloudflare
Pages separately documents a **25 MiB maximum for one static asset**.

- Workers limits: <https://developers.cloudflare.com/workers/platform/limits/>
- Pages limits: <https://developers.cloudflare.com/pages/platform/limits/>

The build now checks both constraints before it can produce a deployment directory:

- `scripts/build-bundle.mjs` measures the UTF-8 byte count of the complete function bundle
  and fails above 64 MiB.
- `scripts/build-languages.mjs` writes `public/packs/<code>.json` for every language, records each byte size and SHA-256 in `public/packs/manifest.json`, and fails if a pack exceeds 25 MiB.
- `scripts/build-pages.mjs` recursively copies nested assets (including `/packs/`), fails if any static file exceeds 25 MiB, and rechecks the `_worker.js` bundle before writing it.
- `test/pack-assets.test.mjs` checks all 41 files, their manifest sizes, checksums and schemas.

These checks are safety rails. They do not mean every language should consume 64 MiB.
Filling a pack with duplicated words, guessed translations or padding would make the
site slower and lower quality without adding useful language coverage.

## What the repository currently ships

- 41 language packs total.
- 14 `core` packs and 21 `partial` packs contain vocabulary; Sanskrit, Maithili and
  Konkani are short of the full table, so their concept forms are smaller by design.
- 6 `template` packs currently have no concept vocabulary. They now include the same full schema sections as the other packs (identity, orthography, alphabet status, phonology status, tokenization, syntax, morphology, semantics, transliteration, language identification, dialects, stopwords, idioms, compounds, examples, model/runtime details, quality, grammar, lexicon, phrases and numbers), but they are still not usable for meaningful translation until native-speaker-reviewed content is added.
- The shared concept table has 440 concepts. Pack-specific phrase, number, grammar,
  variant and language-identification data are stored alongside the pack.

Each generated `languages/<code>.json` is independently inspectable, and its compact static counterpart is published at `/packs/<code>.json`. `/packs/manifest.json` contains the URL, byte count, checksum and size-limit status for every pack. The complete runtime pack can also be fetched from `/api/language/<code>?full=1`. The default
`/api/language/<code>` response stays small and returns a summary/sample.

## Why language size is not the quality measure

A 25 MiB file full of arbitrary strings is not a translation model. Packs are not padded to their limit: each contains only project data that actually exists. The 64 MiB function bundle is a separate deployment limit. Each lexicon entry
must map to the right concept; grammatical rules must be correct; and common forms,
inflections, phrases and regional variants must be tested with fluent speakers. The
engine therefore reports missing vocabulary rather than creating forms from a related
language or guessing at an unknown word.

The shipped engine and language tables are first-party repository assets; there are no imported dictionary/corpus files or runtime translation-service dependencies. The current engine is a local dictionary-and-rules translator, not a neural model. It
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

The function is a single prebuilt module with generated language data. Per-language
reverse indexes and CJK segmentation tries are built lazily and cached in the running
isolate. The engine makes no external network request while translating. Keep the
lexicon and grammar data inside the pack; do not fetch third-party language files at
request time.
