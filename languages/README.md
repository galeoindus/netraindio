# languages/

The data this translator is made of. Four files are hand-written; everything else is generated.

```
_index.json      one row per language: code, script, family, word order, punctuation, status
_concepts.json   one row per concept (83), with a form for every language that can vouch for one
_english.json    English inflections and synonyms, so "went" finds "go"
_world.json      seed vocabularies for the twelve non-Indian packs
_names.json      one canonical roman spelling per person and place
_grammar.json    copula and case markers, per language

<code>.json      generated packs — 35 of them, one per language. Do not edit.
```

## The rule

Edit a source file, then run the build:

```bash
npm run languages     # regenerate <code>.json and src/languages/*.generated.js
npm run validate      # script checks, duplicate forms, core-pack completeness
npm run audit         # per-pack coverage, one row each
npm test              # the engine, the names, the grammar
```

`npm run check` runs all four in that order.

## Where a word goes

| You want to change… | Edit | Then |
|---|---|---|
| the Hindi word for "rain" | `_concepts.json` → concept `rain` → `forms.hi` | `npm run languages` |
| a name, or the spelling of a place | `_names.json` | `npm run languages` |
| how Hindi writes "is", or "to school" | `_grammar.json` → `hi` | `npm run languages` |
| which languages exist, or their status | `_index.json` | `npm run languages` |
| an English synonym the engine should understand | `_english.json` | `npm run languages` |

A missing cell is a real gap, and the engine reports it in the result instead of inventing a form. That is the point of the design: coverage you can read, not coverage you have to trust.


## Independent static files

`npm run languages` also writes `public/packs/<code>.json` and `public/packs/manifest.json`. The per-language file is compact, independently cacheable, contains the complete Netraindio pack schema, and is validated against Cloudflare's 25 MiB individual static asset maximum. Files are not padded to 25 MiB. Six template files contain the same schema sections but intentionally have no fabricated lexical forms.
