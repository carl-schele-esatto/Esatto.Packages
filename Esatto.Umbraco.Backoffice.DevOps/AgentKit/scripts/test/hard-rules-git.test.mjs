import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RULES, checkDiff, collectDiff } from '../hard-rules.mjs';
import { branch, cleanUp, git, makeRepo } from './git-helpers.mjs';

after(cleanUp);

const script = fileURLToPath(new URL('../hard-rules.mjs', import.meta.url));
const byPath = (files) => Object.fromEntries(files.map((file) => [file.path, file]));

describe('more than fifty breaks', () => {
  it('are told as the first fifty', () => {
    const files = Array.from({ length: 80 }, (_, i) => ({ path: `Lindahls/appsettings.${i}.json`, status: 'A', added: 1, removed: 0 }));
    const result = checkDiff({ files, rules: DEFAULT_RULES, newDependencies: false });
    assert.equal(result.ok, false);
    assert.equal(result.violations.length, 50);
  });
});

describe('collectDiff on a real repository', () => {
  const repo = makeRepo({
    'Lindahls/Views/Home.cshtml': 'one\ntwo\nthree\n',
    'Lindahls/Views/Old.cshtml': 'old\n'.repeat(20),
    'Lindahls/Views/Gone.cshtml': 'gone\n',
    'Lindahls/appsettings.json': '{}\n',
  });

  branch(repo, 'work', {
    'Lindahls/Views/Home.cshtml': 'one\nTWO\nthree\nfour\n',
    'Lindahls/wwwroot/css/site.css': 'a{}\nb{}\n',
    'Lindahls/wwwroot/img/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3, 0, 0, 255]),
    'Lindahls/Views/Secret.cshtml': 'line1\nkey = "ghp_' + 'a1B2c3D4e5'.repeat(4) + '"\n',
    'Lindahls/Views/Renamed.cshtml': 'old\n'.repeat(20) + 'new\n',
  }, { remove: ['Lindahls/Views/Gone.cshtml', 'Lindahls/Views/Old.cshtml'] });

  const files = byPath(collectDiff({ repoDir: repo, base: 'main', head: 'work' }));

  it('tells what happened to each file', () => {
    assert.equal(files['Lindahls/Views/Home.cshtml'].status, 'M');
    assert.equal(files['Lindahls/wwwroot/css/site.css'].status, 'A');
    assert.equal(files['Lindahls/Views/Gone.cshtml'].status, 'D');
    assert.equal(files['Lindahls/Views/Renamed.cshtml'].status, 'R');
    assert.equal(files['Lindahls/Views/Renamed.cshtml'].oldPath, 'Lindahls/Views/Old.cshtml');
  });

  it('counts a renamed file by what changed in it, not by its whole size', () => {
    const renamed = files['Lindahls/Views/Renamed.cshtml'];
    assert.deepEqual([renamed.added, renamed.removed], [1, 0]);
    assert.deepEqual(renamed.addedLines, [{ line: 21, text: 'new' }]);
  });

  it('counts the lines, and says nothing of a binary file', () => {
    assert.deepEqual([files['Lindahls/Views/Home.cshtml'].added, files['Lindahls/Views/Home.cshtml'].removed], [2, 1]);
    assert.deepEqual([files['Lindahls/Views/Gone.cshtml'].added, files['Lindahls/Views/Gone.cshtml'].removed], [0, 1]);
    assert.deepEqual([files['Lindahls/wwwroot/img/logo.png'].added, files['Lindahls/wwwroot/img/logo.png'].removed], [null, null]);
  });

  it('has the added text with its line numbers', () => {
    assert.deepEqual(files['Lindahls/Views/Home.cshtml'].addedLines, [{ line: 2, text: 'TWO' }, { line: 4, text: 'four' }]);
    assert.deepEqual(files['Lindahls/Views/Gone.cshtml'].addedLines, []);
  });

  it('is enough for the check to find a secret, naming the line and not the secret', () => {
    const result = checkDiff({ files: Object.values(files), rules: DEFAULT_RULES, newDependencies: false });
    const secret = result.violations.find((violation) => violation.rule === 'secret');
    assert.equal(secret.path, 'Lindahls/Views/Secret.cshtml');
    assert.match(secret.detail, /line 2/i);
    assert.equal(JSON.stringify(result).includes('ghp_'), false);
  });

  it('keeps the mode, so that a link shows', () => {
    const repo2 = makeRepo();
    // A symlink entry without a file system that can make one: the object is written and put in the index by hand.
    const object = spawnSync('git', ['hash-object', '-w', '--stdin'], { cwd: repo2, input: '../../appsettings.json', encoding: 'utf8' }).stdout.trim();
    git(repo2, 'checkout', '-q', '-b', 'linked');
    git(repo2, 'update-index', '--add', '--cacheinfo', `120000,${object},Lindahls/Views/link.cshtml`);
    git(repo2, 'commit', '-q', '-m', 'link');
    const linked = byPath(collectDiff({ repoDir: repo2, base: 'main', head: 'linked' }));
    assert.equal(linked['Lindahls/Views/link.cshtml'].mode, '120000');
    assert.equal(checkDiff({ files: Object.values(linked), rules: DEFAULT_RULES, newDependencies: false }).violations[0].rule, 'symlink');
  });

  it('is the change since the branch left main, not whatever main has done since', () => {
    const repo3 = makeRepo();
    branch(repo3, 'early', { 'Lindahls/Views/Early.cshtml': 'x\n' });
    git(repo3, 'checkout', '-q', 'main');
    branch(repo3, 'mainmove', { 'Lindahls/Views/Later.cshtml': 'y\n' }, { from: 'main' });
    git(repo3, 'merge', '-q', '--ff-only', 'mainmove');
    assert.deepEqual(collectDiff({ repoDir: repo3, base: 'main', head: 'early' }).map((file) => file.path), ['Lindahls/Views/Early.cshtml']);
  });

  it('reads the text of the file it names, not of every file its name would match as a pattern', () => {
    // As a pattern, [ab].css would also be a.css and b.css.
    const repo5 = makeRepo();
    branch(repo5, 'brackets', { 'Lindahls/wwwroot/[ab].css': 'bracket\n', 'Lindahls/wwwroot/a.css': 'other\n' });
    const bracket = byPath(collectDiff({ repoDir: repo5, base: 'main', head: 'brackets' }))['Lindahls/wwwroot/[ab].css'];
    assert.deepEqual(bracket.addedLines, [{ line: 1, text: 'bracket' }]);
  });

  it('throws when git cannot tell (a ref that is not there)', () => {
    assert.throws(() => collectDiff({ repoDir: repo, base: 'main', head: 'nowhere' }));
  });

  it('can be told a path with a space or a bracket in it', () => {
    const repo4 = makeRepo();
    branch(repo4, 'odd', { 'Lindahls/wwwroot/my file [1].css': 'a{}\n' });
    const odd = collectDiff({ repoDir: repo4, base: 'main', head: 'odd' });
    assert.equal(odd[0].path, 'Lindahls/wwwroot/my file [1].css');
    assert.deepEqual(odd[0].addedLines, [{ line: 1, text: 'a{}' }]);
  });
});

describe('the command line', () => {
  const rulesFile = (content) => {
    const file = join(mkdtempSync(join(tmpdir(), 'agentkit-rules-')), 'brief.json');
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    return file;
  };
  const brief = { role: 'writer', ticketId: 1, rules: { allow: [...DEFAULT_RULES.allow], deny: [], maxChangedLines: 400 } };
  const run = (repo, ...args) => spawnSync('node', [script, '--repo', repo, '--base', 'main', '--head', 'work', ...args], { encoding: 'utf8' });

  const clean = makeRepo();
  branch(clean, 'work', { 'Lindahls/Views/Home.cshtml': 'a\nb\nc\nd\n' });
  const dirty = makeRepo();
  branch(dirty, 'work', { 'Lindahls/Views/Home.cshtml': 'a\n', 'Lindahls/appsettings.Live.json': '{ "x": 1 }\n' });

  it('exits 0 and says ok for a change inside the rules', () => {
    const result = run(clean, '--rules', rulesFile(brief));
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).ok, true);
  });

  it('exits 1 and says what broke for a change outside them', () => {
    const result = run(dirty, '--rules', rulesFile(brief));
    assert.equal(result.status, 1);
    assert.deepEqual(JSON.parse(result.stdout).violations.map((violation) => violation.rule), ['denied-path']);
  });

  it('takes the rules from the brief the site sent, or from a file that is only the rules', () => {
    assert.equal(run(clean, '--rules', rulesFile(brief.rules)).status, 0);
  });

  it('holds the change to the kit\'s forbidden list even when the brief has none', () => {
    assert.equal(run(dirty, '--rules', rulesFile({ rules: { allow: ['**'], deny: [], maxChangedLines: 400 } })).status, 1);
  });

  it('exits 2, and prints no verdict, when it cannot tell', () => {
    for (const bad of [
      ['--rules', join(tmpdir(), 'no-such-file.json')],
      ['--rules', rulesFile('not json')],
      ['--rules', rulesFile({ rules: { allow: [], deny: [], maxChangedLines: 400 } })],
      ['--rules', rulesFile({})],
      [],
    ]) {
      const result = run(clean, ...bad);
      assert.equal(result.status, 2, bad.join(' '));
      assert.equal(result.stdout, '');
    }
    const missing = spawnSync('node', [script, '--repo', clean, '--base', 'main', '--head', 'nowhere', '--rules', rulesFile(brief)], { encoding: 'utf8' });
    assert.equal(missing.status, 2);
  });

  it('writes the result to a file when asked', () => {
    const out = join(mkdtempSync(join(tmpdir(), 'agentkit-out-')), 'result.json');
    run(dirty, '--rules', rulesFile(brief), '--out', out);
    assert.equal(JSON.parse(spawnSync('node', ['-e', `process.stdout.write(require('fs').readFileSync(${JSON.stringify(out)}, 'utf8'))`], { encoding: 'utf8' }).stdout).ok, false);
  });
});

