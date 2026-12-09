# Architecture

A translating system is a data problem wearing an interface. This document explains the four decisions that make netraindio work without a model, a vendor or a network call.

## 1. A shared concept space (`languages/_concepts.json`)

Every language pack is keyed by the same concept ids — `water`, `mother`, `go`, `good`, `i`. That single decision buys three things:

- **Direct translation between any two languages.** Hindi → Tamil resolves `पानी` to the concept `water` and then to `தண்ணீர்`. English is not a required hop; it is one pack among thirty-five.
- **Honest coverage.** If a pack has no entry for `water`, the gap is visible in the data, in the API and in the interface. Nothing is filled in at runtime.
- **One place to improve.** A correction to the Tamil word for "rain" is one cell in one table, and every route — translate, lookup, ask, CLI — picks it up after `npm run languages`.

86 concepts is deliberately small. A concept table that claims 50,000 entries and is wrong in a third of them is worse than one that says 83 and is right.

Two kinds of word sit deliberately outside the concept space, because they are not vocabulary: a **name** (carried by sound, never translated) and a **copula or case marker** (grammar). Both are data files of their own — `languages/_names.json` and `languages/_grammar.json` — and both are described below.

## 2. Packs generated, not hand-maintained (`scripts/build-languages.mjs`)

`languages/_index.json` holds the per-language facts (script, family, word order, punctuation, status). `languages/_concepts.json` holds the vocabulary. The build script crosses them and writes:

- `languages/<code>.json` — a pack a person can read and a reviewer can diff;
- `src/languages/packs.generated.js` — the same data as an ES module, imported at runtime.

Nothing is fetched at request time, so a cold Worker has every language already in memory.

`scripts/validate-languages.mjs` is the gate: required fields, known script, every form inside the script its language declares, and a warning when two concepts share a surface form (legitimate for `वह` = he/she/that, suspicious anywhere else). CI fails on an error and reports the warnings.

## 3. The pipeline, each step inspectable (`src/translate/engine.js`)

```
normalise → analyse → grammar → transfer → reorder → render → score
```

- **normalise** (`src/nlp/text.js`): NFC, zero-width characters removed, danda folded to a full stop, whitespace collapsed. Lookups always run on this form.
- **analyse**: the source pack turns tokens into units — phrase (up to four words, longest first), concept, number, unknown. Phrases win, so `good morning` never becomes `good` + `morning`. A trailing `s` on an English word is tried as a plural so `books` still finds `book`.
- **grammar** (`src/translate/grammar.js`): the copula and the case markers are fitted to the target. `is` becomes `है` at the end of a nominal predicate, or is dropped when a main verb is present (`I am going`), or is not written at all in Tamil, Telugu, Kannada and Malayalam. An English preposition becomes the target's marker — `to school` → `स्कूल को`, `பள்ளிக்கு`. A language with no row in `languages/_grammar.json` is left word by word, and the result says so.
- **transfer**: each unit is resolved in the target pack by concept id. A name is carried instead: the gazetteer's native form if it has one, otherwise a transliteration into the target script (`src/nlp/translit.js`). A unit that cannot be resolved becomes `unknown` with a reason; it is never guessed.
- **reorder**: for verb-final targets, the verb unit moves to the end of the clause; for an SVO target coming from an SOV source, it moves back out. One clause, one verb — the honest limit of what this vocabulary can carry.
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

## 6. The same engine in the tab (`scripts/build-client.mjs`, `public/sw.js`)

A second implementation of the pipeline would eventually disagree with the first one, and the disagreement would be invisible until a user saw two different answers. So the page does not get a second implementation: `npm run build:client` copies `src/nlp`, `src/languages` and `src/translate` to `public/engine/` byte for byte, with a one-line banner, and the page imports them.

That makes three things true at once:

1. **Nothing leaves the device.** `translate()` runs in the tab; there is no request to intercept and no text to log.
2. **It works with the network off.** `public/sw.js` precaches the shell and the engine on first visit. A navigation is network-first with the cached shell as the fallback, an API GET is network-first with its last good response as the fallback, and every other asset is cache-first and refreshed in the background.
3. **The API is not a second-class path.** If the modules fail to load — an old cached asset, a browser without module support — every call falls back to `/api/translate` exactly as before, and the catalogue comes from `/api/languages`.

`public/engine/` is committed so a deploy needs no build step, and CI rebuilds it and fails on any drift, the same guard the generated language packs have.

## What was removed, and why

This repository used to be an agentic workbench: a kernel, an event log, tool registry, subagents, a plan gate and three model backends. All of it is gone. A translating system that answers from its own data does not need a planner, an approval gate or a model binding — keeping them would have been weight that never fires. The parts worth keeping were the habits: a trace for every step, a trust footer that admits what was not done, and a single generated bundle for deployment.

`docs/LANGUAGES.md` covers the data model in detail. `docs/EXTENDING.md` is the how-to for adding a language or a word.
