// Temporary git repositories for the tests. Not a test file itself.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// Nothing of the machine's own git setup (signing, line endings, hooks, identity) may reach the tests, or the scripts they test.
Object.assign(process.env, {
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com',
  GIT_TERMINAL_PROMPT: '0',
});

export const git = (repo, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, encoding: 'utf8' }).trim();

const created = [];
export function makeRepo(files = { 'Lindahls/Views/Home.cshtml': 'a\nb\nc\n' }) {
  const repo = mkdtempSync(join(tmpdir(), 'agentkit-'));
  created.push(repo);
  git(repo, 'init', '-q', '-b', 'main');
  write(repo, files);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  return repo;
}

export function write(repo, files) {
  for (const [path, content] of Object.entries(files)) {
    const full = join(repo, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

/** A branch off `from` with the given files written and committed; returns the commit. Leaves `main` checked out. */
export function branch(repo, name, files, { from = 'main', remove = [], message = name } = {}) {
  git(repo, 'checkout', '-q', '-B', name, from);
  write(repo, files);
  for (const path of remove) rmSync(join(repo, path));
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', message);
  const sha = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'checkout', '-q', 'main');
  return sha;
}

export const cleanUp = () => { for (const repo of created.splice(0)) rmSync(repo, { recursive: true, force: true }); };
