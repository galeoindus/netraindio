# Design

The screen is a printed dictionary you can use, not a dashboard. This file records the
direction so a later change can be checked against it instead of re-deciding taste.

## Direction

- **Product.** A translating system that runs on your own device, between 41 language
  packs, and shows every step it takes, including the words a pack cannot say. It is a
  dictionary and a rule set: the screen never implies a model it does not have.
- **Character.** Exact, unhurried, quietly warm.
- **World.** A translation desk, not a printed page. One card on a warm neutral field;
  the two panes are the work surface and the pipeline is the ledger that sits beside it.
  Version 4.7 replaced the paper-and-hairline world with this one, because a card that
  holds the panes *and* the button that acts on them is easier to read than three
  surfaces that each need their own border.
- **Moments.** One: the two panes. The source sits on the card, the translation sits on
  a slightly sunk card in the serif and at the largest type on the screen, because it is
  the thing a reader came for. The ledger beside it is the second half of the same
  moment, because the pipeline is the product.
- **Signature.** The ledger: a mono step number, the step in words, and the detail
  under it. One accent — teal — and it only ever carries the primary button, the live
  tab and the coverage meter.

## The measurement system

Nothing is placed by eye. Every value in `public/styles.css` is one of these tokens or
a sum of two, and a change that needs a new number adds a token instead.

| Token | Value | Used for |
|---|---|---|
| `--s1` … `--s9` | 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 · 80 | every padding, gap and margin |
| `--r1` … `--r4` | 8 · 12 · 16 · 24 | pills, controls, inner cards, the workspace card |
| `--t1` … `--t7` | 11 · 12.5 · 14 · 16 · 20 · 26 · 40 | labels, meta, body, lede, pane text, translation, headline |
| `--shadow-1`, `--shadow-2` | one hairline, one soft drop | the card at rest, the card in the workspace |

Three consequences worth keeping:

- **One text face for every script.** The panes use the UI sans, not the serif: a Latin
  serif has no Devanagari or Tamil glyphs, so the browser falls back per glyph and the
  matras land on dotted circles. The serif stays on the headline, which is English.
- **The translation is the largest type on the page** (26px) and sits on the sunk
  surface. Nothing else competes with it.
- **The button carries words, not symbols.** No glyph inside a control that also has a
  label; a keyboard shortcut is written in the hint beside it.

## Rules that follow

- **One warm neutral ramp**, paper to ink, in three surface steps. No hue gradients, no
  glows, no glass. Depth is a hairline plus one soft shadow, never both at once.
- **One accent**, teal, on the primary button, the live tab and the meter. It never
  carries body text, so it stays a signal rather than a colour scheme.
- **Two families plus a mono.** System sans for the interface, a serif for the headline
  and the translation itself, mono for figures and step numbers only.
- **Sentence case everywhere.** No uppercase labels, no wide tracking.
- **One number format**: `12,020`, tabular figures, in the mono.
- **Quiet chrome.** A banner appears only when it asks something: a detection the packs
  are unsure of, or a chosen source the text disagrees with.
- **The panes are the content.** Everything around them stays grey so they read first.
- **One way in per job.** The two panes translate; one command box answers the questions
  a translator cannot (`what language is this`, `the Tamil word for water`). Two boxes
  that both accept a sentence is the defect this file exists to prevent.
- **An example is a door.** Four chips under the headline fill the source and translate
  in one tap, so the first thing a visitor sees is a real result and its ledger, not an
  empty textarea.
- **Three tabs, no fourth.** Pipeline, packs, concepts. A panel that needs a fourth tab is
  a second product; the command router lives in the API, where it can be tested.

## Where it lives

- `public/styles.css` — the whole system: the ramp, the type scale, the two panes.
  `[hidden]` is the only hiding mechanism, so it wins over any class that sets `display`.
- `public/index.html` — the copy, in the product's own words.
- `public/app.js` — the trace table, the notes, the meter.

## Credit

The method used here — audit, direction, then passes in the order spacing, colour,
icons, copy, type, layout, details, visuals, motion — is the [unslop](https://github.com/heydamir/unslop)
skill by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), licensed CC BY 4.0.
The direction, the copy and every value in `styles.css` are this repository's own.
