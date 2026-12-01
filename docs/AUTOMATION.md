# Scheduled maintenance agent — the contract

This repository is maintained by a scheduled agent (Amigo) that runs unattended
every second day at 13:00 IST. It reviews the tree with four parallel sub-agents,
verifies their combined work locally, lands it as one commit on `main`, watches
the resulting CI run, and reports by email. This file is the contract it follows,
so a human can check any change it made against the rule it claims to obey.

## The loop

1. **Sync.** Clone `main` at the current tip. If `main` moves during the run,
   rebase and re-verify rather than pushing over someone else's work.
2. **Review in four lanes, in parallel.** Four read-only sub-agents, each
   returning findings with file, line, evidence and a proposed change.
   - **Defects** — the step ledger, the approval gate, subagent scheduling, the
     event log, the dev server, the Worker routes, a pack that fails to load.
   - **Security and dependencies** — prompt-injection paths in the workbench,
     the Worker's request handling, secrets in the tree, stale minors, the
     `wrangler.toml` surface.
   - **Performance, SEO and accessibility** — bundle size against `CAPACITY.md`,
     pack load time, keyboard access to the ledger, ARIA on live regions,
     contrast, the single-file bundle staying small.
   - **Docs, tests and code quality** — `docs/` accuracy against behaviour, tests
     that assert nothing, dead modules, duplicated logic between the Worker and
     the dev server.
3. **Consolidate.** Merge, dedupe, rank by (severity × certainty) ÷ risk. Only a
   reproducible symptom or a named rule violation survives.
4. **Verify locally before any push.** All of these must pass:

   ```bash
   npm run languages                          # regenerate the packs
   git diff --exit-code -- languages src/languages   # committed packs must match
   npm run validate                           # schema, script, duplicates
   npm test                                   # the full suite
   npm run build                              # the single-file Worker bundle
   npm run build:pages                        # the Pages directory
   ```

   The pack drift check is the one that matters most here: a hand-edited pack
   that disagrees with the concept table is the failure this repository is built
   to prevent. Regenerate, never hand-patch.
5. **One commit.** Conventional subject, a body that says what was wrong and why
   the change fixes it. One commit per run.
6. **Push to `main`, then watch.** `gh run watch` on the run this commit started,
   bounded. Never force-push.
7. **On a red run.** Reproduce, fix, push again. Two attempts maximum, then
   revert the run's commit, open an issue with the log, and report it. A green
   `main` outranks any improvement.

## What it may change without asking

- `src/`, `worker/`, `scripts/`, `test/`, `docs/`, `languages/` (regenerated),
  workflows.
- Dependency patch and minor bumps, with the suite passing afterwards.
- New tests that pin a bug it just fixed.

## What it must never do

- Hand-edit a generated pack instead of regenerating it.
- Add a runtime dependency to the Worker bundle; zero dependencies is the point.
- Touch secrets, `.dev.vars`, or account ids in `wrangler.toml`.
- Weaken a test or widen a threshold to go green.
- Force-push, rewrite history, or delete a branch.
- Bump a dependency major without a passing full suite and a note in the body.

## The report

Every run ends with one email to the owner:

| Section | Content |
|---|---|
| Verdict | what landed, the commit sha, the CI result |
| Findings | every finding, kept or dropped, and why |
| Checks | the six gates above, pass or fail |
| Next | what it deliberately left for the next run |
| Accounts | one line each for Gmail, Sentry, Analytics, Calendar, Drive — status only, no credentials |

A run that found nothing still sends the report.
