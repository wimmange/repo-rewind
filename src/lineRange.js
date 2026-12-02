export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
    this.exitCode = 2;
  }
}

export function parseTarget(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) throw new UsageError('expected <file>:<lines>, for example src/app.js:10-20');
  const idx = raw.lastIndexOf(':');
  if (idx === -1) throw new UsageError('expected <file>:<lines>, got "' + raw + '"');
  const file = raw.slice(0, idx).trim();
  const spec = raw.slice(idx + 1).trim();
  if (!file) throw new UsageError('missing file name in "' + raw + '"');
  const match = /^([0-9]+)(?:-([0-9]+))?$/.exec(spec);
  if (!match) throw new UsageError('bad line range "' + spec + '", expected 12 or 10-20');
  const start = Number(match[1]);
  const end = match[2] === undefined ? start : Number(match[2]);
  if (start < 1 || end < 1) throw new UsageError('line numbers start at 1');
  if (end < start) throw new UsageError('reversed range "' + spec + '": start must be <= end');
  return { file, start, end };
}
