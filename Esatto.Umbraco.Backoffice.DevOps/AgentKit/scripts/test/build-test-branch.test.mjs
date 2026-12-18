import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildTestBranch } from '../build-test-branch.mjs';
import { branch, cleanUp, git, makeRepo, write } from './git-helpers.mjs';

after(cleanUp);

const script = fileURLToPath(new URL('../build-test-branch.mjs', import.meta.url));
const HOME = 'Lindahls/Views/Home.cshtml';
const BASE = { [HOME]: 'a\nb\nc\nd\ne\n', 'Lindahls/wwwroot/css/site.css': 'x{}\n' };
const entry = (ticketId, extra = {}) => ({ ticketId, branch: `automate/ticket-${ticketId}`, ...extra });
const build = (repo, branches) => buildTestBranch({ repoDir: repo, base: 'main', branches });
const show = (repo, path) => readFileSync(join(repo, path), 'utf8');
const head = (repo) => git(repo, 'rev-parse', 'HEAD');
const tree = (repo, ref = 'HEAD') => git(repo, 'rev-parse', `${ref}^{tree}`);

describe('changes that do not touch each other', () => {
  const repo = makeRepo(BASE);
  branch(repo, 'automate/ticket-12', { 'Lindahls/Views/About.cshtml': 'about\n' });
  branch(repo, 'automate/ticket-13', { 'Lindahls/wwwroot/css/site.css': 'x{color:red}\n' });
  const mainBefore = git(repo, 'rev-parse', 'main');
  const result = build(repo, [entry(12), entry(13)]);

  it('are both included, in the order they were given', () => {
    assert.deepEqual(result, { included: [12, 13], conflicts: [] });
  });

  it('are both on test, which is checked out and clean', () => {
    assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'test');
    assert.equal(show(repo, 'Lindahls/Views/About.cshtml'), 'about\n');
    assert.equal(show(repo, 'Lindahls/wwwroot/css/site.css'), 'x{color:red}\n');
    assert.equal(git(repo, 'status', '--porcelain'), '');
  });

  it('are joined one merge at a time, first the first', () => {
    const merges = git(repo, 'log', '--merges', '--format=%s', 'main..test').split('\n');
    assert.deepEqual(merges, ['Test: ticket 13 (automate/ticket-13)', 'Test: ticket 12 (automate/ticket-12)']);
  });

  it('leave main where it was', () => {
    assert.equal(git(repo, 'rev-parse', 'main'), mainBefore);
    assert.equal(git(repo, 'log', '--format=%s', '-1', 'main'), 'base');
  });
});

describe('an empty list', () => {
  it('leaves test equal to main', () => {
    const repo = makeRepo(BASE);
    git(repo, 'branch', 'test', 'HEAD~0');
    branch(repo, 'old-work', { 'Lindahls/Views/Old.cshtml': 'old\n' }, { from: 'main' });
    git(repo, 'checkout', '-q', 'test');
    git(repo, 'merge', '-q', '--no-edit', 'old-work');
    assert.notEqual(git(repo, 'rev-parse', 'test'), git(repo, 'rev-parse', 'main'));

    assert.deepEqual(build(repo, []), { included: [], conflicts: [] });
    assert.equal(git(repo, 'rev-parse', 'test'), git(repo, 'rev-parse', 'main'));
    assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'test');
    assert.equal(existsSync(join(repo, 'Lindahls/Views/Old.cshtml')), false);
  });
});

describe('two changes to the same lines', () => {
  const repo = makeRepo(BASE);
  branch(repo, 'automate/ticket-12', { [HOME]: 'a\nB-FROM-12\nc\nd\ne\n' });
  branch(repo, 'automate/ticket-13', { [HOME]: 'a\nB-FROM-13\nc\nd\ne\n' });
  branch(repo, 'automate/ticket-14', { 'Lindahls/Views/Contact.cshtml': 'contact\n' });
  const result = build(repo, [entry(12), entry(13), entry(14)]);

  it('keep the first and leave out the second, naming the first', () => {
    assert.deepEqual(result, { included: [12, 14], conflicts: [{ ticketId: 13, reason: 'conflicts with #12' }] });
  });

  it('leave nothing of the one left out, and no merge half done', () => {
    assert.equal(show(repo, HOME), 'a\nB-FROM-12\nc\nd\ne\n');
    assert.equal(git(repo, 'status', '--porcelain'), '');
    assert.equal(existsSync(join(repo, '.git', 'MERGE_HEAD')), false);
  });

  it('let the ones after it join', () => {
    assert.equal(show(repo, 'Lindahls/Views/Contact.cshtml'), 'contact\n');
  });
});

describe('who a conflict is with', () => {
  it('is the first change on test that touched the same file, not the last', () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-1', { 'Lindahls/wwwroot/css/site.css': 'x{one}\n' });
    branch(repo, 'automate/ticket-2', { 'Lindahls/Views/Other.cshtml': 'other\n' });
    branch(repo, 'automate/ticket-3', { 'Lindahls/wwwroot/css/site.css': 'x{three}\n', 'Lindahls/Views/Other.cshtml': 'three\n' });
    assert.deepEqual(build(repo, [entry(1), entry(2), entry(3)]).conflicts, [{ ticketId: 3, reason: 'conflicts with #1' }]);
  });

  it('is never a change that was itself left out', () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-1', { [HOME]: 'a\nONE\nc\nd\ne\n' });
    branch(repo, 'automate/ticket-2', { [HOME]: 'a\nTWO\nc\nd\ne\n', 'Lindahls/Views/Two.cshtml': 'two\n' });
    branch(repo, 'automate/ticket-3', { [HOME]: 'a\nb\nc\nd\nTHREE\n' });
    // 2 clashes with 1 and is left out; 3 touches the same file as 2 did, but 2 is not on test, so 3 joins
    assert.deepEqual(build(repo, [entry(1), entry(2), entry(3)]), { included: [1, 3], conflicts: [{ ticketId: 2, reason: 'conflicts with #1' }] });
  });

  it('is main when no change on test touched the file: main moved on after the branch was made', () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-5', { [HOME]: 'a\nFROM-5\nc\nd\ne\n' });
    write(repo, { [HOME]: 'a\nFROM-MAIN\nc\nd\ne\n' });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'main moved');
    branch(repo, 'automate/ticket-6', { 'Lindahls/Views/Six.cshtml': 'six\n' });
    assert.deepEqual(build(repo, [entry(5), entry(6)]), { included: [6], conflicts: [{ ticketId: 5, reason: 'conflicts with main' }] });
  });
});

describe('a branch that is not there', () => {
  it('is left out as "branch not found", and the rest go on', () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-2', { 'Lindahls/Views/Two.cshtml': 'two\n' });
    assert.deepEqual(build(repo, [entry(1), entry(2)]), { included: [2], conflicts: [{ ticketId: 1, reason: 'branch not found' }] });
  });

  it('is found as a remote branch too (a clone has only those)', () => {
    const origin = makeRepo(BASE);
    branch(origin, 'automate/ticket-2', { 'Lindahls/Views/Two.cshtml': 'two\n' });
    const clone = mkdtempSync(join(tmpdir(), 'agentkit-clone-'));
    git(clone, 'init', '-q', '-b', 'main');
    git(clone, 'remote', 'add', 'origin', origin);
    git(clone, 'fetch', '-q', 'origin', '+refs/heads/*:refs/remotes/origin/*');
    git(clone, 'checkout', '-q', '--detach', 'origin/main'); // as an Actions checkout leaves it: no local main
    assert.deepEqual(build(clone, [entry(2)]), { included: [2], conflicts: [] });
    assert.equal(existsSync(join(clone, 'Lindahls/Views/Two.cshtml')), true);
  });
});

describe('a commit that is named', () => {
  const repo = makeRepo(BASE);
  const reviewed = branch(repo, 'automate/ticket-7', { 'Lindahls/Views/Seven.cshtml': 'reviewed\n' });
  const later = branch(repo, 'automate/ticket-7', { 'Lindahls/Views/Seven.cshtml': 'pushed after the review\n', 'Lindahls/Views/Extra.cshtml': 'extra\n' }, { from: 'automate/ticket-7' });

  it('is the one that is merged, not whatever the branch has become', () => {
    assert.notEqual(reviewed, later);
    assert.deepEqual(build(repo, [entry(7, { sha: reviewed })]), { included: [7], conflicts: [] });
    assert.equal(show(repo, 'Lindahls/Views/Seven.cshtml'), 'reviewed\n');
    assert.equal(existsSync(join(repo, 'Lindahls/Views/Extra.cshtml')), false);
  });

  it('is left out as "commit not found" when git has never heard of it', () => {
    assert.deepEqual(build(repo, [entry(7, { sha: 'f'.repeat(40) })]), { included: [], conflicts: [{ ticketId: 7, reason: 'commit not found' }] });
  });

  it('is left out when it is not on that branch, however real it is', () => {
    const other = branch(repo, 'automate/ticket-8', { 'Lindahls/Views/Eight.cshtml': 'eight\n' });
    assert.deepEqual(build(repo, [entry(7, { sha: other })]), { included: [], conflicts: [{ ticketId: 7, reason: 'commit is not on the branch' }] });
    assert.equal(existsSync(join(repo, 'Lindahls/Views/Eight.cshtml')), false);
  });

  it('may be the branch\'s tip', () => {
    assert.deepEqual(build(repo, [entry(7, { sha: later })]), { included: [7], conflicts: [] });
    assert.equal(show(repo, 'Lindahls/Views/Seven.cshtml'), 'pushed after the review\n');
  });
});

describe('a branch that cannot be merged for another reason', () => {
  it('is left out with a plain reason', () => {
    const repo = makeRepo(BASE);
    git(repo, 'checkout', '-q', '--orphan', 'automate/ticket-9');
    git(repo, 'rm', '-rfq', '.');
    write(repo, { 'unrelated.txt': 'unrelated\n' });
    git(repo, 'add', '-A');
    git(repo, 'commit', '-q', '-m', 'orphan');
    git(repo, 'checkout', '-q', 'main');
    assert.deepEqual(build(repo, [entry(9)]), { included: [], conflicts: [{ ticketId: 9, reason: 'could not be merged' }] });
    assert.equal(git(repo, 'status', '--porcelain'), '');
  });
});

describe('the same input', () => {
  it('gives the same tree, and the same commits, however often it is run and whatever was on test before', async () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-12', { 'Lindahls/Views/About.cshtml': 'about\n' });
    branch(repo, 'automate/ticket-13', { 'Lindahls/wwwroot/css/site.css': 'x{color:red}\n' });
    build(repo, [entry(12), entry(13)]);
    const first = [head(repo), tree(repo)];
    await new Promise((resolve) => setTimeout(resolve, 1100)); // a second later, so that a clock in the commits would show
    git(repo, 'checkout', '-q', 'main');
    build(repo, [entry(13)]);
    assert.notEqual(head(repo), first[0]);
    build(repo, [entry(12), entry(13)]);
    assert.deepEqual([head(repo), tree(repo)], first);
  });

  it('has the same tree in the other order when the changes do not touch each other', () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-12', { 'Lindahls/Views/About.cshtml': 'about\n' });
    branch(repo, 'automate/ticket-13', { 'Lindahls/wwwroot/css/site.css': 'x{color:red}\n' });
    build(repo, [entry(12), entry(13)]);
    const forward = tree(repo);
    build(repo, [entry(13), entry(12)]);
    assert.equal(tree(repo), forward);
  });
});

describe('what was left on the machine before', () => {
  it('is cleared: an old test branch, a merge that was never finished, files that are not tracked', () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-1', { [HOME]: 'a\nONE\nc\nd\ne\n' });
    branch(repo, 'automate/ticket-2', { [HOME]: 'a\nTWO\nc\nd\ne\n' });
    git(repo, 'checkout', '-q', '-B', 'test', 'main');
    git(repo, 'merge', '-q', '--no-edit', 'automate/ticket-1');
    spawnSync('git', ['merge', '--no-edit', 'automate/ticket-2'], { cwd: repo }); // conflicts and stays unfinished
    write(repo, { 'stray.txt': 'stray\n' });
    assert.equal(existsSync(join(repo, '.git', 'MERGE_HEAD')), true);

    assert.deepEqual(build(repo, []), { included: [], conflicts: [] });
    assert.equal(git(repo, 'rev-parse', 'test'), git(repo, 'rev-parse', 'main'));
    assert.equal(existsSync(join(repo, '.git', 'MERGE_HEAD')), false);
    assert.equal(existsSync(join(repo, 'stray.txt')), false);
  });
});

describe('the repository\'s own hooks', () => {
  it('are not run: whatever is in .git/hooks is not the builder\'s to trust', () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-1', { 'Lindahls/Views/One.cshtml': 'one\n' });
    writeFileSync(join(repo, '.git', 'hooks', 'post-merge'), '#!/bin/sh\ntouch hook-ran\n', { mode: 0o755 });
    writeFileSync(join(repo, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\ntouch hook-ran\n', { mode: 0o755 });
    assert.deepEqual(build(repo, [entry(1)]), { included: [1], conflicts: [] });
    assert.equal(existsSync(join(repo, 'hook-ran')), false);
  });
});

describe('how many changes', () => {
  it('fifty are taken, and the rest of the list is what it is', () => {
    const repo = makeRepo(BASE);
    const result = build(repo, Array.from({ length: 50 }, (_, i) => entry(i + 1)));
    assert.equal(result.conflicts.length, 50);
  });
});

describe('input that is not what the site sends', () => {
  const repo = makeRepo(BASE);
  const refuses = (branches, base = 'main') => assert.throws(() => buildTestBranch({ repoDir: repo, base, branches }), Error);

  it('is refused: a ticket twice', () => refuses([entry(1), entry(1, { branch: 'automate/ticket-1-again' })]));
  it('is refused: a ticket id that is not a positive whole number', () => { for (const id of [0, -1, 1.5, '1', null, NaN]) refuses([{ ticketId: id, branch: 'automate/ticket-1' }]); });
  it('is refused: a branch name that git could take for an option or a path', () => {
    for (const name of ['--upload-pack=x', '-x', '../main', 'a b', 'a..b', 'a\nb', '', 'x;y', 'a\\b', '/abs', 'a//b', 'a/', 'a.lock', '@{u}']) refuses([{ ticketId: 1, branch: name }]);
  });
  it('is refused: a commit that is not a full hex name', () => { for (const sha of ['main', 'HEAD~1', 'abc', '--all', 'g'.repeat(40), 'A'.repeat(40)]) refuses([entry(1, { sha })]); });
  it('is refused: more than fifty changes', () => refuses(Array.from({ length: 51 }, (_, i) => entry(i + 1))));
  it('is refused: something that is not a list', () => { for (const value of [null, undefined, 'x', {}, 5]) refuses(value); });
  it('is refused: a base that is not there, and said so', () => assert.throws(() => buildTestBranch({ repoDir: repo, base: 'no-such-branch', branches: [] }), /not in this repository/));
  it('is refused: a base that could be an option', () => refuses([], '--all'));
  it('does not touch the repository when it refuses', () => {
    assert.equal(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main');
    assert.equal(git(repo, 'branch', '--list', 'test'), '');
  });
});

describe('the command line', () => {
  const run = (repo, args) => spawnSync('node', [script, '--repo', repo, ...args], { encoding: 'utf8' });
  const file = (content) => { const path = join(mkdtempSync(join(tmpdir(), 'agentkit-branches-')), 'branches.json'); writeFileSync(path, content); return path; };

  it('prints what it did as JSON and exits 0', () => {
    const repo = makeRepo(BASE);
    branch(repo, 'automate/ticket-1', { 'Lindahls/Views/One.cshtml': 'one\n' });
    const result = run(repo, ['--base', 'main', '--branches-file', file(JSON.stringify([entry(1), entry(2)]))]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { included: [1], conflicts: [{ ticketId: 2, reason: 'branch not found' }] });
  });

  it('exits 2, and prints nothing as a result, when it cannot do it', () => {
    const repo = makeRepo(BASE);
    for (const args of [['--base', 'main', '--branches-file', file('not json')], ['--base', 'main'], ['--base', 'main', '--branches-file', file(JSON.stringify([{ ticketId: 1, branch: '--x' }]))]]) {
      const result = run(repo, args);
      assert.equal(result.status, 2, args.join(' '));
      assert.equal(result.stdout, '');
    }
  });
});
