import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const pexec = promisify(execFile);

export async function gitIn(dir, args) {
  const { stdout } = await pexec('git', args, { cwd: dir });
  return stdout;
}

export async function commitIn(dir, message) {
  await pexec('git', ['add', '-A'], { cwd: dir });
  await pexec(
    'git',
    ['-c', 'user.name=Test User', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', message],
    { cwd: dir },
  );
}

export function sessionLines() {
  return Array.from({ length: 10 }, (_, index) => 'const line' + (index + 1) + ' = ' + (index + 1) + ';');
}

export async function makeSeededRepo() {
  const dir = await mkdtemp(join(tmpdir(), 'repo-rewind-'));
  await pexec('git', ['init', '-q'], { cwd: dir });
  await mkdir(join(dir, 'src'), { recursive: true });
  const lines = sessionLines();
  await writeFile(join(dir, 'src', 'session.js'), lines.join('\n') + '\n');
  await commitIn(dir, 'feat: add session module (#12)\n\nFixes #5');
  lines[4] = 'const line5 = "refreshed";';
  await writeFile(join(dir, 'src', 'session.js'), lines.join('\n') + '\n');
  await commitIn(dir, 'fix: refresh cookie (fixes #7)');
  return dir;
}
