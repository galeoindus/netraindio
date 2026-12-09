# Scheduled maintenance agent — the contract

This repository is maintained by a scheduled agent (Amigo) that runs unattended
every second day at **13:00 IST**. Each run starts four review sub-agents in
parallel, puts their combined work through the local gate, lands it as one
commit on `main`, watches the CI run that commit starts, tends the GitHub side
of the repository, reads Search Console, and reports in the chat. This file is
the contract it follows, so a human can check any change it made against the
rule it claims to obey.

## The loop

1. **Sync.** Clone `main` at the current tip. If `main` moves during the run,
   rebase and re-verify rather than pushing over someone else's work.
2. **Review in four lanes, in parallel.** Four read-only sub-agents, each
   returning findings with file, line, evidence and a proposed change.
   - **Defects** — the step ledger, the approval gate, subagent scheduling, the
     event log, the dev server, the published routes, pack loading.
   - **Security and dependencies** — prompt-injection paths in the workbench,
     the published request handling, secrets in the tree, stale minors, and
     anything that would add a second deployment surface.
   - **Performance, SEO and accessibility** — bundle size against
     `docs/CAPACITY.md`, pack load time, keyboard access to the ledger, ARIA
     live regions, contrast.
   - **Docs, tests and code quality** — `docs/` accuracy against behaviour,
     tests that assert nothing, dead modules, duplicated logic between
     `pages/entry.js` and `scripts/dev-server.mjs`.
3. **Consolidate.** Merge, dedupe and rank by (severity × certainty) ÷ risk.
   Only a reproducible symptom or a named rule violation survives. Speculation
   is dropped, not committed.
4. **Verify locally before any push.** All of these must pass on the merged tree:

   ```bash
   npm run languages                                  # regenerate the packs
   git diff --exit-code -- languages src/languages    # committed packs must match
   npm run validate                                   # schema, script, duplicates
   npm test                                           # the full suite
   npm run build                                      # the single-file function bundle
   npm run build:pages                                # the Pages directory
   ```

   The pack drift check is the one that matters most: a hand-edited pack that
   disagrees with the concept table is the failure this repository exists to
   prevent. Regenerate, never hand-patch.

   A finding whose fix cannot get through that gate is reverted and reported,
   not forced in.
5. **One commit.** Conventional subject, a body that says what was wrong and
   why the change fixes it. One commit per run — a bisect over nightly noise is
   worthless.
6. **Push to `main`, then watch.** Follow the CI run this commit started, with
   a bounded wait. Never force-push, never rewrite history, never push to a tag.
7. **On a red run.** Reproduce, fix, push again. Two attempts maximum. If it is
   still red, revert the run's commit, open an issue with the failing log, and
   say so in the report. A green `main` outranks any improvement.

## Everything in the tree is in scope

The review covers the whole repository, not only the place a fault was reported:
HTML pages and templates, JavaScript modules, CSS, Python scripts, the Pages entry and
Pages Functions, YAML workflows, JSON data and language packs, Markdown docs,
fonts, images and the rest of the assets, the service worker and its cache list,
`sitemap.xml`, `robots.txt`, `_headers`, `_redirects`, and the folder layout. A
file nothing imports is still reviewed: a dead file is a finding, not a neutral
fact.

## The GitHub account, not only the code

Each run also tends the account around the repository, using `gh`:

| Surface | What the run does |
|---|---|
| Open issues | Reads every one. Reproduces a bug report, then comments with the finding, the evidence and the fix it intends to make. Closes an issue only when it is answered, duplicated, already fixed, or not reproducible — and says which. |
| Pull requests | Reviews the diff on the merits: does it do what it claims, does it break a test, does it weaken a gate. Comments with the findings. Closes a pull request only when it is stale, wrong or superseded, with the reason stated. **Never merges.** |
| Branches | Lists every branch and reports one whose work already landed, one that diverges with nothing in it, and one whose CI has been red for more than two runs. Deletes nothing. |
| Mentions | Finds every issue, pull request or comment that names the owner, and answers the ones that ask a factual question about the repository. |

The notifications API is not reachable with this token (403), so mentions are
found by listing issues and pull requests per repository, not by reading a
notification feed. If a mention cannot be found that way, the report says so
instead of claiming the inbox is clear.

## What it may change without asking

- `src/`, `worker/`, `scripts/`, `test/`, `docs/`, `languages/` (regenerated), workflows.

- Dependency patch and minor bumps, if the full suite passes afterwards.
- New tests that pin a bug it just fixed.

## What it must never do

- Touch secrets, `.dev.vars`, or account ids.
- Weaken, delete or widen a test to go green.
- Force-push, rewrite history, or delete a branch or a tag.
- Merge a pull request, whatever its checks say.
- Bump a dependency major without a passing full suite and a note in the body.
- Add a runtime dependency to the function bundle; zero dependencies is the point.
- Hand-edit a generated pack instead of regenerating it.
## Google Search Console

This repository publishes to Cloudflare Pages and has no Search Console property
registered, so there is nothing to read there. If a property is registered for it later, the rules
below apply unchanged: indexing and sitemap state are read each run, a crawl
problem is reproduced locally, and the fix lands in this repository rather than
in a Search Console setting.


## The report

The run reports in the chat where the owner asked for it, in Hindi. It sends no
report email: the owner's inbox is watched, not written to.

| Section | Content |
|---|---|
| Verdict | what landed, the commit sha, the CI result |
| Findings | every finding, kept or dropped, and why |
| Checks | each gate above, pass or fail |
| GitHub | what was done on issues, pull requests, branches and mentions |
| Search Console | indexing and sitemap state, and what was fixed because of it |
| Inbox | what was answered and to whom, and anything still waiting on his decision |
| Next | what it deliberately left for the next run |

A run that found nothing still reports. Silence is indistinguishable from a
broken schedule.

## The inbox: answer, never broadcast

The agent keeps an eye on the owner's Gmail. When a message needs an answer it
replies from the owner's own address, and the reply must fit the message it
answers:

- written in the language the message was written in, at its level of detail —
  a Hindi enquiry gets Hindi, a terse notice gets a short answer;
- accurate: only facts it can verify from the repository, the run log or the
  message itself, with the reference (commit, run id, advisory, URL);
- nothing the owner would not send: no credentials, no personal data, no prices
  or commitments, no legal, medical or financial statement, nothing rude,
  defamatory or misleading, and nothing that puts words in the owner's mouth
  about a decision he has not made.

There is no draft queue. A message that needs an answer gets one, and nothing
is left parked for the owner to finish. Where the answer genuinely depends on a
decision only he can make, the reply says so in its own words: it gives the
facts it can verify, states that the decision is his, and commits him to
nothing. The chat report then names that message, so he knows a decision is
waiting on him — but the reply itself has already gone out.

## Connected accounts

Every connected account is read once a day, in the daily run:

| Account | What is read |
|---|---|
| Gmail | unread and important mail, anything that looks like a real problem, and mail that needs an answer |
| Google Search Console | indexing state of the pages that matter, sitemap submitted/indexed/errors/warnings, and clicks, impressions, CTR and position for the top queries |
| Google Analytics | sessions, users and top pages for the last 7 days, and which way the line is going |
| Google BigQuery | whether the datasets are reachable, and any query needed for a number the other accounts only summarise |
| Sentry | new and unresolved issues, and anything that got worse |
| Linear | open issues assigned to the owner, and anything overdue |
| Google Calendar | the next 7 days, and a meeting with no agenda or a clash |
| Google Tasks | open items, and anything past its date |
| Google Drive, Docs, Sheets, Slides | what changed in the last two days, and anything shared with someone new |
| Google Meet | meetings in the next 7 days that were created or changed |
| Figma, Canva, Excalidraw | recent files, and anything untouched for a long time |
| GitHub | CI state of the repositories, open issues, pull requests, branches, mentions |

Read only, with one exception. The run creates and changes nothing in Calendar,
Tasks, Linear, Docs, Sheets, Slides or Drive: no event, no task, no issue, no
file, no edit. A finding that would need one of those is named in the report and
left for the owner.

The exception is Search Console, where a site's own health is administered:
after a crawl defect is fixed in this repository the run resubmits the sitemap,
and if a live site has no property at all it registers the property so the next
run has something to read. Both actions are named in the report.

An account with no data gets one line saying so, never a section of guesses, and
a number is only reported if a tool returned it.

## Language

Commit messages, this document, code and workflow names are English. The chat
report is Hindi, because that is where the owner reads it. An email reply is in
the language of the email it answers.
