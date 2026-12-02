#!/usr/bin/env node
import process from 'node:process';
import path from 'node:path';
import { writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseTarget, UsageError } from './lineRange.js';
import {
  GitError,
  blameCommits,
  commitBody,
  headSha,
  historyForRange,
  remoteOrigin,
  repoRoot,
} from './git.js';
import { enrich, parseRemoteUrl } from './github.js';
import { isNoise, summarize } from './summarize.js';
import { findOrigins } from './origins.js';
import { toJson, toMarkdown } from './render.js';

export const HELP = [
  'repo-rewind — why does this code exist?',
  '',
  'Usage:',
  '  repo-rewind <file>:<lines> [options]',
  '',
  'Examples:',
  '  repo-rewind src/auth/session.ts:40-58 --repo . --md',
  '  repo-rewind src/cli.js:10 --json',
  '',
  'Options:',
  '  --repo <dir>        repository to inspect (default: .)',
  '  --out <file>        write the JSON report to a file',
  '  --md                write REWIND.md in the repository root',
  '  --json              print the JSON report instead of Markdown',
  '  --token <token>     GitHub token (default: $GITHUB_TOKEN)',
  '  --anonymous         query the public GitHub API when no token is set',
  '  --include-noise     show meta commits in full instead of one line',
  '  --max-commits <n>   keep only the newest n commits (default: 200)',
  '  -h, --help          show this help',
  '',
  'Exit codes: 0 ok, 1 git or IO error, 2 bad usage.',
].join('\n');

const VALUE_FLAGS = new Set(['--repo', '--out', '--token', '--max-commits']);

export function parseArgv(argv, env = process.env) {
  const opts = {
    repo: process.cwd(),
    out: null,
    md: false,
    json: false,
    anonymous: false,
    includeNoise: false,
    token: env.GITHUB_TOKEN || null,
    maxCommits: 200,
    help: false,
    target: null,
  };
  const positional = [];

  const setValue = (flag, value) => {
    if (flag === '--repo') opts.repo = value;
    else if (flag === '--out') opts.out = value;
    else if (flag === '--token') opts.token = value;
    else if (flag === '--max-commits') {
      if (!/^[0-9]+$/.test(value) || Number(value) < 1) {
        throw new UsageError('--max-commits must be a positive integer');
      }
      opts.maxCommits = Number(value);
    }
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i]);
    if (arg === '--help' || arg === '-h') {
      opts.help = true;
      continue;
    }
    if (arg === '--json') {
      opts.json = true;
      continue;
    }
    if (arg === '--md') {
      opts.md = true;
      continue;
    }
    if (arg === '--anonymous') {
      opts.anonymous = true;
      continue;
    }
    if (arg === '--include-noise') {
      opts.includeNoise = true;
      continue;
    }
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined || String(value).startsWith('--')) {
        throw new UsageError(arg + ' needs a value');
      }
      i += 1;
      setValue(arg, String(value));
      continue;
    }
    if (arg.startsWith('--') && arg.includes('=')) {
      const eq = arg.indexOf('=');
      const flag = arg.slice(0, eq);
      if (!VALUE_FLAGS.has(flag)) throw new UsageError('unknown option ' + flag);
      setValue(flag, arg.slice(eq + 1));
      continue;
    }
    if (arg.startsWith('-') && arg !== '-') throw new UsageError('unknown option ' + arg);
    positional.push(arg);
  }

  if (positional.length > 1) throw new UsageError('unexpected extra argument: ' + positional[1]);
  opts.target = positional[0] || null;
  return opts;
}

export async function run(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const env = io.env || process.env;
  const warnings = [];

  let opts;
  let target;
  try {
    opts = parseArgv(argv, env);
    if (opts.help) {
      stdout.write(HELP + '\n');
      return 0;
    }
    if (!opts.target) throw new UsageError('missing <file>:<lines> argument');
    target = parseTarget(opts.target);
  } catch (err) {
    if (err instanceof UsageError) {
      stderr.write('repo-rewind: ' + err.message + '\n');
      return 2;
    }
    throw err;
  }

  try {
    const root = await repoRoot(opts.repo);
    let entries = await historyForRange(root, target.file, target.start, target.end);
    if (entries.length === 0) {
      const blamed = await blameCommits(root, target.file, target.start, target.end).catch(() => []);
      if (blamed.length > 0) {
        warnings.push('git log -L found no commits for this range although blame did; try a wider range');
      }
    }
    entries = entries.reverse().slice(-opts.maxCommits);

    for (const entry of entries) entry.body = await commitBody(root, entry.sha);

    const origins = await findOrigins(root, target.file, target.start, target.end);

    let remote = null;
    try {
      remote = parseRemoteUrl(await remoteOrigin(root));
    } catch {
      remote = null;
    }

    let partial = false;
    if (remote && (opts.token || opts.anonymous)) {
      const result = await enrich(entries, {
        owner: remote.owner,
        name: remote.name,
        token: opts.token,
        allowAnonymous: opts.anonymous,
        fetchImpl: io.fetchImpl,
        cacheDir: path.join(root, '.rewind-cache'),
        warnings,
      });
      partial = Boolean(result.partial);
    } else if (!remote) {
      warnings.push('no GitHub remote found; skipping PR and issue lookup (git-only output)');
    } else {
      warnings.push('GITHUB_TOKEN not set; skipping PR and issue lookup (git-only output)');
    }

    for (const entry of entries) {
      Object.assign(entry, summarize(entry));
      entry.noise = isNoise(entry);
    }

    const doc = toJson({
      repo: remote || {},
      target,
      head: await headSha(root).catch(() => null),
      entries,
      origins,
      warnings,
      partial,
    });

    if (opts.out) {
      await writeFile(path.resolve(root, opts.out), JSON.stringify(doc, null, 2) + '\n');
    }
    if (opts.md) {
      await writeFile(path.join(root, 'REWIND.md'), toMarkdown(doc, { includeNoise: opts.includeNoise }));
    }
    if (opts.json) stdout.write(JSON.stringify(doc, null, 2) + '\n');
    else stdout.write(toMarkdown(doc, { includeNoise: opts.includeNoise }));

    for (const warning of warnings) stderr.write('repo-rewind: warning: ' + warning + '\n');
    return 0;
  } catch (err) {
    stderr.write('repo-rewind: ' + (err instanceof GitError || err instanceof Error ? err.message : String(err)) + '\n');
    return 1;
  }
}

// Compare resolved paths: `npm install -g` runs us through a symlink in bin/,
// while import.meta.url already points at the real file, so comparing the raw
// strings made an installed copy exit silently with no output.
const invokedDirectly = (() => {
  try {
    if (!process.argv[1]) return false;
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  run(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
