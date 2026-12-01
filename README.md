<p align="center">
  <img src="public/logo.png" width="96" height="96" alt="netraindio — an A and a 文 on a blue-to-purple tile" />
</p>

# netraindio

**netraindio is a translating system that carries its own languages.** Thirty-five packs ship in this repository — the 22 scheduled Indian languages, English, and 12 world languages — each one keyed to the same set of concept ids. Ask it anything, and it identifies the language, reads the text against the right pack, moves through the concept space, and writes the target out. Every step is shown, including the words it could not translate.

Zero npm dependencies. Zero vendor SDKs. No model, no API key, no per-request cost. The language data, the engine and the interface are all in this repository.

**Live:** https://netraindio.pages.dev — published from `main` on every push. The same bundle also runs as a Worker (`https://netraindio.bholaero1980.workers.dev`) when `npm run deploy` is run.

---

## What it does

```
"good morning"  →  தமிழ்: காலை வணக்கம்
"पानी"          →  தமிழ்: தண்ணீர்          (Hindi in, Tamil out — no English hop)
"நான் தண்ணீர்"   →  English: I water
```

Three ways in:

| Path | Example |
|---|---|
| **Translate** — pick two languages and type | `good morning my friend` → Hindi |
| **Ask** — say what you want in words | `translate thank you to Bengali`, `what is the Tamil word for water`, `what language is this: नमस्ते`, `which languages do you have` |
| **API / CLI** | `POST /api/translate` · `node scripts/translate.mjs "water" --to ta` |

## Why it is built this way

A translation you cannot inspect is a translation you cannot correct. So the engine is six named steps, and the interface shows all six for every request:

| Step | What happens |
|---|---|
| **detect** | Script first (Tamil, Telugu, Kannada, Malayalam, Gujarati, Gurmukhi, Odia, Ol Chiki each belong to one language), then vocabulary scoring inside the shared scripts — Devanagari, Bengali, Arabic |
| **analyse** | The text is read with the *source* pack: longest phrase match first, then concepts, then numbers, then names, then unknown |
| **grammar** | The copula and the case markers are fitted: `is` becomes है at the end of the clause, or nothing at all in Tamil; `to school` becomes `स्कूल को` |
| **transfer** | Each unit is looked up in the *target* pack by concept id. Hindi → Tamil never passes through English words. A name is carried by sound instead of being translated |
| **reorder** | Verb-final targets get the verb moved to the clause end; a verb-final source moves its verb out of the end for English |
| **render** | Joined in the target script, with a danda instead of a full stop where the language uses one |

The result carries coverage and the exact list of words the target pack could not express alongside the trace. That is the point. The system never invents a form. An unknown word stays in the source language, is marked in the output, and is listed with the reason — `concept "blockchain" is not in the Hindi pack`.

## Names are not vocabulary

A name has no concept id and never will, but leaving `Bhola` in Latin script inside a Hindi sentence is the defect a reader notices first. So a name is carried, not translated:

```
my name is Bhola   →  मेरा नाम भोला है
Rahul is my friend →  ராகுல் என் நண்பன்
India is beautiful →  भारत सुंदर है
```

Three things make that work, and each is data in this repository:

- **`languages/_names.json`** — one canonical roman spelling per name (`bhola → bholaa`), rewritten into all 35 scripts by `src/nlp/translit.js`. A place whose native name differs from a transliteration lists it per language: India is भारत, not इंडिया.
- **`src/nlp/names.js`** — recognition. A gazetteer hit, a capital letter mid-sentence, or the word after *name* / *नाम* / *பெயர்* is a name, not a common noun. That is why `Grace` is a person and not "grace".
- **`src/nlp/translit.js`** — the sound mapping, both ways, so a name can travel Hindi → Tamil without an English hop: भोला → போலா.

## Grammar the word list cannot carry

`languages/_grammar.json` holds the two things that make a translated sentence read as a sentence, per language:

| Field | Example | Why |
|---|---|---|
| `copula` | Hindi `है`, Bengali `হয়`, Tamil *(none)* | `is` is not the verb "to be": it belongs at the end of a nominal predicate, or is not written at all |
| `post` | `dat` `को` · `loc` `में` · `abl` `से` · `com` `के साथ` · `ben` `के लिए` | English puts the marker in front of the noun; Hindi puts it after, Tamil writes it onto the word (`பள்ளிக்கு`) |

A language with no entry in that file is translated word by word, and the result says so instead of guessing.

## The language packs

`languages/_concepts.json` is one table: 307 concepts — pronouns, possessives, family, body, animals, colours, food, nature, time, places, house, clothing, work, 56 verbs, 34 adjectives, question words, conjunctions, function words — with a form for every language that can vouch for one. `scripts/build-languages.mjs` expands it into one pack per language, plus the modules the runtime imports.

```
languages/_index.json       one row per language: script, family, word order, status
languages/_concepts.json    one row per concept, with a form per language
languages/_names.json       one roman spelling per person and place (214 people, 140 places)
languages/_grammar.json     copula and case markers, per language
        │
        ├── languages/hi.json … languages/en.json     the packs, committed
        ├── src/languages/packs.generated.js          what the engine imports
        ├── src/languages/names.generated.js          the gazetteer, keyed for lookup
        └── src/languages/grammar.generated.js        copula and case markers, keyed by language
```

Nothing is hand-edited twice: the four source files are the truth, and everything under `src/languages/*.generated.js` is written by the build. `npm run check` rebuilds, validates and audits before the tests run.

Coverage is stated, not implied:

| Status | Meaning | Packs |
|---|---|---|
| `core` | all 86 core concepts, 29 phrases, numbers 0–20 and tens to 100, grammar | Hindi, Bengali, Marathi, Tamil, Telugu, Kannada, Malayalam, Gujarati, Punjabi, Odia, Urdu, Assamese, Nepali, Sanskrit, English |
| `partial` | Same shape, smaller confident vocabulary | Maithili, Konkani |
| `template` | Structure wired in, **no vocabulary yet** — only numbers pass through | Dogri, Sindhi, Kashmiri, Manipuri, Bodo, Santali |

A template pack is not a broken pack; it is a slot with the script, word order, punctuation and API surface already in place, waiting for a native speaker to fill the table. `npm run validate` checks that every form sits in the script its language declares — a Bengali word cannot hide in a Devanagari pack.

## What it cannot do

This is a dictionary-and-rules engine, not a neural one, and it says so on every result:

- **No inflection.** You get dictionary forms: `मैं किताब पढ़ना`, not `मैं किताब पढ़ता हूँ`. Case markers, verb agreement and gender are not applied.
- **No word-sense disambiguation.** Hindi `वह` is he, she and that; one form comes back.
- **A fixed vocabulary.** Anything outside the packs stays in the source and is reported. Long sentences will be partly translated.
- **No transliteration.** Romanised Hindi (`paani`) is not understood — send Devanagari.

Those limits are the honest boundary of the data in `languages/_concepts.json`. Every one of them lifts by adding rows to that table, not by changing the engine.

## Run it

```bash
git clone https://github.com/galeoindus/netraindio.git
cd netraindio
npm start                 # → http://127.0.0.1:8787
```

No install step — there are no dependencies.

```bash
npm test                  # 117 tests: packs, NLP, engine, intents, HTTP, security headers
npm run validate          # schema, script and duplicate checks on every pack
npm run languages         # rebuild packs after editing _concepts.json
npm run cli -- "water" --to ta
npm run cli -- --ask "what is the Tamil word for water"
```

## API

```bash
curl -s localhost:8787/api/translate -H 'content-type: application/json' \
  -d '{"text":"good morning","to":"ta"}'
```

| Route | Purpose |
|---|---|
| `POST /api/translate` | `{ text, from?, to }` → output, coverage, unknowns, names, seven-step trace |
| `POST /api/ask` | `{ text }` → intent, reply, and the translation behind it |
| `GET /api/languages` | every pack with its coverage |
| `GET /api/language/:code` | one pack: script, family, word order, sample |
| `GET /api/lookup?term=water&to=ta` | the word for a concept, or the forms of a name |
| `GET /api/names?q=bho` | the name gazetteer |
| `GET /api/grammar` | copula and case markers per language |
| `GET /api/grammar` | copula and case markers per language |
| `GET /api/concepts` | the shared concept space, with per-concept language counts |
| `GET /api/detect?text=…` | language identification |
| `GET /api/health` | catalogue and build facts |

## Deploy

Cloudflare Workers, one command:

```bash
npm run deploy            # rebuild packs → bundle → wrangler deploy
```

The Worker serves the API and the static page from one bundle, so the app cannot end up with a working page and a dead API. See [docs/DEPLOY.md](docs/DEPLOY.md).

## The mark

One logo, in every place the site names itself: the header, the footer, the browser tab, an
installed app, an iOS home screen, and the card that appears when the link is shared.

| File | Where it is used |
|---|---|
| `public/logo.png` · `public/logo-96.png` | header and footer mark, README |
| `public/favicon.ico` · `favicon-16.png` · `favicon-32.png` | browser tab, bookmarks |
| `public/apple-touch-icon.png` | iOS home screen |
| `public/icon-192.png` · `icon-512.png` | web app manifest, `purpose: any` |
| `public/icon-maskable-512.png` | Android launcher, `purpose: maskable` — the mark sits inside the safe circle |
| `public/og-image.png` | `og:image` / `twitter:image`, 1200×630 |

All of them are cut from one master artwork, so changing the logo means replacing that
artwork and re-cutting the set — not editing nine files by hand. The small icons are also
embedded in the Worker bundle (base64), so the page still shows its mark when the assets
binding is not in play.

## Repository map

```
languages/           the data — index, concept table, name gazetteer, grammar, packs
src/nlp/             script detection, tokenising, identification, names, transliteration
src/languages/       registry (what exists, what it covers) + generated packs
src/translate/       engine (six steps), grammar and understand (plain-language requests)
src/server.js        the HTTP surface
src/security.js      the response headers every surface sends
worker/              Cloudflare Worker entry
public/              the interface
scripts/             pack builder, validator, coverage audit, bundler, dev server, CLI
test/                packs, NLP, engine, intents, HTTP
docs/                architecture, languages, extending, research, capacity, deploy
```

## Licence

MIT. The language data is the part worth improving — pull requests with a native speaker's corrections are the most useful contribution this repository can receive.
