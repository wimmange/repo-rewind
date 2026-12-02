# AGENTS.md

Guidance for coding agents working on `repo-rewind`, and the snippet to copy into your own repository.

## The rule

Before you edit a region of code you did not write, ask why it exists:

```bash
node src/cli.js src/github.js:40-70 --json
```

Read four fields per entry:

- `why` — the reason, taken from the PR title or the commit subject. Nothing is invented.
- `confidence` — `high` means a PR **and** a linked issue were found, `medium` a PR only, `low` git data only.
- `issues` — click them. A `high` entry whose issue says "crash when X" is telling you the code guards X.
- `origins` — when each line's text actually first appeared. A line that looks old in `git log -L` may simply have moved.

Treat a `high` entry as a constraint, not history: if the `why` cites a bug, deleting the line re-opens it. If `confidence` is `low`, you have no stated reason and should be more careful, not less.

No token? Add `--anonymous` (public API, 60 requests/hour). It is enough for a handful of commits.

## Working on this repo

- Node 20+, ESM, **zero runtime dependencies**. Do not add one without a strong reason.
- `npm test` must pass before you finish; it builds real temporary git repositories, so it needs `git` and no network.
- Keep the layers separate: git calls live in `src/git.js`, network in `src/github.js`, formatting in `src/render.js`, wording in `src/summarize.js`, the pickaxe in `src/origins.js`.
- Every new behaviour gets a test that builds a temp repo through `test/helpers/repo.js`.
- Never let a network failure throw: it becomes a warning, and the run still exits `0`.
- When you finish a milestone, tick it in `SPEC.md` rather than leaving the plan stale.

## Snippet for your own repository

Copy this into your project's `AGENTS.md`:

```markdown
Before editing code you did not write, run:

    repo-rewind <file>:<start>-<end> --json

Read `why`, `confidence`, `issues` and `origins`. If `why` cites an issue, read it
before deleting or rewriting the line. Low confidence means no stated reason:
change carefully and say what you assumed.
```
