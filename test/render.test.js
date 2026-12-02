import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNoise, summarize } from '../src/summarize.js';
import { toJson, toMarkdown } from '../src/render.js';

const base = {
  sha: 'a'.repeat(40),
  author: { name: 'Ada', email: 'ada@example.com' },
  committed_at: '2025-03-04T10:00:00Z',
  subject: 'fix(auth): refresh cookie (#412)',
  hunks: ['@@ -38,6 +38,9 @@'],
};

test('summarize uses the subject when there is no PR', () => {
  const result = summarize({ ...base, pr: null, issues: [] });
  assert.equal(result.why, base.subject);
  assert.equal(result.confidence, 'low');
});

test('summarize prefers the PR title and reports medium confidence', () => {
  const pr = { number: 412, title: 'Refresh cookie on 401', body: '', url: 'https://example.com/pull/412' };
  const result = summarize({ ...base, pr, issues: [] });
  assert.equal(result.why, 'Refresh cookie on 401');
  assert.equal(result.confidence, 'medium');
});

test('summarize appends linked issues and reports high confidence', () => {
  const pr = { number: 412, title: 'Refresh cookie on 401', body: '', url: 'https://example.com/pull/412' };
  const issues = [{ number: 87, title: 'Session cookie not refreshed', state: 'closed', url: 'https://example.com/issues/87' }];
  const result = summarize({ ...base, pr, issues });
  assert.equal(result.why, 'Refresh cookie on 401 (fixes: "Session cookie not refreshed")');
  assert.equal(result.confidence, 'high');
});

test('toMarkdown links the PR and the issue', () => {
  const entry = {
    ...base,
    why: 'Refresh cookie on 401',
    confidence: 'high',
    pr: { number: 412, title: 'Refresh cookie on 401', url: 'https://example.com/pull/412' },
    issues: [{ number: 87, title: 'Session cookie not refreshed', state: 'closed', url: 'https://example.com/issues/87' }],
  };
  const doc = toJson({
    repo: { owner: 'acme', name: 'app' },
    target: { file: 'src/session.js', start: 40, end: 58 },
    head: 'b'.repeat(40),
    entries: [entry],
    warnings: [],
  });
  const markdown = toMarkdown(doc);
  assert.match(markdown, /# REWIND: src\/session\.js:40-58/);
  assert.match(markdown, /acme\/app @ bbbbbbb/);
  assert.match(markdown, /PR \[412\]\(https:\/\/example\.com\/pull\/412\)/);
  assert.match(markdown, /Issue \[87\]\(https:\/\/example\.com\/issues\/87\)/);
});

test('toJson keeps the stable contract shape', () => {
  const doc = toJson({
    target: { file: 'a.js', start: 1, end: 2 },
    entries: [{ ...base, issues: [], pr: null }],
    warnings: ['one warning'],
    partial: true,
  });
  assert.equal(doc.schema, 'repo-rewind/v1');
  assert.equal(doc.repo.owner, null);
  assert.equal(doc.target.file, 'a.js');
  assert.equal(doc.entries[0].short_sha, 'aaaaaaa');
  assert.deepEqual(doc.entries[0].issues, []);
  assert.equal(doc.partial, true);
  assert.deepEqual(doc.warnings, ['one warning']);
});

test('isNoise flags maintenance subjects without a PR or issue', () => {
  assert.equal(isNoise({ subject: 'Meta tweaks', pr: null, issues: [] }), true);
  assert.equal(isNoise({ subject: 'Require Node.js 8', pr: null, issues: [] }), true);
  assert.equal(isNoise({ subject: 'Minor refactoring', pr: null, issues: [] }), true);
  assert.equal(isNoise({ subject: 'fix: refresh cookie', pr: null, issues: [] }), false);
  assert.equal(isNoise({ subject: 'Meta tweaks', pr: { number: 1 }, issues: [] }), false);
  assert.equal(
    isNoise({ subject: 'Meta tweaks', pr: null, issues: [{ number: 2, title: 'x' }] }),
    false,
  );
});

test('toMarkdown collapses noise commits to one line unless asked for them', () => {
  const entries = [
    { ...base, why: base.subject, confidence: 'low', noise: false, pr: null, issues: [] },
    {
      ...base,
      sha: 'c'.repeat(40),
      subject: 'Meta tweaks',
      why: 'Meta tweaks',
      confidence: 'low',
      noise: true,
      pr: null,
      issues: [],
    },
  ];
  const doc = toJson({ target: { file: 'a.js', start: 1, end: 2 }, entries, warnings: [] });

  const compact = toMarkdown(doc);
  assert.match(compact, /Other commits/);
  assert.match(compact, /- ccccccc \u2014 2025-03-04 \u2014 Meta tweaks/);
  assert.equal(compact.match(/\*\*Why:\*\*/g).length, 1);

  const full = toMarkdown(doc, { includeNoise: true });
  assert.doesNotMatch(full, /Other commits/);
  assert.equal(full.match(/\*\*Why:\*\*/g).length, 2);
});

test('toMarkdown lists where each line first appeared', () => {
  const doc = toJson({
    target: { file: 'a.js', start: 4, end: 5 },
    entries: [],
    origins: [
      {
        line: 4,
        text: 'const x = 1;',
        sha: 'd'.repeat(40),
        short_sha: 'ddddddd',
        committed_at: '2019-03-12T00:00:00Z',
        subject: 'Require Node.js 8',
      },
    ],
    warnings: [],
  });
  const markdown = toMarkdown(doc);
  assert.match(markdown, /Where these lines first appeared/);
  assert.match(markdown, /line 4: `const x = 1;`/);
  assert.match(markdown, /ddddddd, 2019-03-12, "Require Node.js 8"/);
});

test('toJson carries noise and origins through the contract', () => {
  const doc = toJson({
    target: { file: 'a.js', start: 1, end: 1 },
    entries: [{ ...base, noise: true, pr: null, issues: [] }],
    origins: [{ line: 1, text: 'x', sha: 'e'.repeat(40), short_sha: 'eeeeeee' }],
    warnings: [],
  });
  assert.equal(doc.entries[0].noise, true);
  assert.equal(doc.origins[0].line, 1);
  assert.equal(doc.origins[0].short_sha, 'eeeeeee');
});

test('toMarkdown handles an empty history', () => {
  const doc = toJson({ target: { file: 'a.js', start: 1, end: 2 }, entries: [], warnings: [] });
  assert.match(toMarkdown(doc), /No commits touched this range/);
});
