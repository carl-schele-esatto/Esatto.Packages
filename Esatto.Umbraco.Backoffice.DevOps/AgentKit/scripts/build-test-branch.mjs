// Builds the `test` branch: a fresh branch off main with each waiting change merged in, in the order the site gave. A change that does not
// merge is left out (and said so), never allowed to stop the others. The same input gives the same commits, so a rebuild that was asked
// for twice leaves the same Test.
//
// Node built-ins only. Run by test-rebuild.yml; the result is the `included` and `conflicts` the site reads back in its check run.

import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MAX_CHANGES = 50;

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/;
const SHA_PATTERN = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const NO_HOOKS = process.platform === 'win32' ? 'NUL' : '/dev/null';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Esatto test builder',
  GIT_AUTHOR_EMAIL: 'test-builder@esatto.invalid',
  GIT_COMMITTER_NAME: 'Esatto test builder',
  GIT_COMMITTER_EMAIL: 'test-builder@esatto.invalid',
};

function run(repoDir, args, env = {}) {
  return spawnSync('git', ['-c', `core.hooksPath=${NO_HOOKS}`, '-c', 'commit.gpgsign=false', ...args], {
    cwd: repoDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ...env },
  });
}

function git(repoDir, args, env) {
  const result = run(repoDir, args, env);
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${(result.stderr || result.stdout || '').trim().split('\n')[0]}`);
  return result.stdout.trim();
}

function validName(name) {
  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) return false;
  // git's own rules on top: no "..", no "//", no trailing "/" or ".lock", no "@{"
  return spawnSync('git', ['check-ref-format', `refs/heads/${name}`], { encoding: 'utf8' }).status === 0;
}

function validate(branches) {
  if (!Array.isArray(branches)) throw new Error('The branches are not a list.');
  if (branches.length > MAX_CHANGES) throw new Error(`There are more than ${MAX_CHANGES} changes.`);

  const seen = new Set();
  for (const item of branches) {
    if (item === null || typeof item !== 'object') throw new Error('A change is not described.');
    if (!Number.isInteger(item.ticketId) || item.ticketId <= 0) throw new Error('A ticket id is not a positive whole number.');
    if (seen.has(item.ticketId)) throw new Error(`Ticket ${item.ticketId} is in the list twice.`);
    seen.add(item.ticketId);
    if (!validName(item.branch)) throw new Error(`The branch of ticket ${item.ticketId} is not a branch name.`);
    if (item.sha !== undefined && item.sha !== null && (typeof item.sha !== 'string' || !SHA_PATTERN.test(item.sha))) {
      throw new Error(`The commit of ticket ${item.ticketId} is not a full commit name.`);
    }
  }
}

/** The commit a branch name points at: a local branch first, then the one fetched from origin (a CI checkout has only those). */
function resolve(repoDir, name) {
  for (const ref of [`refs/heads/${name}`, `refs/remotes/origin/${name}`, `refs/remotes/${name}`]) {
    const found = run(repoDir, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  }
  return null;
}

const changedPaths = (repoDir, baseSha, target) =>
  new Set(git(repoDir, ['diff', '--name-only', '--no-renames', '-z', `${baseSha}...${target}`]).split('\0').filter(Boolean));

/**
 * Merges the given changes, in order, into a fresh `test` branch made from `base`, and leaves it checked out and clean.
 * `branches` is `[{ ticketId, branch, sha? }]`; with a `sha` that exact commit is merged (it must be on the branch), without one the tip.
 * Returns `{ included: [ticketId], conflicts: [{ ticketId, reason }] }`. Throws, before it has touched anything, on input it does not accept.
 */
export function buildTestBranch({ repoDir = '.', base = 'main', branches }) {
  validate(branches);
  if (!validName(base)) throw new Error('The base is not a branch name.');

  const baseSha = resolve(repoDir, base);
  if (!baseSha) throw new Error(`The base ${base} is not in this repository.`);

  // Whatever an earlier run left: an unfinished merge, edits, files nobody tracks.
  run(repoDir, ['merge', '--abort']);
  git(repoDir, ['reset', '--hard', '-q']);
  git(repoDir, ['checkout', '-q', '-f', '-B', 'test', baseSha]);
  git(repoDir, ['clean', '-fdq']);

  // Fixed names and dates, so that the same changes always make the same commits.
  const env = { ...IDENTITY };
  env.GIT_AUTHOR_DATE = env.GIT_COMMITTER_DATE = git(repoDir, ['show', '-s', '--format=%cI', baseSha]);

  const included = [];
  const conflicts = [];
  const touched = new Map();

  for (const { ticketId, branch, sha } of branches) {
    const tip = resolve(repoDir, branch);
    if (!tip) {
      conflicts.push({ ticketId, reason: 'branch not found' });
      continue;
    }

    let target = tip;
    if (sha) {
      if (run(repoDir, ['cat-file', '-e', `${sha}^{commit}`]).status !== 0) {
        conflicts.push({ ticketId, reason: 'commit not found' });
        continue;
      }
      if (run(repoDir, ['merge-base', '--is-ancestor', sha, tip]).status !== 0) {
        conflicts.push({ ticketId, reason: 'commit is not on the branch' });
        continue;
      }
      target = sha;
    }

    const merge = run(repoDir, ['merge', '--no-ff', '--no-edit', '--no-verify', '-m', `Test: ticket ${ticketId} (${branch})`, target], env);
    if (merge.status === 0) {
      included.push(ticketId);
      touched.set(ticketId, changedPaths(repoDir, baseSha, target));
      continue;
    }

    const unmerged = run(repoDir, ['diff', '--name-only', '--diff-filter=U', '-z']).stdout.split('\0').filter(Boolean);
    run(repoDir, ['merge', '--abort']);
    git(repoDir, ['reset', '--hard', '-q']);

    if (unmerged.length === 0) {
      conflicts.push({ ticketId, reason: 'could not be merged' });
      continue;
    }

    // The first change on test that touched one of the same files; when there is none, the file changed on main after the branch was made.
    const blocker = included.find((earlier) => unmerged.some((path) => touched.get(earlier).has(path)));
    conflicts.push({ ticketId, reason: blocker === undefined ? 'conflicts with main' : `conflicts with #${blocker}` });
  }

  return { included, conflicts };
}

// ---------------------------------------------------------------- the command line

/** `node build-test-branch.mjs --branches-file branches.json [--base main] [--repo .] [--out result.json]` → exit 0, or 2 when it cannot do it. */
export function main(argv) {
  let result;
  try {
    const options = {};
    for (let i = 0; i < argv.length; i += 2) {
      if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Cannot read the arguments at ${argv[i]}`);
      options[argv[i].slice(2)] = argv[i + 1];
    }
    if (!options['branches-file']) throw new Error('--branches-file is needed: the changes as a JSON file');

    const branches = JSON.parse(readFileSync(options['branches-file'], 'utf8'));
    result = buildTestBranch({ repoDir: options.repo ?? '.', base: options.base ?? 'main', branches });
    if (options.out) writeFileSync(options.out, JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`build-test-branch: ${error.message}`);
    return 2;
  }

  console.log(JSON.stringify(result, null, 2));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main(process.argv.slice(2)));

