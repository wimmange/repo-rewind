const META_SUBJECT =
  /^(meta tweaks?|tweaks?|minor (tweaks?|refactor(ing)?|code improvements?|changes?)|code style tweaks?|style tweaks?|style|cleanup|clean up|ternarify|refactor(\([^)]*\))?|chore(\([^)]*\))?|require node\.js [0-9.]+|fix (xo )?lint( issues?)?|es[0-9]+ify( the codebase)?|update (the )?(dependencies|deps|dev dependencies)|bundle dependencies)$/i;

// A commit is noise when nothing but its subject suggests what it did: no PR,
// no linked issue, and a subject that says "maintenance" rather than "reason".
export function isNoise(entry) {
  if (entry.pr) return false;
  if (entry.issues && entry.issues.length > 0) return false;
  return META_SUBJECT.test(String(entry.subject || '').trim());
}

export function summarize(entry) {
  const issueTitles = (entry.issues || []).map((issue) => issue.title).filter(Boolean);
  const prTitle = entry.pr && entry.pr.title ? String(entry.pr.title).trim() : '';
  const base = prTitle || entry.subject;
  let why = base;
  if (issueTitles.length > 0) {
    why += ' (fixes: ' + issueTitles.map((title) => JSON.stringify(title)).join(', ') + ')';
  }
  let confidence = 'low';
  if (entry.pr && issueTitles.length > 0) confidence = 'high';
  else if (entry.pr) confidence = 'medium';
  return { why, confidence };
}
