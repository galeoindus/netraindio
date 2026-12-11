<p align="center">
  <img src="public/logo.png" width="96" height="96" alt="netraindio — an A and a 文 on a blue-to-purple tile" />
</p>

# netraindio

**netraindio is a translating system: a dictionary and a rule set, in a repository you can read.** It is not a neural model and not an AI agent, and it says so on every screen. The browser, the published site and the terminal run the same first-party modules, so a translation happens on your device and never leaves it.

Forty-one packs ship here: forty carry vocabulary. Twenty-nine hold the full 440-concept table, six carry most of it (Sanskrit 363, Maithili and Konkani 323), and five — Dogri, Sindhi, Bodo, Santali and Manipuri — carry the words a published source spells out (60, 39, 50, 19 and 13). Kashmiri is the one pack still waiting for a speaker's words. Every pack is keyed to the same concept ids. The engine identifies a likely source language, reads the text against that pack, transfers concepts, carries names by sound, and reports every word it could not translate — instead of dropping it.

Zero npm runtime dependencies and no external translation API or vendor SDK. The language data, engine and interface are in this repository. Hosting and deployment may still incur charges from the chosen platform or account plan.

**Live:** https://netraindio.pages.dev — Cloudflare Pages builds `main` on every push and publishes `dist/`, so that URL always serves the last commit. It is the only deployment target: no `*.workers.dev` address, no second bundle to keep in sync.

---

## Release history

Each version is a correction pass over the same engine, not a new one. Every item below has a test that fails on the commit before it — `test/quality.test.mjs`, `test/morphology.test.mjs`, `test/grammar-rules.test.mjs`, `test/add-word.test.mjs` — or a check in `scripts/audit-structure.mjs`.

### 4.10 — address, and five packs that were empty

| Before | Now |
|---|---|
| "good morning my friend" → **सुप्रभात मेरा मित्र**: a possessive in the describing form, used to address somebody | **सुप्रभात मेरे मित्र**. A clause that opens with a greeting and carries a possessive before a noun or adjective is a form of address, so the possessive takes its vocative form — Hindi मेरे, Urdu میرے, Punjabi ਮੇਰੇ, Marathi माझ्या. A statement keeps the plain form: "my friend is a doctor" is still मेरा मित्र डॉक्टर है |
| Dogri, Sindhi, Bodo, Santali and Manipuri were structure with no words at all | They carry the vocabulary a published source spells out — numbers, family, body, nature, food, question words — and each says how far it reaches: Dogri 60 concepts, Bodo 50, Sindhi 39, Santali 19, Manipuri 13. Kashmiri is still a template, and says so |
| "hello", "dear", "it", "every", "late" and "weather" were unknown words in ordinary sentences | Added across the stocked packs: नमस्ते, प्रिय, यह, हर, देर, मौसम |

The five packs were filled from published sources, not from memory — Wikivoyage phrasebooks for Dogri and Manipuri, the CIIL/NCERT Dogri primer, Swadeshi word lists for Bodo and Manipuri, and vocabulary tables for Sindhi and Santali. Where a source did not spell a word out, the cell is left empty and the pack's coverage number says so.

### 4.9 — the words a reader actually types, and the clauses they sit in

| Before | Now |
|---|---|
| `unhappy`, `quickly`, `bigger`, `happiness`, `sunflower`, `friendship` were all unknown: the dictionary holds `happy`, `fast`, `big`, `sun`, `flower`, `friend` and nothing else | `src/nlp/derive.js` takes a long word apart with English's own rules — a negating prefix, `-ly`, `-er`/`-est`, `-ness`, `-ship`, two words joined — and only when every piece is a word the pack really has. `unhappy` → नहीं खुश, `quickly` → तेज़, `sunflower` → सूरज फूल |
| "give me water" → **मैं पानी देना**: the object pronoun came out in the subject case | **मुझे पानी देना**. `_grammar.json` now carries the object form of each pronoun per language, and "her" is possessive before a noun and an object after a verb |
| "Rahul is taller than Mohan" → **राहुल taller मोहन है**: `than` was dropped and the comparison vanished | **राहुल मोहन से ऊँचा है** — the base takes the comparative marker the language uses (Hindi से, Bengali চেয়ে) and moves in front of the adjective |
| "the biggest house" → **बड़ा घर**; "the most beautiful flower" → **most सुंदर फूल** | **सबसे बड़ा घर**, **सबसे सुंदर फूल**: `more`/`most` fold into the adjective and the superlative marker comes from the grammar table |
| "where is my book" → **कहाँ मेरा किताब है** | **मेरा किताब कहाँ है**: in a verb-final language the question word stands immediately before the verb |
| "I will go tomorrow" left an English **will** in the sentence | The modal is dropped and the result says so: only the present tense is written |
| A gazetteer name was cleaned twice: **मोहना** for Mohan | **मोहन**: a gazetteer roman is already in the project's scheme |
| No word for a table | `table` added across the stocked packs — 434 concepts, 14,883 forms |

### 4.8 — a deploy that actually arrives, and a page built on a grid

| Before | Now |
|---|---|
| **A deploy could look broken.** The service worker's cache name was frozen at `netraindio-v4.4.0`, `/engine/*` was cached for a week and `app.js`/`styles.css` carried no version — so a returning visitor got a new page with an old script, or an old page with a new one | The build stamps a hash of `index.html`, `app.js` and `styles.css` into the asset URLs (`/app.js?v=…`), the service worker cache name and a `<meta name="build">` the footer prints. The shell is network-first, `/engine/*` and the shell revalidate instead of caching for a week |
| Spacing was chosen by eye: 12 here, 14 there, 13.5 somewhere else | One scale — 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 80 — and every padding, gap and margin is a token from it. The panes use one text face for every script, because a Latin serif broke the shaping of Devanagari matras |
| The Translate button carried a `⏎` glyph that read as an arrow | No glyph in the button. The keyboard shortcut is written in the hint beside it: "Ctrl or ⌘ + Enter" |
| "water ko tamil me kya kehte hain" was read as a translation request and answered with gibberish; "translate to hindi: good morning" kept the colon | Both are understood: the first is a dictionary lookup, the second translates "good morning" |
| No word for music, phone, computer, time, coffee, price, address or meeting | Eight concepts added across all 35 stocked packs (433 concepts, 278 new forms) — "the meeting is at 11 am tomorrow" now says बैठक |
| Nothing checked the shell itself | `npm run audit:structure` — duplicate ids, ids the script asks for that the page lacks, buttons without a type, images without alt, links without rel, labels pointing at nothing, CSS nobody uses, classes with no rule, docs linking to missing files, and API routes the README promises but the server does not route |

### 4.7 — the desk, and a sentence that can say "no"

| Before | Now |
|---|---|
| "I do not read" → **मैं do नहीं पढ़ता हूँ**, with an English "do" left in the sentence | **मैं नहीं पढ़ता हूँ**. *do / does / did* are grammar and are dropped; "not" is placed where the target puts it — before the verb in Hindi, after it in Bengali (**আমি পড়ি না**) |
| "I am not happy" → **मैं नहीं खुश हूँ** | **मैं खुश नहीं हूँ**: the negation stands next to the copula, where Hindi puts it |
| Dutch, Polish, Ukrainian, Vietnamese, Persian and Swahili carried 197 concepts | **the whole table** — every concept the catalogue has |
| A reader's own vocabulary ("kids", "purchased", "physician", "men", "knives", "taught") fell outside the packs | 269 concepts carry input aliases, including irregular plurals and past tenses: 805 new forms. "purchased a car" now translates with nothing left over |
| The interface was a printed dictionary: hairlines, a right rail, small type | **The desk**: one card holds the two panes and the button that acts on them, the translation is the largest thing on screen, example chips start a translation in one tap, and the pipeline is a numbered ledger beside it |

### 4.6 — the verb is conjugated

| Before | Now |
|---|---|
| "I read a book" → **मैं किताब पढ़ना** — the dictionary form, in every language | **मैं किताब पढ़ता हूँ**. `languages/_morphology.json` holds present-tense endings for Hindi, Urdu, Punjabi, Marathi, Bengali and Nepali, and `src/translate/morphology.js` fits them to the subject |
| "I am going to school" → **मैं स्कूल जाना** | **मैं स्कूल जा रहा हूँ**: a clause whose auxiliary was dropped is progressive, and the language's progressive form is used |
| "I am happy" → **मैं खुश है** | **मैं खुश हूँ**: the copula agrees with its subject too (`copulaByPerson` in `_grammar.json`) |
| Dutch, Polish, Ukrainian, Vietnamese, Persian and Swahili carried 86 concepts | 197 each — family, body, colours, animals, nature, time, places, food, the house, work |
| The six template packs were a dead end | `npm run add-word -- --lang doi --concept water --form पानी` writes one word into the right table, refuses a form in the wrong script, and prints the next command. `--list doi` shows what the pack is still missing |

### 4.5 — the product, the names and the numbers

| Before | Now |
|---|---|
| `Grace` came out as **ग्रके** — the "c" read as क, the silent "e" written े | `ग्रेस`. An English spelling is read as sound first (`src/nlp/english.js`), then written in the target script |
| A word the pack could not express could **vanish** from the output, or a preposition could be dropped when the target had no marker for it | Every content word is either translated, kept in the source, or reported. A marker with no noun left attaches to the last word of the clause instead of disappearing |
| `11` became **ग्यारह**, and `₹1,200` was spelled out | A numeral is a do-not-translate span, like every production engine treats it. `numerals: "words"` is still available |
| "the meeting is at 11 am tomorrow" wrote **है twice** and lost "meeting" | One copula per clause; a determiner before an `-ing` word makes it a noun, so it is reported as unknown instead of being read as a verb |
| "I am going to school" → **मैं स्कूल को जाना** | **मैं स्कूल जाना**: a place you go to is written bare in the Hindi family (`destination: "bare"` in `_grammar.json`) |
| The site sold itself as an **"agentic AI workbench"** | It says what it is: a translating system. The workbench is gone from the interface and survives as `POST /api/agent`, a deterministic command router |
| 29 packs with vocabulary, six empty, and a page that called them "35 language packs" | 41 packs, 35 with vocabulary, and every count computed from the registry rather than typed into a string |

The full account of what was studied and why each change was made is in [docs/STUDY.md](docs/STUDY.md).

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
| **Command box** — say what you want in words | `translate thank you to Bengali`, `what is the Tamil word for water`, `what language is this: नमस्ते`, `which languages do you have` |
| **Command box** | `translate good morning to Tamil` · `what language is this: नमस्ते` · `which packs do you have` |
| **API / CLI** | `POST /api/translate` · `node scripts/translate.mjs "water" --to ta` |

## Why it is built this way

A translation you cannot inspect is a translation you cannot correct. So the engine is six named steps, and the interface shows all six for every request. Chinese and Japanese inputs are segmented by longest dictionary match instead of being treated as one unbroken token:

| Step | What happens |
|---|---|
| **detect** | Script first, then pack vocabulary and per-language signal words inside shared scripts. Low-evidence results are marked uncertain and suggest manual source selection |
| **analyse** | The text is read with the *source* pack: longest phrase match first, then concepts, then numbers, then names, then unknown |
| **grammar** | The copula and the case markers are fitted: `is` becomes है at the end of the clause, or nothing at all in Tamil; `to school` becomes `स्कूल को` |
| **transfer** | Each unit is looked up in the *target* pack by concept id. Hindi → Tamil never passes through English words. A name is carried by sound instead of being translated |
| **reorder** | Verb-final targets get the verb moved to the clause end; a verb-final source moves its verb out of the end for English |
| **render** | Joined in the target script, with a danda instead of a full stop where the language uses one |

The result carries coverage and the exact list of words the target pack could not express alongside the trace. The command box is a deterministic router, not a model: it reads a bounded request, picks one of four repository-owned tools (translate, identify, look up, list the packs) and returns what that tool returned. Chinese and Japanese unspaced text is segmented with a pack-specific dictionary trie. Diacritics and Unicode compatibility variants are normalised for lookup while the original text is retained for display. The system never invents a form. An unknown word stays in the source language, is kept in the output, and is listed with the reason — `concept "blockchain" is not in the Hindi pack`.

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

`languages/_concepts.json` is one table: 440 concepts — pronouns, possessives, family, body, animals, colours, food, weather, nature, time, places, house, kitchen, clothing, work, 70 verbs, 52 adjectives, question words, conjunctions, function words — with a form for every language that can vouch for one. `scripts/build-languages.mjs` expands it into one pack per language, plus the modules the runtime imports and a compact static asset for each language.

```
languages/_index.json       one row per language: script, family, word order, status
languages/_concepts.json    one row per concept, with a form per language
languages/_names.json       one roman spelling per person and place (214 people, 140 places)
languages/_grammar.json     copula and case markers, per language
languages/_signals.json     language-ID clues only, not translation entries
languages/_variants.json    second spellings, synonyms and inflected shapes, as input aliases
        │
        ├── languages/hi.json … languages/en.json     readable source exports
        ├── public/packs/<code>.json                   41 separate downloadable assets
        ├── public/packs/manifest.json                 sizes, checksums and limit status
        ├── src/languages/packs.generated.js          what the engine imports
        ├── src/languages/names.generated.js          the gazetteer, keyed for lookup
        └── src/languages/grammar.generated.js        copula and case markers, keyed by language
```

`languages/_variants.json` is what makes a real reader's text match: a second spelling (माँ / माता), a common synonym (घर / मकान) and the shape a word arrives in when it is inflected (खाया, घरों). A variant is an input alias only — the pack still writes its own form — so adding one cannot change an output, only widen what is understood.

Nothing is hand-edited twice: the source tables are the truth, and everything under `src/languages/*.generated.js`, `languages/<code>.json` and `public/packs/` is written by the build. `npm run check` rebuilds, validates and audits before the tests run.

Coverage is stated, not implied:

| Status | Meaning | Packs |
|---|---|---|
| `core` | all 440 concepts, number forms, phrases and grammar | Hindi, Bengali, Marathi, Tamil, Telugu, Kannada, Malayalam, Gujarati, Punjabi, Odia, Urdu, Assamese, Nepali, English (14) |
| `partial` | A first-party draft still awaiting a native review: twelve hold the full table, three hold most of it (Sanskrit 363, Maithili and Konkani 323), and five carry the words a published source spells out | Spanish, French, German, Italian, Portuguese, Russian, Arabic, Chinese, Japanese, Korean, Indonesian, Turkish, Sanskrit, Maithili, Konkani, Dutch, Polish, Ukrainian, Vietnamese, Persian, Swahili, Dogri, Bodo, Sindhi, Santali, Manipuri (26) |
| `template` | Full pack schema and language metadata, but **no approved vocabulary yet**; source text is preserved rather than translated | Dogri, Sindhi, Kashmiri, Manipuri, Bodo, Santali (6) |

The catalogue is 41 packs, 15,270 concept forms and 1,438 phrases. A `partial` pack is not a broken pack — its coverage number says exactly how far it reaches, and the site shows that number next to the language name.

A template pack is not a broken pack; it carries the same explicit sections for script, alphabet, phonology, syntax, morphology, semantics, transliteration, dialects, stopwords, idioms, compounds, examples, model/runtime status and quality checks. Its real vocabulary and language-specific rules still require reviewed first-party entries from fluent speakers. `npm run validate` checks that every form sits in the script its language declares — a Bengali word cannot hide in a Devanagari pack.

## What it cannot do

This is a dictionary-and-rules engine, not a neural one. It does not understand arbitrary prose the way a trained translation model does, and it says so on every result:

- **Present tense only.** Six languages conjugate a verb and agree it with its subject (`मैं किताब पढ़ता हूँ`, `मैं स्कूल जा रहा हूँ`, `আমি ভাত খাচ্ছি`) and place the negation themselves (`मैं नहीं पढ़ता हूँ`, `আমি পড়ি না`). Past and future are not applied, and the other 35 targets write the dictionary form — the result says which one you got. Gender is taken from *he* / *she*; a name carries none, so agreement with a name assumes masculine. On the way *in*, a case or plural ending is stripped and the dictionary form is used (घरों → घर, வீடுகள் → வீடு), and the result says when that happened.
- **No word-sense disambiguation.** Hindi `वह` is he, she and that; one form comes back.
- **A fixed vocabulary.** Anything outside the packs stays in the source and is reported. Long sentences will be partly translated.
- **No romanised-language parsing.** Romanised Hindi (`paani`) is not understood as Hindi vocabulary — send Devanagari.
- **Language identification is not infallible.** Short text, names, code-switching and languages sharing a script can remain ambiguous; the app now flags low-confidence results instead of claiming certainty.
- **One pack is a template.** Kashmiri still needs a speaker's words. Five packs that were templates (Dogri, Sindhi, Bodo, Santali, Manipuri) now carry the vocabulary a published source spells out, and their coverage numbers are small on purpose.

Those limits are the honest boundary of the data in `languages/_concepts.json`. Every one of them lifts by adding rows to that table, not by changing the engine.

## Setu — the neural engine beside the rules

The rule engine transfers words you can inspect; it cannot invent a sentence it was never taught. `setu/` covers that case: a Python neural translation engine for the 22 scheduled Indian languages, CPU-only, no API key, and it keeps the same principle — nothing happens that you cannot see.

It owns its pipeline around an open-weight IndicTrans2 checkpoint (MIT): a danda-aware segmenter, a guard layer that masks every number, rupee amount, date, link, email and handle before translation and restores it exactly, a glossary that turns terminology into a contract, and a quality gate that scores every segment for script purity, number fidelity, length, repetition and token leakage.

| 16 business and government trap sentences | raw model | Setu |
|---|---|---|
| Numbers kept (Hindi / Tamil / Bengali) | 81.2% / 87.5% / 81.2% | 100% / 100% / 93.8% |
| Glossary terms kept (Hindi) | 33.3% | 100% |
| Round-trip chrF++ (Hindi / Tamil / Bengali) | 77.85 / 69.51 / 74.10 | 80.82 / 73.65 / 79.69 |

```bash
cd setu
pip install -r requirements.txt
python -m setu translate --text "The meeting is at 11 am." --src en --tgt ta
python -m unittest discover -s tests -v
```

The design, the licence study (NLLB is CC-BY-NC and therefore excluded; IndicTrans2 is MIT, indicMT is Apache-2.0) and the known limits are in [`setu/README.md`](setu/README.md).

## Run it

```bash
git clone https://github.com/galeoindus/netraindio.git
cd netraindio
npm start                 # → http://127.0.0.1:8787
```

No install step — there are no runtime or development dependencies. `npm start` prepares the browser engine before opening the local site. The browser service worker caches the app and local engine; individual language download files are cached on demand.

```bash
npm test                  # regression tests for packs, NLP, CJK segmentation, engine, API and security
npm run validate          # schema, script and duplicate checks on every pack
npm run languages         # rebuild packs after editing _concepts.json
npm run cli -- "water" --to ta
npm run cli -- --ask "what is the Tamil word for water"
npm run agent -- "translate good morning to Tamil"
npm run agent -- --action detect --text "नमस्ते"
```

## API

```bash
curl -s localhost:8787/api/translate -H 'content-type: application/json' \
  -d '{"text":"good morning","to":"ta"}'
```

| Route | Purpose |
|---|---|
| `POST /api/translate` | `{ text, from?, to }` → output, coverage, unknowns, names, six-step trace |
| `POST /api/ask` | `{ text }` → intent, reply, and the translation behind it |
| `GET /api/languages` | every pack with its coverage |
| `GET /api/language/:code` | one pack summary and sample |
| `GET /api/language/:code?full=1` | complete pack JSON: lexicon, phrases, grammar, variants and detection signals |
| `GET /packs/:code.json` | compact independent language asset (downloadable) |
| `GET /packs/manifest.json` | all language pack URLs, sizes, checksums and statuses |
| `POST /api/agent` | run a bounded local agent task with plan and verification trace |
| `GET /api/agent/capabilities` | local agent tool registry and limits |
| `GET /api/lookup?term=water&to=ta` | the word for a concept, or the forms of a name |
| `GET /api/names?q=bho` | the name gazetteer |
| `GET /api/grammar` | copula and case markers per language |
| `GET /api/concepts` | the shared concept space, with per-concept language counts |
| `GET /api/detect?text=…` | language identification |
| `GET /api/health` | catalogue and build facts |

## Deploy

One site, one surface: **Cloudflare Pages**. The project builds `main` on every push and publishes `dist/`.

```bash
npm run build:pages       # what Pages runs: packs → bundle → public/ → dist/
```

There is no second deployment target and no `*.workers.dev` address. Pages loads `dist/_worker.js` in advanced mode — that file is this repository's own request handler (`pages/entry.js`, bundled), which answers `/api/*` and lets every other path fall through to the static files. The site itself runs the same local engine in the browser, and the 41 language packs stay separate static assets under `/packs/`.

The build rejects a function bundle above 64 MiB uncompressed and any static asset above 25 MiB. Packs are not padded to 25 MiB; each file contains only actual project data. See [docs/DEPLOY.md](docs/DEPLOY.md).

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
embedded in the function bundle (base64), so the page still shows its mark even before a
static asset is fetched.

## Repository map

```
languages/           the data — index, concept table, name gazetteer, grammar, packs
src/nlp/             script detection, tokenising, identification, names, transliteration
src/languages/       registry (what exists, what it covers) + generated packs
src/translate/       engine (six steps), grammar and understand (plain-language requests)
src/agent/           first-party local planner, tool selection, execution and verification
src/server.js        the HTTP surface
src/security.js      the response headers every surface sends
pages/                the Cloudflare Pages entry (`dist/_worker.js`)
public/              the interface
scripts/             pack builder, validator, size/checksum audit, bundler, dev server, translator CLI and agent CLI
test/                packs, asset limits/checksums, NLP, engine, agent tools, intents, HTTP
docs/                architecture, languages, extending, research, capacity, deploy
setu/                the neural engine — guards, glossary, quality gate, benchmark
```

## Licence

MIT. The language data is the part worth improving — pull requests with a native speaker's corrections are the most useful contribution this repository can receive.

### Multi-language translation and a clearer workspace

| Before | Now |
|---|---|
| The command box returned one target language at a time | `translate "good morning" to Hindi, Tamil and Bengali` returns separate results for each selected pack; `translate "water" to all languages` uses every pack that has vocabulary |
| A batch could hide where a weaker pack had gaps | Every result carries its own coverage percentage and retained source words. Empty/template packs are excluded from the all-language run rather than presented as translations |
| The mark was displayed at 30 px in the header | The same first-party mark now renders at 48 px from the repository's 96 px high-density asset, with a responsive layout and more visible focus/hover states |

This release improves the interface and the deterministic local assistant; it does **not** add a neural language model. Translation remains bounded by the vocabulary and grammar each pack can document. The system reports those boundaries instead of inventing forms or claiming universal language coverage.
