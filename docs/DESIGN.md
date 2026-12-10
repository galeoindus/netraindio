# Design

The screen is a printed dictionary you can use, not a dashboard. This file records the
direction so a later change can be checked against it instead of re-deciding taste.

## Direction

- **Product.** A translating system that runs on your own device, between 41 language
  packs, and shows every step it takes, including the words a pack cannot say. It is a
  dictionary and a rule set: the screen never implies a model it does not have.
- **Character.** Exact, unhurried, quietly warm.
- **World.** Paper and ink: an index card file, a printed page, a registration mark.
  That is what a word list you can inspect actually looks like.
- **Moments.** One: the two panes. The source sits on plain paper, the translation sits
  on a warmer card in the serif. The trace beside it is the second half of the same
  moment, because the pipeline is the product.
- **Signature.** The pipeline is a printed table: a mono step number, then the step in
  words. The newest step carries the one accent in the panel.

## Rules that follow

- **One warm neutral ramp**, paper to ink. No hue gradients, no glows, no coloured
  shadows, no glass. Depth is a hairline, or a surface step.
- **One accent**, ember, on the meter, the active tab and the newest step. The primary
  button is ink with paper text, so the accent never has to carry a control.
- **Two families plus a mono.** Inter for the interface, Newsreader for the headline and
  the translation itself, mono for figures and labels only.
- **Sentence case everywhere.** No uppercase labels, no wide tracking.
- **One number format**: `12,020`, tabular figures, in the mono.
- **Quiet chrome.** A banner appears only when it asks something: a detection the packs
  are unsure of, or a chosen source the text disagrees with.
- **The panes are the content.** Everything around them stays grey so they read first.
- **One way in per job.** The two panes translate; one command box answers the questions
  a translator cannot (`what language is this`, `the Tamil word for water`). Two boxes
  that both accept a sentence is the defect this file exists to prevent.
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
