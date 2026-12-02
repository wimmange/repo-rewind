import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../src/summarize.js';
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

test('toMarkdown handles an empty history', () => {
  const doc = toJson({ target: { file: 'a.js', start: 1, end: 2 }, entries: [], warnings: [] });
  assert.match(toMarkdown(doc), /No commits touched this range/);
});
