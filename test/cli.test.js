import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { run, parseArgv } from '../src/cli.js';
import { makeSeededRepo } from './helpers/repo.js';

function sink() {
  const chunks = [];
  return { write: (text) => chunks.push(String(text)), text: () => chunks.join('') };
}

test('parseArgv reads flags and the target', () => {
  const opts = parseArgv(['src/app.js:1-2', '--repo', '/tmp/x', '--json', '--max-commits', '10'], {});
  assert.equal(opts.target, 'src/app.js:1-2');
  assert.equal(opts.repo, '/tmp/x');
  assert.equal(opts.json, true);
  assert.equal(opts.maxCommits, 10);
  assert.throws(() => parseArgv(['--max-commits', 'zero'], {}));
  assert.throws(() => parseArgv(['--nope'], {}));
});

test('run prints the JSON report for a good range', async () => {
  const dir = await makeSeededRepo();
  const stdout = sink();
  const stderr = sink();
  const code = await run(['src/session.js:4-6', '--repo', dir, '--json'], { stdout, stderr, env: {} });
  assert.equal(code, 0, stderr.text());
  const doc = JSON.parse(stdout.text());
  assert.equal(doc.schema, 'repo-rewind/v1');
  assert.equal(doc.entries.length, 2);
  // The report runs oldest -> newest, so the newest commit is last.
  assert.equal(doc.entries.length, 2);
  assert.match(doc.entries[0].subject, /session module/);
  assert.match(doc.entries[1].subject, /refresh cookie/);
  assert.match(doc.entries[1].why, /refresh cookie/);
  assert.equal(doc.entries[1].confidence, 'low');
});

test('run exits 2 on a reversed range', async () => {
  const dir = await makeSeededRepo();
  const stdout = sink();
  const stderr = sink();
  const code = await run(['src/session.js:9-4', '--repo', dir], { stdout, stderr, env: {} });
  assert.equal(code, 2);
  assert.match(stderr.text(), /reversed/);
  assert.equal(stdout.text(), '');
});

test('run exits 2 without a target', async () => {
  const stderr = sink();
  const code = await run([], { stdout: sink(), stderr, env: {} });
  assert.equal(code, 2);
  assert.match(stderr.text(), /missing/);
});

test('run writes --out and REWIND.md', async () => {
  const dir = await makeSeededRepo();
  const stderr = sink();
  const code = await run(
    ['src/session.js:1-10', '--repo', dir, '--out', 'out.json', '--md'],
    { stdout: sink(), stderr, env: {} },
  );
  assert.equal(code, 0, stderr.text());
  const json = JSON.parse(await readFile(join(dir, 'out.json'), 'utf8'));
  assert.equal(json.entries.length, 2);
  const markdown = await readFile(join(dir, 'REWIND.md'), 'utf8');
  assert.match(markdown, /## Why these lines exist/);
  assert.match(markdown, /fix: refresh cookie/);
});

test('run prints help', async () => {
  const stdout = sink();
  const code = await run(['--help'], { stdout, stderr: sink(), env: {} });
  assert.equal(code, 0);
  assert.match(stdout.text(), /Usage:/);
});

test('run exits 1 outside a git repository', async () => {
  const stderr = sink();
  const code = await run(['src/app.js:1', '--repo', '/tmp'], { stdout: sink(), stderr, env: {} });
  assert.equal(code, 1);
  assert.match(stderr.text(), /git/);
});
