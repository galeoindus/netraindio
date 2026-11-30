# Extending the system

Three jobs, in order of how often you will do them.

## Add a word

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
- `pos` must be one of `pron`, `noun`, `verb`, `adj`, `adv`.
- An empty string is an error; **omit the cell** if you do not know the word.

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
