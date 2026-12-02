import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const API = 'https://api.github.com';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function parseRemoteUrl(url) {
  const raw = String(url || '').trim();
  let match = /^https?:\/\/(?:[^@/]+@)?github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(raw);
  if (match) return { owner: match[1], name: match[2] };
  match = /^git@github\.com:([^/]+)\/([^/]+?)(?:\.git)?$/i.exec(raw);
  if (match) return { owner: match[1], name: match[2] };
  match = /^ssh:\/\/git@github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/i.exec(raw);
  if (match) return { owner: match[1], name: match[2] };
  return null;
}

export function prNumberFromSubject(subject) {
  const match = /\(#([0-9]+)\)[ ]*$/.exec(String(subject || '').trim());
  return match ? Number(match[1]) : null;
}

export function prNumberFromMerge(subject) {
  const match = /^Merge pull request #([0-9]+)/.exec(String(subject || '').trim());
  return match ? Number(match[1]) : null;
}

export function issueRefs(text) {
  const found = new Set();
  const re = /(?:fixe[sd]|close[sd]|resolve[sd]|refs?)[ ]*#([0-9]+)/gi;
  const haystack = String(text || '');
  let match;
  while ((match = re.exec(haystack)) !== null) found.add(Number(match[1]));
  return [...found];
}

function cachePath(dir, owner, name, sha) {
  const key = (owner + '-' + name + '-' + sha).replace(/[^A-Za-z0-9._-]+/g, '_');
  return join(dir, key + '.json');
}

async function readCache(dir, owner, name, sha) {
  try {
    const raw = await readFile(cachePath(dir, owner, name, sha), 'utf8');
    const data = JSON.parse(raw);
    if (!data.cached_at || Date.now() - data.cached_at > CACHE_TTL_MS) return null;
    return data;
  } catch {
    return null;
  }
}

async function writeCache(dir, owner, name, sha, payload) {
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(cachePath(dir, owner, name, sha), JSON.stringify({ cached_at: Date.now(), ...payload }));
  } catch {
    // Cache is best-effort: never fail a run over it.
  }
}

export async function enrich(entries, options = {}) {
  const warnings = options.warnings || [];
  const result = { partial: false };
  const { owner, name, token } = options;
  const cacheDir = options.cacheDir || null;
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const budget = { left: options.maxLookups || 40 };

  if (!fetchImpl) {
    warnings.push('no fetch available; skipping GitHub lookup');
    return result;
  }
  if (!owner || !name) {
    warnings.push('no GitHub remote found; skipping PR and issue lookup');
    return result;
  }
  if (!token && !options.allowAnonymous) {
    warnings.push('GITHUB_TOKEN not set; producing git-only output (pass --anonymous to query the public API)');
    return result;
  }
  if (!token) {
    warnings.push('no token: using the public GitHub API, 60 requests per hour');
  }

  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'repo-rewind',
  };
  if (token) headers.authorization = 'Bearer ' + token;

  let remaining = null;

  const request = async (url) => {
    if (budget.left <= 0) return null;
    budget.left -= 1;
    let response;
    try {
      response = await fetchImpl(url, { headers });
    } catch {
      warnings.push('GitHub request failed: ' + url);
      return null;
    }
    const headerReader = response.headers && typeof response.headers.get === 'function' ? response.headers : null;
    const rawRemaining = headerReader ? headerReader.get('x-ratelimit-remaining') : null;
    if (rawRemaining !== null && rawRemaining !== undefined) {
      const parsed = Number(rawRemaining);
      if (!Number.isNaN(parsed)) remaining = parsed;
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        warnings.push('GitHub API returned ' + response.status + '; stopping lookup (partial result)');
        budget.left = 0;
        result.partial = true;
      }
      return null;
    }
    try {
      return await response.json();
    } catch {
      return null;
    }
  };

  for (const entry of entries) {
    if (remaining !== null && remaining < 20) {
      warnings.push('GitHub rate limit nearly exhausted; stopping lookup (partial result)');
      result.partial = true;
      break;
    }

    const cached = cacheDir ? await readCache(cacheDir, owner, name, entry.sha) : null;
    if (cached) {
      entry.pr = cached.pr || null;
      entry.issues = cached.issues || [];
      continue;
    }

    let pr = null;
    const fromSubject = prNumberFromSubject(entry.subject) || prNumberFromMerge(entry.subject);
    if (fromSubject) pr = await request(API + '/repos/' + owner + '/' + name + '/pulls/' + fromSubject);
    if (!pr) {
      const list = await request(API + '/repos/' + owner + '/' + name + '/commits/' + entry.sha + '/pulls');
      if (Array.isArray(list) && list.length > 0) pr = list.find((item) => item.merged_at) || list[0];
    }

    const numbers = new Set([...issueRefs(entry.subject), ...issueRefs(entry.body)]);
    if (pr) for (const number of issueRefs(pr.body)) numbers.add(number);

    const issues = [];
    for (const number of [...numbers].slice(0, 3)) {
      const issue = await request(API + '/repos/' + owner + '/' + name + '/issues/' + number);
      if (issue) {
        issues.push({ number: issue.number, title: issue.title, state: issue.state, url: issue.html_url });
      }
    }

    entry.pr = pr
      ? {
          number: pr.number,
          title: pr.title,
          body: pr.body || '',
          url: pr.html_url,
          merged_at: pr.merged_at || null,
          merge_sha: pr.merge_commit_sha || null,
        }
      : null;
    entry.issues = issues;

    if (cacheDir) await writeCache(cacheDir, owner, name, entry.sha, { pr: entry.pr, issues });
  }

  return result;
}
