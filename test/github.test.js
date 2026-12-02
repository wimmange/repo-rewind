import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  enrich,
  issueRefs,
  parseRemoteUrl,
  prNumberFromMerge,
  prNumberFromSubject,
} from '../src/github.js';

function mockFetch(routes) {
  let calls = 0;
  const fetchImpl = async (url) => {
    calls += 1;
    const body = routes[url];
    if (!body) {
      return { ok: false, status: 404, headers: { get: () => null }, json: async () => ({}) };
    }
    return {
      ok: true,
      status: 200,
      headers: { get: (name) => (name === 'x-ratelimit-remaining' ? '4999' : null) },
      json: async () => body,
    };
  };
  fetchImpl.calls = () => calls;
  return fetchImpl;
}

const SHA = 'a'.repeat(40);

test('parseRemoteUrl handles https, ssh and scp remotes', () => {
  assert.deepEqual(parseRemoteUrl('https://github.com/acme/app.git'), { owner: 'acme', name: 'app' });
  assert.deepEqual(parseRemoteUrl('https://github.com/acme/app'), { owner: 'acme', name: 'app' });
  assert.deepEqual(parseRemoteUrl('git@github.com:acme/app.git'), { owner: 'acme', name: 'app' });
  assert.deepEqual(parseRemoteUrl('ssh://git@github.com/acme/app.git'), { owner: 'acme', name: 'app' });
  assert.equal(parseRemoteUrl('https://gitlab.com/acme/app.git'), null);
});

test('PR numbers are read from squash and merge subjects', () => {
  assert.equal(prNumberFromSubject('fix(auth): refresh cookie (#412)'), 412);
  assert.equal(prNumberFromSubject('fix(auth): refresh cookie'), null);
  assert.equal(prNumberFromMerge('Merge pull request #77 from acme/cookie'), 77);
  assert.equal(prNumberFromMerge('fix: refresh cookie'), null);
});

test('issue references are read from bodies', () => {
  assert.deepEqual(issueRefs('Fixes #5'), [5]);
  assert.deepEqual(issueRefs('closes #9, refs #12'), [9, 12]);
  assert.deepEqual(issueRefs('no references here'), []);
});

test('enrich attaches the PR and its issues, then caches the answer', async () => {
  const routes = {};
  routes['https://api.github.com/repos/acme/app/pulls/7'] = {
    number: 7,
    title: 'Refresh cookie on 401',
    body: 'Fixes #42',
    html_url: 'https://github.com/acme/app/pull/7',
    merged_at: '2025-01-01T00:00:00Z',
    merge_commit_sha: 'b'.repeat(40),
  };
  routes['https://api.github.com/repos/acme/app/issues/42'] = {
    number: 42,
    title: 'Session cookie not refreshed after login',
    state: 'closed',
    html_url: 'https://github.com/acme/app/issues/42',
  };
  const cacheDir = await mkdtemp(join(tmpdir(), 'rw-cache-'));
  const warnings = [];
  const fetchImpl = mockFetch(routes);
  const entries = [{ sha: SHA, subject: 'fix: refresh cookie (#7)', body: '', pr: null, issues: [] }];

  const result = await enrich(entries, {
    owner: 'acme',
    name: 'app',
    token: 'test-token',
    fetchImpl,
    cacheDir,
    warnings,
  });

  assert.equal(result.partial, false);
  assert.deepEqual(warnings, []);
  assert.equal(entries[0].pr.number, 7);
  assert.deepEqual(entries[0].issues.map((issue) => issue.number), [42]);

  const before = fetchImpl.calls();
  await enrich([{ sha: SHA, subject: 'fix: refresh cookie (#7)', body: '', pr: null, issues: [] }], {
    owner: 'acme',
    name: 'app',
    token: 'test-token',
    fetchImpl,
    cacheDir,
    warnings: [],
  });
  assert.equal(fetchImpl.calls(), before);
});

test('enrich queries the public API in anonymous mode, without an auth header', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(init.headers);
    return {
      ok: true,
      status: 200,
      headers: { get: () => '60' },
      json: async () => ({ number: 7, title: 'Refresh cookie', body: '', html_url: 'u', merged_at: null, merge_commit_sha: 'c' }),
    };
  };
  const warnings = [];
  const entries = [{ sha: SHA, subject: 'fix: refresh cookie (#7)', body: '', pr: null, issues: [] }];
  await enrich(entries, { owner: 'acme', name: 'app', allowAnonymous: true, fetchImpl, warnings });
  assert.equal(entries[0].pr.number, 7);
  assert.equal(seen[0].authorization, undefined);
  assert.match(warnings[0], /60 requests/);
});

test('enrich degrades to git-only output without a token', async () => {
  const warnings = [];
  const fetchImpl = mockFetch({});
  const entries = [{ sha: SHA, subject: 'fix: refresh cookie', body: '', pr: null, issues: [] }];
  const result = await enrich(entries, { owner: 'acme', name: 'app', fetchImpl, warnings });
  assert.equal(result.partial, false);
  assert.equal(entries[0].pr, null);
  assert.match(warnings[0], /GITHUB_TOKEN/);
  assert.equal(fetchImpl.calls(), 0);
});

test('enrich stops instead of throwing on an auth failure', async () => {
  const warnings = [];
  const fetchImpl = async () => ({
    ok: false,
    status: 401,
    headers: { get: () => '4999' },
    json: async () => ({}),
  });
  const entries = [{ sha: SHA, subject: 'fix: refresh cookie (#7)', body: '', pr: null, issues: [] }];
  const result = await enrich(entries, { owner: 'acme', name: 'app', token: 'bad', fetchImpl, warnings });
  assert.equal(result.partial, true);
  assert.equal(entries[0].pr, null);
  assert.match(warnings[0], /401/);
});
