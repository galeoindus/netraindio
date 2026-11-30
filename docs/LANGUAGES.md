# The languages

Twenty-three packs. Each one is a JSON file, generated from a single concept table, keyed by the same concept ids.

## The two source files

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

The concept set is 76 entries:

| Group | Count | Examples |
|---|---|---|
| Pronouns | 10 | I, you, he, she, we, they, this, that, what, who |
| Nouns | 30 | water, food, house, mother, friend, day, night, sun, rain, tree, book, school, city, road |
| Verbs | 18 | be, go, come, eat, drink, see, hear, speak, read, write, give, take, sleep, sit, run, know, want |
| Adjectives | 10 | good, bad, big, small, new, old, hot, cold, happy, beautiful |
| Function words | 8 | yes, no, very, also, now, here, there, please |

Plus numbers 0–10 and 8 fixed phrases per language (good morning, thank you, how are you, what is your name, I love you, I do not know, welcome, good night).

## The generated pack

```json
{ "code": "hi", "name": "Hindi", "native": "हिन्दी", "script": "Deva",
  "wordOrder": "SOV", "punctuation": "danda", "status": "core",
  "stats": { "lexicon": 76, "phrases": 8, "numbers": 11 },
  "pos": { "water": "noun", "go": "verb" },
  "lexicon": { "water": "पानी" },
  "phrases": { "good morning": "सुप्रभात" },
  "numbers": { "0": "शून्य" } }
```

`pos` is what the reorder step reads. `stats` is what the interface shows as a coverage bar. `generated` names the script, so nobody edits a pack by hand and loses it on the next build.

## Coverage, honestly

| Code | Language | Script | Concepts | Status |
|---|---|---|---|---|
| en | English | Latin | 76 | core |
| hi | Hindi | Devanagari | 76 | core |
| bn | Bengali | Bengali | 76 | core |
| mr | Marathi | Devanagari | 76 | core |
| ta | Tamil | Tamil | 76 | core |
| te | Telugu | Telugu | 76 | core |
| kn | Kannada | Kannada | 76 | core |
| ml | Malayalam | Malayalam | 76 | core |
| gu | Gujarati | Gujarati | 76 | core |
| pa | Punjabi | Gurmukhi | 76 | core |
| or | Odia | Odia | 76 | core |
| ur | Urdu | Arabic | 76 | core |
| as | Assamese | Bengali | 75 | core |
| ne | Nepali | Devanagari | 76 | core |
| sa | Sanskrit | Devanagari | 75 | core |
| mai | Maithili | Devanagari | 76 | partial |
| kok | Konkani | Devanagari | 76 | partial |
| doi | Dogri | Devanagari | 0 | template |
| sd | Sindhi | Arabic | 0 | template |
| ks | Kashmiri | Arabic | 0 | template |
| mni | Manipuri | Bengali | 0 | template |
| brx | Bodo | Devanagari | 0 | template |
| sat | Santali | Ol Chiki | 0 | template |

Why `partial` and `template` exist at all: claiming a language you cannot speak is worse than naming the gap. A template pack still does useful work — it registers the script, the word order and the punctuation, so the first contributed word is immediately translatable in both directions, and `GET /api/language/doi` already answers.

## Limits that come from the data, not the engine

- **Dictionary forms only.** `मैं किताब पढ़ना` — the verb is not conjugated and the case marker is absent.
- **One form per concept.** Hindi `वह` covers he, she and that; the reverse lookup returns one of them.
- **76 concepts.** Sentences outside that vocabulary come back partly translated, with the rest reported.
- **No romanisation.** `paani` is not `पानी`; send the script.

Each of these lifts by adding data, never by patching the pipeline.
