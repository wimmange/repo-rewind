import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const pexec = promisify(execFile);

const FIELD = String.fromCharCode(31);
const RECORD = String.fromCharCode(30);
// The record marker goes in FRONT of each commit: git prints the patch after
// the formatted header, so a trailing marker would split the patch away.
const LOG_FORMAT = '%x1e' + ['%H', '%an', '%ae', '%aI', '%s'].join('%x1f');

export class GitError extends Error {
  constructor(message) {
    super(message);
    this.name = 'GitError';
  }
}

export async function git(args, cwd) {
  try {
    const { stdout } = await pexec('git', args, { cwd, maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  } catch (err) {
    const detail = String(err.stderr || err.message || '')
      .trim()
      .split('\n')[0];
    throw new GitError('git ' + args[0] + ' failed' + (detail ? ': ' + detail : ''));
  }
}

export async function repoRoot(cwd) {
  return (await git(['rev-parse', '--show-toplevel'], cwd)).trim();
}

export async function headSha(cwd) {
  return (await git(['rev-parse', 'HEAD'], cwd)).trim();
}

export async function remoteOrigin(cwd) {
  return (await git(['remote', 'get-url', 'origin'], cwd)).trim();
}

function hunkHeaders(patch) {
  const headers = [];
  for (const line of String(patch || '').split('\n')) {
    if (line.startsWith('@@ ')) headers.push(line.trim());
  }
  return headers;
}

export function parseLog(raw) {
  const entries = [];
  for (const chunk of String(raw).split(RECORD)) {
    const text = chunk.replace(/^[\r\n]+/, '');
    if (!text.trim()) continue;
    const nl = text.indexOf('\n');
    const header = nl === -1 ? text : text.slice(0, nl);
    const patch = nl === -1 ? '' : text.slice(nl + 1);
    const fields = header.split(FIELD);
    if (fields.length < 5) continue;
    const sha = fields[0];
    if (!/^[0-9a-f]{40}$/.test(sha)) continue;
    entries.push({
      sha,
      author: { name: fields[1], email: fields[2] },
      committed_at: fields[3],
      subject: fields[4],
      hunks: hunkHeaders(patch),
      body: '',
      pr: null,
      issues: [],
    });
  }
  return entries;
}

export async function historyForRange(cwd, file, start, end) {
  const raw = await git(
    ['log', '--no-color', '--format=' + LOG_FORMAT, '-L', start + ',' + end + ':' + file],
    cwd,
  );
  return parseLog(raw);
}

export async function blameCommits(cwd, file, start, end) {
  const raw = await git(['blame', '--line-porcelain', '-L', start + ',' + end, '--', file], cwd);
  const shas = new Set();
  for (const line of raw.split('\n')) {
    const match = /^([0-9a-f]{40}) [0-9]+ [0-9]+/.exec(line);
    if (match) shas.add(match[1]);
  }
  return [...shas];
}

export async function commitBody(cwd, sha) {
  try {
    return (await git(['show', '-s', '--format=%B', sha], cwd)).trim();
  } catch {
    return '';
  }
}
