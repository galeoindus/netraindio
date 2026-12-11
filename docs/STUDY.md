# What other translation systems do, and what netraindio took from them

A translating system is judged on four things: whether the meaning survives, whether the
things that must not change (numbers, names, links, money) survive, whether the reader can
see what went wrong, and whether a correction stays corrected. This file records what the
main families of systems do about each, and what this repository changed because of it.

Sources are named in plain prose at the end. Nothing here is a claim about another
product's internals beyond what it publishes about itself.

## 1. The four families

| Family | How it translates | Strength | Cost |
|---|---|---|---|
| **Rule-based / shallow transfer** (Apertium) | Morphological analysis → part-of-speech tagging → lexical transfer → structural transfer, as separate modules that pass text between them | Every decision is inspectable and correctable; runs on a phone; no training data needed | Vocabulary and rules are hand-written; a word outside the dictionary stays untranslated |
| **Neural, sentence-level** (NLLB, IndicTrans2, Google Translate, DeepL) | One model, whole sentence in, whole sentence out | Fluency and coverage that a dictionary cannot reach | Opaque; a wrong number is as fluent as a right one; needs a large model and usually a GPU |
| **Neural with guards** (Booking.com, Unbabel, DeepL glossaries) | Mask entities and numbers before the model, restore them after, enforce a glossary | Keeps the facts a reader checks | The mask is only as good as the entity detector |
| **Hybrid** (this repository: rules + `setu/`) | The rule engine for inspectable, offline work; a neural engine behind a guard layer for prose | Honest about which one answered | Two systems to keep in step |

netraindio is the first family with the third family's discipline. `setu/` is the second
family, kept behind a guard layer that masks numbers, prices, dates, links and addresses
before the model sees them.

## 2. The decisions that were adopted

### 2.1 A number written in digits is a do-not-translate span

Booking.com reported that a naive neural system turned a 55-minute ride into a 5-minute
one, and that neither BLEU nor perplexity moved. Their fix — and Unbabel's, and the
eAmbition/eTranslation work on named entities — is the same: find the entity, replace it
with a placeholder, translate, put it back. Numbers, percentages, currencies, dates,
URLs, e-mail addresses, phone numbers and alphanumeric ids are all in that list.

**Adopted:** `PROTECT` in `src/translate/engine.js` lifts links, e-mail addresses,
handles, money, measurements, times and every run of digits out of the text before
analysis and puts them back untouched afterwards. A numeral the writer typed stays a
numeral. `numerals: "words"` still exists for a caller who wants the target's number
words, and a number the writer *spelled* is vocabulary, translated like any other word.

### 2.2 A name is carried, never translated

The same entity work makes the point for people and places: a person's name is copied,
not translated, and where the scripts differ it is transliterated rather than left in the
source alphabet.

**Adopted:** the gazetteer (`languages/_names.json`) is tried first; failing that the
name is read as sound and written in the target script. The new part in 4.5 is
`src/nlp/english.js`: an English spelling is not a roman spelling, so "Grace" is read as
/greɪs/ and written ग्रेस, where before the letters were mapped one by one and gave ग्रके.

### 2.3 A glossary is a contract, not a suggestion

Google Cloud Translation, DeepL and the commercial providers surveyed at MT Summit 2021
all treat a glossary as an override the engine must honour, case-sensitively where the
provider says so.

**Adopted:** `setu/data/glossary_hi.json` is enforced by the guard layer and scored by the
quality gate; the rule engine's equivalent is the concept table itself — one row per
concept, and a correction to a row is the same correction in every pack.

### 2.4 Modules that pass text, so a failure has an address

Apertium's pipeline is a chain of small programs that exchange text, which is why a bad
translation can be traced to the module that produced it. netraindio keeps the same
property: `analyse → grammar → transfer → reorder → render`, each writing a row into
`trace`, and the interface prints that array directly rather than a second summary.

**Adopted:** unchanged in 4.5, but the trace now reports what was *dropped* as well as
what was translated. A step that throws a word away has to say so.

### 2.5 Quality is measured, not asserted

Apertium evaluates morphology coverage, transfer rules, WER and BLEU per pair; WMT runs
BLEU and chrF++; `setu/` reports chrF++ on round trips. A system that publishes no number
cannot be improved.

**Adopted:** `scripts/audit-coverage.mjs` and `scripts/audit-quality.mjs` run in CI, the
site prints per-pack coverage, and every result carries `coverage`, `unknown`, `names`
and `dropped`. The tests in `test/matrix.test.mjs` translate every ordered pair of
populated packs.

## 3. What was rejected, and why

- **A neural model as the only engine.** It would make the offline, zero-dependency,
  every-step-visible promise untrue, and a 440-concept dictionary is a better teacher of
  what a language pack is missing than a model that guesses fluently.
- **Machine-translating the missing vocabulary.** A wrong word in a pack is worse than an
  honest gap, because a gap is reported and a wrong word is not.
- **Calling a rule engine an "agent".** A planner that picks one of four tools is a
  router. The word "agent" promised behaviour this system does not have, and 4.5 removes
  it from the interface, the README and the health endpoint.

## 4. What is still missing

- **Tense beyond the present.** Six languages conjugate the present and the
  progressive (`मैं किताब पढ़ता हूँ`, `मैं स्कूल जा रहा हूँ`, `আমি ভাত খাচ্ছি`), agree the copula
  with its subject and place the negation where the language puts it
  (`मैं नहीं पढ़ता हूँ`, `আমি পড়ি না`). Past and future are not applied, and the other 35
  targets still write the dictionary form; the result says which one you got.
- **Word sense.** One concept has one form, so English "love" (a noun here) cannot be
  the verb "to love"; the phrase table covers the common sentences instead.
- **Possession.** "I have a book" has no construction yet: `have` is not a concept, and
  the Hindi form (मेरे पास किताब है) needs a possessive case the engine does not build.
- **Agreement on the noun.** मेरा किताब should be मेरी किताब: the possessive agrees with
  the noun's gender, and the table does not record noun gender.
- **Word-sense disambiguation.** Hindi `वह` is he, she and that; one form comes back.
- **Six template packs.** Dogri, Sindhi, Kashmiri, Manipuri, Bodo and Santali need a
  native speaker's vocabulary, not a rule change.
- **Six part-filled Indian packs.** Sanskrit (354), Maithili and Konkani (308) are
  short of the full table, and the six template packs are empty.
- **Dravidian verb morphology.** Tamil, Telugu, Kannada and Malayalam still write the
  dictionary form: their stems alternate (வா → வரு, கேள் → கேட்) and a rule set that
  guessed would produce confident nonsense. The table is where those rules go when a
  speaker writes them.

## Sources

- Apertium system architecture and the shallow-transfer engine description (wiki.apertium.org; Apertium: a free/open-source platform for rule-based machine translation, *Machine Translation* 25, 2011).
- "Toward a full-scale neural machine translation in production: the Booking.com use case", MT Summit XVI, 2017 — placeholders for named entities, distances and times.
- "Fast-Paced Improvements to Named Entity Handling for Neural Machine Translation", EAMT 2022 — entity categories and masking.
- "Improving Robustness in Real-World Neural Machine Translation Engines", arXiv:1907.01279, 2019 — do-not-translate terms.
- "Glossary functionality in commercial machine translation: does it help?", MT Summit 2021; Google Cloud Translation glossary documentation; DeepL API placeholder-tag documentation.
- "Enhanced Apertium System: Translation into Low-Resource Languages of Spain", WMT 2024 — BLEU and chrF++ as the reported metrics.
