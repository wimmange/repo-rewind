# repo-rewind \u2014 v1 spec

## One-line pitch

`repo-rewind <file>:<line>` reconstructs **why** a line of code exists: the commits that touched it, the PRs that carried them, and the issue titles they closed.

## The problem

New teammates and AI coding agents can see *what* code does and *who* last touched a line. They cannot see *why* it is that way: the bug it fixed, the constraint the author was under. That reasoning is scattered across terse commit messages, PR bodies, linked issues and in-repo ADRs, so recovering it costs 20\u201340 minutes per line and is usually skipped.

## The insight

The "why" is almost never in `git log`; it is in the **PR \u2194 commit link**, and that link is a number:

- Squash merges: the subject ends in `(#412)`.
- Non-squash: `GET /repos/{owner}/{repo}/commits/{sha}/pulls`.
- Merge subjects: `Merge pull request #412 from \u2026`.
- `Fixes #87` / `Closes #87` in commit or PR bodies.

So v1 is a **join problem, not a graph problem**.

## Scope

A CLI taking a file path and line range and producing one resolved answer:

```bash
repo-rewind src/auth/session.ts:40-58 --repo . --out rewind.json
```

Per commit touching the range, oldest \u2192 newest: sha, author, date, subject, hunks, PR (number/title/body/url/merged_at/merge sha), issues, a one-line `why` and a `confidence`. `--md` writes `REWIND.md`.

**Non-goals for v1:** web UI, knowledge graph, embeddings, multi-repo, write-back, hosted service.

## Architecture

```
repo-rewind/
  src/
    cli.js            # arg parsing, pipeline orchestration, exit codes
    lineRange.js      # file:line-range parsing and validation
    git.js            # git plumbing -> commits[]
    github.js         # PR + issue lookup, caching, rate limits
    summarize.js      # deterministic "why" string per commit
    render.js         # JSON contract + Markdown
  test/
    helpers/repo.js   # temp git repo fixtures
    *.test.js
  README.md
  SPEC.md
```

Node 20+, ESM, **zero dependencies**. Tests use `node:test`. Everything works offline on fixtures; live API calls are mocked in tests.

## Git layer

All git calls via `execFile('git', [...])` \u2014 never a shell string.

1. `git log --no-color --format=<record> -L <start>,<end>:<file>` \u2014 history of exactly the range. The record marker sits in **front** of each commit, because git prints the patch after the formatted header; a trailing marker would split each patch away from its commit.
2. `git blame --line-porcelain -L <start>,<end> -- <file>` \u2014 run only as a fallback when `-L` returns nothing.
3. `git show -s --format=%B <sha>` \u2014 commit body, for issue references.
4. `git rev-parse --show-toplevel` / `HEAD` and `git remote get-url origin`.

`.git-blame-ignore-revs` is not applied in v1 (documented); `-L` already avoids pure-formatting churn when the selected lines did not change.

## GitHub layer

- Auth: `GITHUB_TOKEN`. Without it, produce git-only output with a warning; **never crash**.
- PR lookup order: `(#N)` in the subject \u2192 `/commits/{sha}/pulls` \u2192 `Merge pull request #N`.
- Issues: `Fixes|Closes|Resolves|Refs #N` in subject, commit body and PR body (max 3 per commit).
- Cache: `.rewind-cache/<owner>-<name>-<sha>.json`, 7-day TTL.
- Rate limits: stop below 20 remaining; on 401/403 stop and mark `partial: true`.
- Any network error is a warning, never a failed run.

## The "why" summary

Deterministic, no model call: PR title if present else commit subject; append issue titles as `(fixes: "\u2026")`; confidence `high` (PR + issue), `medium` (PR only), `low` (git only). Never invent text.

## JSON contract

```json
{
  "schema": "repo-rewind/v1",
  "generated_at": "2026-12-02T00:00:00Z",
  "repo": { "owner": "acme", "name": "app", "head": "a1b2c3d" },
  "target": { "file": "src/auth/session.ts", "start": 40, "end": 58 },
  "entries": [
    {
      "sha": "a1b2c3d4e5f6...",
      "short_sha": "a1b2c3d",
      "author": { "name": "", "email": "" },
      "committed_at": "2025-03-04T10:00:00Z",
      "subject": "fix(auth): refresh cookie on 401 (#412)",
      "why": "Refresh cookie on 401 (fixes: \"Session cookie not refreshed after login\")",
      "confidence": "high",
      "hunks": ["@@ -38,6 +38,9 @@"],
      "pr": { "number": 412, "title": "", "body": "", "url": "", "merged_at": "", "merge_sha": "" },
      "issues": [{ "number": 87, "title": "", "state": "closed", "url": "" }]
    }
  ],
  "origins": [
    { "line": 40, "text": "const x = 1;", "sha": "a1b2c3d...", "short_sha": "a1b2c3d", "committed_at": "2025-03-04T10:00:00Z", "subject": "fix(auth): refresh cookie on 401 (#412)" }
  ],
  "partial": false,
  "warnings": []
}
```

Stable field names, `schema` string for versioning. JSON is the source of truth; Markdown is rendered from it.

## Milestones

1. Skeleton, arg parsing, range validation (exit 2), passing tests. \u2714
2. Git extraction (`-L`, blame fallback, bodies, hunks), tests on temp repos. \u2714
3. JSON output contract + `--out`, snapshot tests. \u2714
4. Markdown render (`REWIND.md`), snapshot tests. \u2714
5. GitHub enrichment with mocked fetch, cache, rate-limit degradation. \u2714
6. README with real example output + the `AGENTS.md` snippet. Partially: README yes, `AGENTS.md` snippet still to add.
7. Noise classification: `noise` flag, collapsed to one line in Markdown, `--include-noise` for the full block. \u2714
8. Pickaxe `origins`: per-line first appearance via `git log -S`, cached per unique line text. \u2714

## Known limitations

- Line numbers drift across commits; hunks are reported as git shows them and the `line_shift` field is not emitted in v1.
- `git log -L` does not follow renames; pass the current path.
- `origins` is populated with the pickaxe, which reports where a string's occurrence count changed: a line deleted and re-added later points at the deletion, so treat it as a close approximation, not proof. Blank lines and lines under 4 characters are skipped, and at most 60 distinct lines are looked up per run.
- `noise` is a subject pattern, not a diff analysis: `Meta tweaks` that genuinely changed behaviour is still flagged noise, which is why the JSON keeps it and Markdown only compresses it.
