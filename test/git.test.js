import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blameCommits,
  commitBody,
  headSha,
  historyForRange,
  parseLog,
  repoRoot,
} from '../src/git.js';
import { makeSeededRepo } from './helpers/repo.js';

const FIELD = String.fromCharCode(31);
const RECORD = String.fromCharCode(30);

test('historyForRange returns commits touching the range, newest first', async () => {
  const dir = await makeSeededRepo();
  const entries = await historyForRange(dir, 'src/session.js', 4, 6);
  assert.equal(entries.length, 2);
  assert.match(entries[0].subject, /refresh cookie/);
  assert.match(entries[1].subject, /session module/);
  assert.equal(entries[0].author.name, 'Test User');
  assert.match(entries[0].sha, /^[0-9a-f]{40}$/);
  assert.equal(entries[0].hunks.length, 1);
});

test('historyForRange only covers lines that changed', async () => {
  const dir = await makeSeededRepo();
  const entries = await historyForRange(dir, 'src/session.js', 1, 2);
  assert.equal(entries.length, 1);
  assert.match(entries[0].subject, /session module/);
});

test('blameCommits finds the commits behind a range', async () => {
  const dir = await makeSeededRepo();
  const shas = await blameCommits(dir, 'src/session.js', 4, 6);
  assert.ok(shas.length >= 1);
  for (const sha of shas) assert.match(sha, /^[0-9a-f]{40}$/);
});

test('commitBody returns the full commit message', async () => {
  const dir = await makeSeededRepo();
  const entries = await historyForRange(dir, 'src/session.js', 4, 6);
  const body = await commitBody(dir, entries[1].sha);
  assert.match(body, /Fixes #5/);
});

test('repoRoot and headSha resolve the repository', async () => {
  const dir = await makeSeededRepo();
  assert.equal(await repoRoot(dir), dir);
  assert.match(await headSha(dir), /^[0-9a-f]{40}$/);
});

test('parseLog ignores junk and keeps valid records', () => {
  const raw =
    'not a record' +
    RECORD +
    ['b'.repeat(40), 'Ada', 'ada@example.com', '2025-01-02T03:04:05Z', 'fix: thing'].join(FIELD) +
    "\n@@ -1,2 +1,3 @@\n" +
    RECORD +
    'short\n';
  const entries = parseLog(raw);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].author.name, 'Ada');
  assert.deepEqual(entries[0].hunks, ['@@ -1,2 +1,3 @@']);
});
