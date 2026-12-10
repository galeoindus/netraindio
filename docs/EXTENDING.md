# Extending the system

Five jobs, in order of how often you will do them.

## Add a word

The short path, for one word:

```bash
npm run add-word -- --list doi                                  # what the pack is missing
npm run add-word -- --lang doi --concept water --form पानी       # add one
npm run languages && npm run validate && npm test
```

It writes to the table the build actually reads (the shared concept table for an Indian
language, `_world.json` for a language outside India), refuses a form written in the
wrong script before anything is saved, and refuses a concept the table does not have.
That is how a template pack stops being a template: a speaker adds words, one at a time.

The long path, when you are adding many:

1. Open `languages/_concepts.json`.
2. Find the concept row (or add one: `{ "id": "father-in-law", "en": "father-in-law", "pos": "noun", "forms": {} }`).
3. Add a form to `forms` for each language you can vouch for.
4. Rebuild and check:

```bash
npm run languages      # regenerates languages/*.json and the runtime module
npm run validate       # fails if a form is in the wrong script
npm test               # coverage assertions move with the data
```

Rules the validator enforces:

- The form must sit in the script the language declares in `_index.json`. A Bengali string inside the Devanagari range is an error, not a warning.
- `pos` must be one of `pron`, `poss`, `noun`, `verb`, `adj`, `adv` (the list lives in `_concepts.json` under `meta.posValues`).
- An empty string is an error; **omit the cell** if you do not know the word.
- A `core` pack must carry every concept. A hole in a core pack is an error, not a warning.

## Add a name

A person or a place is one line in `languages/_names.json`. It then works in all 41 packs.

```json
"people": { "bhola": "bholaa" }
```

1. Write the roman spelling using the scheme at the top of the file: long vowels doubled (`aa`, `ii`, `uu`), retroflex in capitals (`T Th D Dh N`), a final inherent vowel written out.
2. Run `node scripts/build-languages.mjs` and try it: `node scripts/translate.mjs "Bhola" --to ta` → போலா.

A place whose native name is not a transliteration of the English word lists its forms:

```json
"india": { "roman": "bhaarata", "forms": { "hi": "भारत", "ta": "இந்தியா" } }
```

Every form is script-checked against that language, so a Devanagari string in the Tamil slot fails the build.

## Add grammar for a language

Open `languages/_grammar.json` and add the copula and the markers you are sure of. Omit what you are not sure of — a missing marker means the preposition stays untranslated, which is honest; a wrong marker is not.

```json
"hi": { "copula": "है", "post": { "dat": "को", "loc": "में" } }
```

- `"copula": ""` means the language does not write one (Tamil, Telugu, Kannada, Malayalam, Russian).
- `"join": true` writes the marker onto the word, as Tamil does: `பள்ளிக்கு`.
- Roles: `dat` to, `loc` in/at/on, `abl` from, `com` with, `ben` for, `gen` of.

## Read the coverage audit

```bash
npm run audit            # one row per pack: concepts, phrases, numbers, markers, copula
npm run audit -- --strict  # exit 1 if a core pack has a gap
```

The audit is the honest answer to "is this language finished?" — it counts what the data holds, not what the status label claims.

## Add a language

1. Add a row to `languages/_index.json`:

```json
{ "code": "bho", "name": "Bhojpuri", "native": "भोजपुरी", "script": "Deva",
  "direction": "ltr", "family": "Indo-Aryan", "wordOrder": "SOV",
  "punctuation": "danda", "status": "template", "region": "Bihar, Uttar Pradesh" }
```

2. If the script is new to the system, add its Unicode ranges to `RANGES` in **both** `scripts/validate-languages.mjs` and `src/nlp/script.js`.
3. `npm run languages` writes `languages/bho.json` and wires it into the registry.
4. Fill `forms` in `_concepts.json` for `bho`, then set `status` to `partial` or `core`.

A new language is translatable in both directions the moment it has one form, because every pack speaks the same concept ids.

## Add a phrase

`phrases` in `_concepts.json` holds fixed multi-word expressions. They are matched longest-first, before single concepts, so `good morning` stays one unit and gets the idiomatic form rather than a word-by-word rendering. Keep phrases to expressions people actually say; a phrase that could be composed from concepts will shadow those concepts.

## Improve the engine

The pipeline is six small functions in `src/translate/engine.js` — `analyse`, `renderUnit`, `reorderForTarget`, `render`, plus the scoring in `translate`. Each has a test in `test/engine.test.mjs`. If you change what a step does, change its trace line too: the interface prints the trace verbatim, and a step that lies about its work is worse than a step that is missing.

Two additions that would raise quality most, in order:

1. **Inflection.** A per-pack rule table (plural suffix, verb agreement endings) applied after transfer, with the rule that fired named in the trace.
2. **A second reverse index for the source direction.** Right now a surface form maps to one concept; a form that carries two concepts (`वह`) could map to a ranked list, with the choice made by context.

Both are data-plus-code changes with a test each. Neither needs a model.

## Conventions

- No dependencies. If it needs a package, it needs an argument first.
- Every new route gets a test in `test/server.test.mjs`.
- Every claim about coverage goes in the data (`status`, `stats`), never in prose only.
- The interface reads the API; it does not reimplement it.
