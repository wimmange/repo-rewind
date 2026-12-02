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
