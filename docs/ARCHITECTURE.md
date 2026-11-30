# Architecture

A translating system is a data problem wearing an interface. This document explains the four decisions that make netraindio work without a model, a vendor or a network call.

## 1. A shared concept space (`languages/_concepts.json`)

Every language pack is keyed by the same concept ids — `water`, `mother`, `go`, `good`, `i`. That single decision buys three things:

- **Direct translation between any two languages.** Hindi → Tamil resolves `पानी` to the concept `water` and then to `தண்ணீர்`. English is not a required hop; it is one pack among twenty-three.
- **Honest coverage.** If a pack has no entry for `water`, the gap is visible in the data, in the API and in the interface. Nothing is filled in at runtime.
- **One place to improve.** A correction to the Tamil word for "rain" is one cell in one table, and every route — translate, lookup, ask, CLI — picks it up after `npm run languages`.

76 concepts is deliberately small. A concept table that claims 50,000 entries and is wrong in a third of them is worse than one that says 76 and is right.

## 2. Packs generated, not hand-maintained (`scripts/build-languages.mjs`)

`languages/_index.json` holds the per-language facts (script, family, word order, punctuation, status). `languages/_concepts.json` holds the vocabulary. The build script crosses them and writes:

- `languages/<code>.json` — a pack a person can read and a reviewer can diff;
- `src/languages/packs.generated.js` — the same data as an ES module, imported at runtime.

Nothing is fetched at request time, so a cold Worker has every language already in memory.

`scripts/validate-languages.mjs` is the gate: required fields, known script, every form inside the script its language declares, and a warning when two concepts share a surface form (legitimate for `वह` = he/she/that, suspicious anywhere else). CI fails on an error and reports the warnings.

## 3. Six steps, each one inspectable (`src/translate/engine.js`)

```
normalise → analyse → transfer → reorder → render → score
```

- **normalise** (`src/nlp/text.js`): NFC, zero-width characters removed, danda folded to a full stop, whitespace collapsed. Lookups always run on this form.
- **analyse**: the source pack turns tokens into units — phrase (up to four words, longest first), concept, number, unknown. Phrases win, so `good morning` never becomes `good` + `morning`. A trailing `s` on an English word is tried as a plural so `books` still finds `book`.
- **transfer**: each unit is resolved in the target pack by concept id. A unit that cannot be resolved becomes `unknown` with a reason; it is never guessed.
- **reorder**: for verb-final targets, the verb unit moves to the end of the clause. One clause, one verb — the honest limit of what this vocabulary can carry.
- **render**: units are joined, punctuation is attached without a preceding space, and the target's punctuation convention is applied (`।` for Devanagari, Bengali, Gurmukhi, Gujarati, Odia; `؟` for Arabic-script targets).
- **score**: `coverage = translated / content units`, plus the unknown list.

Every step writes a `{ step, label, detail }` row into `trace`, and the interface renders that array directly. The CLI prints the same rows. There is no second implementation of the truth.

## 4. Identification from the data we already have (`src/nlp/identify.js`)

Two signals, cheapest first:

1. **Script.** Unicode alone narrows the field: Tamil, Telugu, Kannada, Malayalam, Gujarati, Gurmukhi, Odia and Ol Chiki each map to exactly one scheduled language.
2. **Vocabulary.** Devanagari is shared by eight packs, Bengali by three, Arabic by three. For those, every candidate pack scores the text against its own lexicon and phrases, and the winner's margin becomes the confidence.

When there is no vocabulary evidence at all, the function returns `method: "script-default"` and a confidence below 0.5 — it says it is guessing instead of sounding sure. `GET /api/detect` exposes the same numbers.

## What was removed, and why

This repository used to be an agentic workbench: a kernel, an event log, tool registry, subagents, a plan gate and three model backends. All of it is gone. A translating system that answers from its own data does not need a planner, an approval gate or a model binding — keeping them would have been weight that never fires. The parts worth keeping were the habits: a trace for every step, a trust footer that admits what was not done, and a single generated bundle for deployment.

`docs/LANGUAGES.md` covers the data model in detail. `docs/EXTENDING.md` is the how-to for adding a language or a word.
