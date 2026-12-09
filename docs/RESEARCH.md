# What I read, and what I built from it

Open-source translation systems were studied as design references, including rule-based MT, offline model packaging, self-hosted APIs, Indic preprocessing and browser-side neural inference. Nothing was copied: no code, no data file, no dictionary. Each section separates a design idea from what this repository actually implements.

| Project | What it is | Read for |
|---|---|---|
| **Apertium** | rule-based shallow-transfer MT, 50+ language pairs | pipeline shape, dictionaries, transfer rules |
| **Argos Translate** | offline neural MT, packaged models | packaging and the offline promise |
| **LibreTranslate** | self-hosted MT API | API surface and language listing |
| **IndicTrans2** | neural MT for the 22 scheduled Indian languages | Indic preprocessing and script handling |

## 1. Apertium — analyse, transfer, generate

Apertium splits translation into named stages: a morphological analyser that turns surface forms into lexical forms (lemma + part of speech + features), a tagger that picks one analysis, a lexical transfer step that swaps the lemma, a structural transfer step that fixes agreement and word order, then a generator. Two details were worth keeping:

- **Longest match wins.** A multiword unit is analysed as one lexical form, never word by word.
- **Lexical transfer and structural transfer are separate.** Word-for-word belongs in the dictionary; word order and agreement belong in rules.

Where that lives here: `src/translate/engine.js` keeps the same shape — `analyse → grammar → transfer → reorder → render` — with phrases matched longest-first (up to four words) before single concepts, and `src/translate/grammar.js` holding only structural work (copula, case markers). The stages are separate because each one is reported in the trace.

What I did **not** take: finite-state transducers, constraint grammar, and the `.dix` dictionary format. This system is plain JavaScript with a JSON concept table; a compiler and a rule language would be weight it does not need.

## 2. Argos Translate — the offline promise

Argos ships each language pair as a self-contained package and runs it with no network call, which is the same promise this repository makes. The lesson is about **packaging**, not about models: a translator is only offline if its data travels with it.

Where that lives here: `scripts/build-bundle.mjs` flattens every module into one function bundle, and `src/languages/packs.generated.js` is imported rather than fetched, so a cold request reads nothing from disk or network. `npm run check` fails the build if a bundle would declare the same name twice — the failure mode that produces a bundle which will not load.

What I did **not** take: their model format, their neural inference path, or their package layout.

## 3. LibreTranslate — the API is the product

LibreTranslate is used mostly as a service: `POST /translate` with `q`, `source`, `target`, plus `/languages` and a detection endpoint. The lesson is that a translator's surface should be predictable and documented, and that language metadata belongs in an endpoint of its own.

Where that lives here: `src/server.js` exposes `/api/translate`, `/api/lookup`, `/api/languages`, `/api/language/:code`, `/api/names`, `/api/grammar`, `/api/detect`, `/api/concepts`, `/api/health`. Every route returns the same shape as the library call, so the browser and the CLI cannot drift apart.

What I did **not** take: their endpoint names, request fields, or response envelope.

## 4. IndicTrans2 — preprocessing for Indic scripts

The IndicTrans2 paper documents a preprocessing pipeline built for exactly the languages this repository carries. Three ideas were worth having:

- **Do-not-translate spans.** Emails, URLs, dates, numbers, prices and percentages are wrapped and reproduced as they are, because translating them is always wrong.
- **Numeral and punctuation normalisation**, and script unification so that languages sharing a Brahmic layout share statistics.
- **Transliteration as a first-class operation** — the same text in another script, not a different word.

Where that lives here:

- **Spans** — `protectSpans()` in `src/translate/engine.js` lifts links, addresses, handles, prices, measurements, percentages and clock times out before analysis and puts them back afterwards. The result lists them under `protected` and says so in the notes.
- **Normalisation** — `src/nlp/text.js` (NFC, zero-width removal, danda folding, whitespace).
- **Transliteration** — `src/nlp/translit.js`, bidirectional across ten scripts, used for names and for the readable suggestion attached to an unknown word.

What I did **not** take: their model, their tokenizer, their corpora, their library, or their training procedure. Nothing here is trained; every form is data a person wrote down.


## 5. Bergamot — local neural translation in the browser

Bergamot is a browser-oriented machine-translation project built around Marian models
and WebAssembly. It demonstrates that browser-side translation can avoid a remote
translation API, but it still needs substantial trained model files and an inference
runtime; the absence of an API does not mean the system has no model dependency or
language-data cost.

Where that is relevant here: it is a research path for a future, independently trained
local model tier. It is not part of this release. This repository remains a plain
JavaScript dictionary-and-rules engine with zero runtime package dependencies.

What I did **not** take: Bergamot's runtime, model weights, training code or model format.

## The one idea none of them gave me

Every project above decides what to do with a **name** by falling back to "keep the source spelling". That is the defect this repository started with: `Bhola` left in Latin script inside a Hindi sentence. The fix — a gazetteer of one roman spelling per name, rewritten into every installed script, with native forms where a transliteration would be wrong — is in `languages/_names.json`, `src/nlp/names.js` and `src/nlp/translit.js`, and it is the part I would keep if I could keep only one.

## Sources

- Apertium: *Apertium system architecture* and *A long introduction to transfer rules* (wiki.apertium.org), and the engine overview at apertium.github.io.
- IndicTrans2: *Towards High-Quality and Accessible Machine Translation Models for all 22 Scheduled Indian Languages* (arXiv:2305.16307).
- Argos Translate: <https://github.com/argosopentech/argos-translate> — offline model packages.
- LibreTranslate: <https://github.com/LibreTranslate/LibreTranslate> — self-hosted API surface.
- Bergamot: <https://github.com/browsermt/bergamot> — browser-side neural inference.


Read for design, quoted nowhere. Every line in this repository was written for it.
