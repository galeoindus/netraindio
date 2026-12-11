# Architecture

A translating system is a data problem wearing an interface. This document explains the four decisions that make netraindio work without a model, a vendor or a network call.

## 1. A shared concept space (`languages/_concepts.json`)

Every language pack is keyed by the same concept ids — `water`, `mother`, `go`, `good`, `i`. That single decision buys three things:

- **Direct translation between any two languages.** Hindi → Tamil resolves `पानी` to the concept `water` and then to `தண்ணீர்`. English is not a required hop; it is one pack among thirty-five.
- **Honest coverage.** If a pack has no entry for `water`, the gap is visible in the data, in the API and in the interface. Nothing is filled in at runtime.
- **One place to improve.** A correction to the Tamil word for "rain" is one cell in one table, and every route — translate, lookup, ask, CLI — picks it up after `npm run languages`.

440 concepts is deliberately small next to a dictionary, and deliberately shared: every pack answers the same ids, so Hindi → Tamil never passes through English. A table that claims 50,000 entries and is wrong in a third of them is worse than one that says 440 and is right in all of them.

Two kinds of word sit deliberately outside the concept space, because they are not vocabulary: a **name** (carried by sound, never translated) and a **copula or case marker** (grammar). Both are data files of their own — `languages/_names.json` and `languages/_grammar.json` — and both are described below.

## 2. Packs generated, not hand-maintained (`scripts/build-languages.mjs`)

`languages/_index.json` holds the per-language facts (script, family, word order, punctuation, status). `languages/_concepts.json` holds the vocabulary. The build script crosses them and writes:

- `languages/<code>.json` — a readable source export per language;
- `public/packs/<code>.json` — a compact, independently cacheable static asset per language;
- `public/packs/manifest.json` — byte size, SHA-256, URL, status and 25 MiB validation per pack;
- `src/languages/packs.generated.js` — the same pack data as an ES module imported by the local engine.

Nothing is fetched at request time for translation: the published function and the browser-native build import the same generated data. The browser uses the same engine locally, so translation does not need an `/api/translate` round-trip. Independent `/packs/<code>.json` files are optional downloads and are cached by the service worker on demand.

`scripts/validate-languages.mjs` is the gate: required fields, known script, every form inside the script its language declares, and a warning when two concepts share a surface form (legitimate for `वह` = he/she/that, suspicious anywhere else). CI fails on an error and reports the warnings.

## 3. The pipeline, each step inspectable (`src/translate/engine.js`)

```
normalise → analyse → grammar → transfer (concept + morphology) → reorder → render → score
```

- **normalise** (`src/nlp/text.js`): NFC, zero-width characters removed, danda folded to a full stop, whitespace collapsed. Lookups always run on this form.
- **analyse**: the source pack turns tokens into units — phrase (up to four words, longest first), concept, number, unknown. Phrases win, so `good morning` never becomes `good` + `morning`. A trailing `s` on an English word is tried as a plural so `books` still finds `book`, and a long word is taken apart with English's own rules (`src/nlp/derive.js`): a negating prefix, `-ly`, `-er`/`-est`, `-ness`, `-ship`, two words joined. A piece is only used when the pack really has it, so `unhappy` is नहीं + खुश and `toothbrush` stays unknown.
- **grammar** (`src/translate/grammar.js`): the copula and the case markers are fitted to the target. `is` becomes `है` at the end of a nominal predicate, or is dropped when a main verb is present (`I am going`), or is not written at all in Tamil, Telugu, Kannada and Malayalam. An English preposition becomes the target's marker — `to school` → `स्कूल को`, `பள்ளிக்கு`. A language with no row in `languages/_grammar.json` is left word by word, and the result says so.
- **transfer**: each unit is resolved in the target pack by concept id. A name is carried instead: the gazetteer's native form if it has one, otherwise a transliteration into the target script (`src/nlp/translit.js`). A verb carries the clause's person, gender and aspect from the grammar step, and `src/translate/morphology.js` turns the pack's dictionary form into the form that clause needs — `जाना` → `जाता हूँ`, `যাওয়া` → `যাচ্ছি`, `जानु` → `जाँदै छु` — from `languages/_morphology.json`. A unit that cannot be resolved becomes `unknown` with a reason; it is never guessed.
- **reorder**: for verb-final targets, the verb unit moves to the end of the clause; for an SVO target coming from an SOV source, it moves back out. One clause, one verb — the honest limit of what this vocabulary can carry. Three clause passes then run in order: the comparison (the base takes the comparative marker and moves in front of the adjective), the negation (before the verb in Hindi, after it in Bengali), and the question word (immediately before the verb in a verb-final language).
- **render**: units are joined, punctuation is attached without a preceding space, and the target's punctuation convention is applied (`।` for Devanagari, Bengali, Gurmukhi, Gujarati, Odia; `؟` for Arabic-script targets).
- **score**: `coverage = translated / content units`, plus the unknown list.

Seven stages, six trace rows. `normalise` is folded into the first `analyse` row and `score` is reported as the result's `coverage` and `unknown` arrays rather than as a step, because it measures the other steps instead of doing work of its own. Every other stage writes a `{ step, label, detail }` row into `trace`, and the interface renders that array directly. The CLI prints the same rows. There is no second implementation of the truth.

## 4. Names are carried, not translated (`src/nlp/names.js`)

A name has no concept id, so the concept space cannot hold it — but leaving `Bhola` in Latin script inside a Hindi sentence is the defect a reader sees first. The rule is one sentence long: **a name keeps its sound and changes only its script.**

- `languages/_names.json` stores one canonical roman spelling per name (`bhola → bholaa`) plus, for a place whose native name differs, its form per language (India is भारत, not इंडिया).
- `src/nlp/translit.js` rewrites that roman spelling into any installed script and reads it back out again, so भोला → போலா works without an English hop. Tamil writes long e/o and does not end a word on a bare inherent vowel; Urdu writes consonants and long vowels only. Those are the rules the tables encode.
- Recognition is three signals, cheapest first: a gazetteer hit, a capital letter mid-sentence, or the word after *name* / *नाम* / *பெயர்*. A capitalised unknown word at the start of a sentence is a name too — a concept would have matched already.

The result lists every name it carried, with the method (`native` or `transliterated`), so a reader can see what happened rather than trusting it.

## 5. Identification from the data we already have (`src/nlp/identify.js`)

Two signals, cheapest first:

1. **Script.** Unicode alone narrows the field: Tamil, Telugu, Kannada, Malayalam, Gujarati, Gurmukhi, Odia and Ol Chiki each map to exactly one scheduled language.
2. **Vocabulary.** Devanagari is shared by eight packs, Bengali by three, Arabic by three. For those, every candidate pack scores the text against its own lexicon and phrases, and the winner's margin becomes the confidence.

When there is no vocabulary evidence at all, the function returns `method: "script-default"` and a confidence below 0.5 — it says it is guessing instead of sounding sure. `GET /api/detect` exposes the same numbers.

## 6. The command router (`src/agent/workbench.js`)

The module behind `POST /api/agent` and `npm run agent` is a deterministic command router, not an LLM wrapper and not an agent. It reads a bounded command, selects one repository-owned tool (translation, identification, lookup, catalogue, pack inspection), runs it, and returns the tool's own result with a step list. There is no model, no key, no vendor SDK, and no fallback to a remote service when a command is not understood — it says it did not understand.

Version 4.5 removes this from the interface. A planner that chooses among four local tools is not what the product is, and the page no longer says it is: the command box in the interface calls `src/translate/understand.js` directly. The router stays because the API and the CLI are genuinely useful, and because its tests are the specification for what the four tools do.

The independent pack schema records identity, orthography, alphabet, phonology, tokenization, syntax, morphology, semantics, transliteration, language-identification signals, dialects, stopwords, idioms, compounds, sentence examples, model/runtime declaration, content counts, coverage and review state. A field marked `not-implemented` or `awaiting-reviewed-native-vocabulary` is deliberately explicit; no synthetic morphology or dictionary entries are inserted. Every `/packs/<code>.json` file is compact, separately downloadable, checksummed in `manifest.json`, and checked against the 25 MiB Cloudflare per-asset maximum.

The six template packs (Dogri, Sindhi, Kashmiri, Manipuri, Bodo and Santali) now carry the same full schema as the other languages, including their script and metadata. Their lexicons remain empty until real entries are reviewed and added to the project tables. A schema-complete file is not the same thing as a translation-complete language.

`docs/LANGUAGES.md` covers the data model in detail. `docs/EXTENDING.md` is the how-to for adding a language or a word.
