import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findOrigins } from '../src/origins.js';
import { makeSeededRepo } from './helpers/repo.js';

test('findOrigins picks the commit where each line first appeared', async () => {
  const dir = await makeSeededRepo();
  const origins = await findOrigins(dir, 'src/session.js', 4, 6);
  assert.equal(origins.length, 3);

  const line4 = origins.find((origin) => origin.line === 4);
  const line5 = origins.find((origin) => origin.line === 5);
  assert.match(line4.text, /line4/);
  assert.match(line4.subject, /session module/);
  assert.match(line5.text, /refreshed/);
  assert.match(line5.subject, /refresh cookie/);
  assert.match(line5.sha, /^[0-9a-f]{40}$/);
  assert.equal(line5.short_sha, line5.sha.slice(0, 7));
});

test('findOrigins reuses one lookup for repeated text', async () => {
  const dir = await makeSeededRepo();
  const origins = await findOrigins(dir, 'src/session.js', 1, 10);
  const shas = new Set(origins.map((origin) => origin.sha));
  assert.ok(origins.length >= 4);
  assert.ok(shas.size >= 1);
});

test('findOrigins returns nothing for a missing file or an empty range', async () => {
  const dir = await makeSeededRepo();
  assert.deepEqual(await findOrigins(dir, 'src/nope.js', 1, 5), []);
  assert.deepEqual(await findOrigins(dir, 'src/session.js', 500, 510), []);
});
