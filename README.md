# repo-rewind

Answer **why** a line of code exists, not just who last touched it.

`git blame` tells you who changed a line and when. It almost never tells you why: the reasoning lives in the pull request, its body and the issues it closed. `repo-rewind` takes a `file:line-range`, walks the history of exactly those lines, and joins each commit to its pull request and linked issues.

## Install

Needs Node 20+ and `git`. There is nothing else to download.

```bash
git clone https://github.com/wimmange/repo-rewind.git
cd repo-rewind
npm install -g .
```

That puts `repo-rewind` on your PATH, so you can run it from inside any repository:

```bash
repo-rewind src/auth/session.ts:40-58 --repo .
```

Other ways in: `npm link` from the clone does the same without copying the files (handy while changing the tool), `node src/cli.js <file>:<lines>` runs it straight from a checkout, and `npx github:wimmange/repo-rewind <file>:<lines>` runs it with no install at all.

## Usage

```bash
# Print a Markdown report to stdout
repo-rewind src/auth/session.ts:40-58 --repo .

# Write REWIND.md in the repository root and a JSON report next to it
repo-rewind src/auth/session.ts:40-58 --repo . --md --out rewind.json

# Print the JSON report (stable contract, good for tools and AI agents)
repo-rewind src/auth/session.ts:40-58 --repo . --json
```

Options:

| Flag | Meaning |
| --- | --- |
| `--repo <dir>` | repository to inspect (default: `.`) |
| `--out <file>` | write the JSON report to a file |
| `--md` | write `REWIND.md` in the repository root |
| `--json` | print JSON instead of Markdown |
| `--token <token>` | GitHub token (default: `$GITHUB_TOKEN`) |
| `--anonymous` | query the public GitHub API when no token is set (60 requests/hour) |
| `--include-noise` | show meta commits in full instead of one line each |
| `--max-commits <n>` | keep only the newest `n` commits (default: 200) |
| `-h`, `--help` | show help |

Exit codes: `0` ok, `1` git or IO error, `2` bad usage.

## Example report

```markdown
### a1b2c3d — 2025-03-04 — fix(auth): refresh cookie on 401 (#412)

**Why:** Refresh cookie on 401 (fixes: "Session cookie not refreshed after login")

- Author: Ada Lovelace <ada@example.com>
- PR [412](https://github.com/acme/app/pull/412) — Refresh cookie on 401
- Issue [87](https://github.com/acme/app/issues/87) — Session cookie not refreshed after login (closed)
- Hunk `@@ -38,6 +38,9 @@`

Confidence: high
```

`confidence` is `high` when both a PR and a linked issue were found, `medium` when only the PR was found, and `low` for git-only data.

## Noise and first appearances

Long histories are full of `Meta tweaks` and `Require Node.js 8` commits that moved lines without explaining them. A commit is marked `noise: true` when it has no PR, no linked issue, and a maintenance-looking subject; the JSON keeps every entry, and the Markdown collapses noise to a one-line list under *Other commits*. `--include-noise` renders them in full.

The report also ends with **where these lines first appeared**: for each line in the range, the oldest commit where the pickaxe (`git log -S <text>`) saw that text enter or leave the file. It answers the question `git log -L` cannot: this line has not been rewritten since 2019, it just moved.

```markdown
## Where these lines first appeared

- line 5: `const line5 = "refreshed";` — c0c5d3f, 2025-03-04, "fix: refresh cookie (fixes #7)"
```

## How it gets the "why"

1. `git log -L <start>,<end>:<file>` — every commit that touched exactly those lines, renames and line drift handled by git.
2. `git show -s --format=%B <sha>` — the commit body, for `Fixes #123` references.
3. GitHub API — the PR (from a `(#412)` squash subject, a merge subject, or `/commits/<sha>/pulls`) and each referenced issue.
4. A deterministic summary plus a `confidence` value. Nothing is invented: with no PR, the `why` is exactly the commit subject.

Without `GITHUB_TOKEN` it still works on git data alone and says so in `warnings`; pass `--anonymous` to query the public API instead, which is enough for a handful of commits but capped at 60 requests/hour. With a token it caches responses in `.rewind-cache/` for 7 days, and stops early (with `partial: true`) rather than dying when the rate limit or auth fails.

## For AI coding agents

Before editing a file, an agent can run `repo-rewind <file>:<range> --json` and read why the existing code is there. That is the point: an agent that knows why a line exists is far less likely to delete the invariant it protects.

[`AGENTS.md`](AGENTS.md) in this repo has the short version, plus a snippet to copy into your own project's agent instructions.

## What v1 does not do

- No web UI, no knowledge graph, no embeddings.
- `git log -L` does not follow renames across a range; pass the current path.
- Line numbers drift between commits. Hunks are reported as git shows them; the `line_shift` field from the design is **not emitted** in v1.
- Commit *authorship* claims are not verified; every entry links a source you can click.
- `origins` is approximate: the pickaxe reports where a string's occurrence count changed, so a line that was deleted and later re-added points at the deletion. Lines shorter than 4 characters and blank lines are skipped.

## Tests

```bash
npm test
```

The suite builds real temporary git repositories, so it needs `git` and Node 20+ and no network. GitHub enrichment is tested with a mocked `fetch`, so there is no live API call.

## License

MIT — Copyright © 2026 [Wim Mangé](https://github.com/wimmange). See [LICENSE](LICENSE).
