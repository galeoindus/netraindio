# The languages

Thirty-five packs. Each one is a JSON file, generated from a single concept table, keyed by the same concept ids.

## The five source files

| File | Holds | Edited by |
|---|---|---|
| `languages/_index.json` | one row per language: script, family, word order, status | hand |
| `languages/_concepts.json` | one row per concept, with a form per language | hand |
| `languages/_names.json` | one roman spelling per person and place | hand |
| `languages/_grammar.json` | copula and case markers, per language | hand |
| `languages/_signals.json` | language-identification clues, never translation words | hand |

Everything under `src/languages/*.generated.js` and every `languages/<code>.json` is written by `scripts/build-languages.mjs`. Editing a generated file loses the change on the next build. `_signals.json` is used only to rank candidate source languages; these clues are not treated as lexical entries or translated words.

### `languages/_index.json`

One row per language. Everything here is a fact about the language, not about the vocabulary.

```json
{ "code": "ta", "name": "Tamil", "native": "தமிழ்", "script": "Taml",
  "direction": "ltr", "family": "Dravidian", "wordOrder": "SOV",
  "punctuation": "fullstop", "status": "core", "region": "Tamil Nadu, Puducherry" }
```

- `script` drives identification and the validator's range check.
- `wordOrder` drives the reorder step (`SOV` moves the verb to the end).
- `punctuation` decides between `।` and `.` at render time.
- `status` is the coverage promise: `core`, `partial` or `template`.

### `languages/_concepts.json`

One row per concept, with a form for every language that can vouch for one.

```json
{ "id": "water", "en": "water", "pos": "noun",
  "forms": { "hi": "पानी", "ta": "தண்ணீர்", "bn": "পানি", "ur": "پانی" } }
```

A missing cell is a real gap. It is not filled by a neighbouring language, a transliteration or a guess — the engine reports it.

The concept set is 425 entries, in two tiers: **core** (86 — the everyday words every core pack promises) and **extended** (339 — the vocabulary a pack grows into). A core pack must carry the core tier; the Indian packs and the twelve older world packs carry both, Maithili and Konkani carry 308, and the six packs added in 4.5 (Dutch, Polish, Ukrainian, Vietnamese, Persian, Swahili) carry 197 concepts with numbers and phrases while the rest of their extended tier is still empty. `

The 86 core concepts:

| Group | Count | Examples |
|---|---|---|
| Pronouns | 10 | I, you, he, she, we, they, this, that, what, who |
| Possessives | 6 | my, your, his, her, our, their |
| Nouns | 30 | water, food, house, mother, friend, day, night, sun, rain, tree, book, school, city, road |
| Verbs | 18 | be, go, come, eat, drink, see, hear, speak, read, write, give, take, sleep, sit, run, know, want |
| Adjectives | 10 | good, bad, big, small, new, old, hot, cold, happy, beautiful |
| Adverbs and function words | 9 | yes, no, not, very, also, now, here, there, please |
| Conjunctions | 3 | and, or, but |

The 221 extended concepts cover family, the body, animals, colours, food, nature, time, places, the house, clothing, occupations, 56 verbs, 34 adjectives, question words, directions, abstract nouns and function words. Numbers run 0–20, then tens to 100. Phrases are 29: greetings, courtesy, travel, money, health and emergencies.

A possessive is its own concept on purpose. Folding `my` into `I` is what produced `मैं नाम Bhola` instead of `मेरा नाम भोला है`, and it is the kind of error a reader spots in the first line.

Plus numbers 0–10 and 8 fixed phrases per language (good morning, thank you, how are you, what is your name, I love you, I do not know, welcome, good night).

## The generated pack

```json
{ "code": "hi", "name": "Hindi", "native": "हिन्दी", "script": "Deva",
  "wordOrder": "SOV", "punctuation": "danda", "status": "core",
  "stats": { "lexicon": 425, "phrases": 30, "numbers": 29, "signals": 36 },
  "pos": { "water": "noun", "go": "verb" },
  "lexicon": { "water": "पानी" },
  "phrases": { "good morning": "सुप्रभात" },
  "numbers": { "0": "शून्य" } }
```

`pos` is what the reorder step reads. `stats` is what the interface shows as a coverage bar. `signals` supports language identification only. `generated` names the script, so nobody edits a pack by hand and loses it on the next build.

## `languages/_names.json` — names, not vocabulary

A name is not a concept. It has no meaning to translate, only a sound to keep. So the gazetteer stores one canonical roman spelling per name, and `src/nlp/translit.js` rewrites it into every script:

```json
"bhola": "bholaa",
"india": { "roman": "bhaarata", "forms": { "hi": "भारत", "ta": "இந்தியா", "te": "భారతదేశం" } }
```

- A person gets a roman spelling only: भोला · போலா · ഭോല · بھولا all come from `bholaa`.
- A place may list a native form per language, because India is भारत and not a transliteration of the English word.
- The roman scheme is documented in the file itself: long vowels doubled (`aa`, `ii`, `uu`), retroflex in capitals (`T Th D Dh N`), a final inherent vowel written out (`raama` → राम, `raam` → राम्).

## `languages/_grammar.json` — what a word list cannot say

```json
"hi": { "copula": "है", "post": { "dat": "को", "loc": "में", "abl": "से", "com": "के साथ", "ben": "के लिए" } },
"ta": { "copula": "", "join": true, "post": { "dat": "க்கு", "loc": "இல்" } }
```

- `copula` is the present `is` for a nominal predicate. An empty string means the language does not write one — Tamil, Telugu, Kannada, Malayalam and Russian.
- `post` is one marker per role: `dat` (to), `loc` (in/at/on), `abl` (from), `com` (with), `ben` (for), `gen` (of).
- `join: true` writes the marker onto the word (`பள்ளிக்கு`); otherwise it stands beside it (`स्कूल को`), before the noun for an SVO target (`to school`).

## Coverage, honestly

The 18 world-language packs are seeded from `languages/_world.json`; the builder merges
those rows into the shared concept table before generating packs. The validator and
coverage audit use that same merge, so the reported coverage matches the data actually
shipped. Signal words in `_signals.json` only help identify a source language and are
never counted as translation vocabulary.

| Code | Language | Script | Concepts | Status |
|---|---|---|---|---|
| en | English | Latin | 425 | core |
| hi | Hindi | Devanagari | 425 | core |
| bn | Bengali | Bengali | 425 | core |
| mr | Marathi | Devanagari | 425 | core |
| ta | Tamil | Tamil | 425 | core |
| te | Telugu | Telugu | 425 | core |
| kn | Kannada | Kannada | 425 | core |
| ml | Malayalam | Malayalam | 425 | core |
| gu | Gujarati | Gujarati | 425 | core |
| pa | Punjabi | Gurmukhi | 425 | core |
| or | Odia | Odia | 425 | core |
| ur | Urdu | Arabic | 425 | core |
| as | Assamese | Bengali | 425 | core |
| ne | Nepali | Devanagari | 425 | core |
| sa | Sanskrit | Devanagari | 354 | partial |
| mai | Maithili | Devanagari | 308 | partial |
| kok | Konkani | Devanagari | 308 | partial |
| es | Spanish | Latin | 425 | partial |
| fr | French | Latin | 425 | partial |
| de | German | Latin | 425 | partial |
| it | Italian | Latin | 425 | partial |
| pt | Portuguese | Latin | 425 | partial |
| ru | Russian | Cyrillic | 425 | partial |
| ar | Arabic | Arabic | 425 | partial |
| zh | Chinese | Han | 425 | partial |
| ja | Japanese | Japanese | 425 | partial |
| ko | Korean | Hangul | 425 | partial |
| id | Indonesian | Latin | 425 | partial |
| tr | Turkish | Latin | 425 | partial |
| nl | Dutch | Latin | 197 | partial |
| pl | Polish | Latin | 197 | partial |
| uk | Ukrainian | Cyrillic | 197 | partial |
| vi | Vietnamese | Latin | 197 | partial |
| fa | Persian | Arabic | 197 | partial |
| sw | Swahili | Latin | 197 | partial |
| doi | Dogri | Devanagari | 0 | template |
| sd | Sindhi | Arabic | 0 | template |
| ks | Kashmiri | Arabic | 0 | template |
| mni | Manipuri | Bengali | 0 | template |
| brx | Bodo | Devanagari | 0 | template |
| sat | Santali | Ol Chiki | 0 | template |

Why `partial` and `template` exist at all: claiming a language you cannot speak is worse than naming the gap. A template pack still does useful work — it registers the script, the word order and the punctuation, so the first contributed word is immediately translatable in both directions, and `GET /api/language/doi` already answers.

## Limits that come from the data, not the engine

- **Present tense only.** Hindi, Urdu, Punjabi, Marathi, Bengali and Nepali conjugate the verb and agree it with its subject (`मैं किताब पढ़ता हूँ`, `मैं स्कूल जा रहा हूँ`). Past, future, imperative and the negative are not applied, and the other 35 targets write the dictionary form. A case marker *is* applied (`मित्र के लिए`), and a place you go to is written bare (`स्कूल जाना`).
- **One form per concept.** Hindi `वह` covers he, she and that; the reverse lookup returns one of them.
- **425 concepts for twelve of the world languages, 197 for six of them.** The world-language forms are first-party drafts written from standard everyday usage and marked `partial` until a native speaker reviews them; Maithili and Konkani carry 308 concepts with reduced phrase and number data, and Dutch, Polish, Ukrainian, Vietnamese, Persian and Swahili carry the core tier. Sentences outside a pack's vocabulary come back partly translated, with the rest reported.
- **Romanised input is not read as vocabulary.** `paani` is not `पानी`; send the script. Names are the exception — they are romanised by design.
- **Transliteration is a sound map, not a spelling checker.** A name in the gazetteer is exact; a name outside it is readable but may not match the spelling a native writer would choose. Add it to `_names.json` and it is exact from then on.

Each of these lifts by adding data, never by patching the pipeline.
