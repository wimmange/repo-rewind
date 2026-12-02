import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { git } from './git.js';

const FIELD = String.fromCharCode(31);
const MAX_TEXT_LENGTH = 200;
const MIN_TEXT_LENGTH = 4;

// `git log -S` is the pickaxe: it reports commits where the number of
// occurrences of a string changed. The oldest such commit is a close, cheap
// approximation of "when this line of text first appeared in this file".
async function originForText(root, text, file) {
  try {
    const raw = await git(
      ['log', '--no-color', '--reverse', '--format=%H%x1f%aI%x1f%s', '-S', text, '--', file],
      root,
    );
    const first = raw.split('\n').find((line) => line.trim());
    if (!first) return null;
    const [sha, committed_at, subject] = first.split(FIELD);
    if (!/^[0-9a-f]{40}$/.test(sha)) return null;
    return { sha, short_sha: sha.slice(0, 7), committed_at, subject };
  } catch {
    return null;
  }
}

export async function findOrigins(root, file, start, end, options = {}) {
  const maxLookups = options.maxLookups || 60;

  let raw;
  try {
    raw = await readFile(join(root, file), 'utf8');
  } catch {
    return [];
  }

  const lines = raw.split('\n');
  const wanted = [];
  for (let number = start; number <= end && number <= lines.length; number += 1) {
    const text = lines[number - 1];
    if (typeof text !== 'string') continue;
    if (text.trim().length < MIN_TEXT_LENGTH) continue;
    if (text.length > MAX_TEXT_LENGTH) continue;
    wanted.push({ line: number, text });
  }

  const seen = new Map();
  const origins = [];
  for (const item of wanted) {
    if (seen.size >= maxLookups && !seen.has(item.text)) break;
    if (!seen.has(item.text)) seen.set(item.text, await originForText(root, item.text, file));
    const origin = seen.get(item.text);
    if (origin) origins.push({ line: item.line, text: item.text, ...origin });
  }
  return origins;
}
