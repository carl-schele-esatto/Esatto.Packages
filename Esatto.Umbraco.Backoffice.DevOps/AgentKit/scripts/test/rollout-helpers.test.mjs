import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sameChanges } from '../live-changed.mjs';
import { assembleTestResult } from '../assemble-test-result.mjs';
import { checkRunPayload } from '../results.mjs';

const work = mkdtempSync(join(tmpdir(), 'agentkit-rollout-'));
const file = (name, content) => { const path = join(work, name); writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content)); return path; };
const script = (name) => fileURLToPath(new URL(`../${name}`, import.meta.url));
const run = (name, args) => spawnSync('node', [script(name), ...args], { encoding: 'utf8' });

describe('assembleTestResult: what happened to Test, whatever got as far as it did', () => {
  const setId = '0123456789ab';
  const built = { included: [12, 13], conflicts: [{ ticketId: 14, reason: 'conflicts with #12' }] };

  it('tells what was built, that it was deployed, and how the smoke check went', () => {
    assert.deepEqual(assembleTestResult({ setId, build: built, deployed: true, smoke: { ok: true, failedUrl: null } }),
      { setId, included: [12, 13], conflicts: [{ ticketId: 14, reason: 'conflicts with #12' }], deployed: true, smoke: { ok: true, failedUrl: null } });
    assert.deepEqual(assembleTestResult({ setId, build: built, deployed: true, smoke: { ok: false, failedUrl: 'https://t.example/om-oss' } }).smoke, { ok: false, failedUrl: 'https://t.example/om-oss' });
  });

  it('is not a pass when the deploy did not happen, whatever the smoke check says', () => {
    assert.deepEqual(assembleTestResult({ setId, build: built, deployed: false, smoke: { ok: true, failedUrl: null } }).smoke, { ok: false, failedUrl: null });
  });

  it('is not a pass when the deploy happened and the smoke check did not run or said nothing usable', () => {
    for (const smoke of [undefined, null, {}, { ok: 'yes' }, 'ok', []]) {
      assert.deepEqual(assembleTestResult({ setId, build: built, deployed: true, smoke }).smoke, { ok: false, failedUrl: null }, JSON.stringify(smoke));
    }
  });

  it('has nothing included when the build did not get as far as saying', () => {
    for (const build of [undefined, null, {}, 'x', { included: 'all' }, { included: [0] }, { included: [1.5] }]) {
      const result = assembleTestResult({ setId, build, deployed: false });
      assert.deepEqual([result.included, result.conflicts], [[], []], JSON.stringify(build));
    }
  });

  it('leaves out of the conflicts what is not a conflict', () => {
    const result = assembleTestResult({ setId, build: { included: [1], conflicts: [{ ticketId: 2, reason: 'x' }, { ticketId: 'y', reason: 'z' }, null, { ticketId: 3 }] }, deployed: false });
    assert.deepEqual(result.conflicts, [{ ticketId: 2, reason: 'x' }]);
  });

  it('refuses a set id that is not twelve lowercase hex characters', () => {
    for (const bad of ['', 'x', '0123456789AB', '0123456789a', '0123456789abc', undefined, 5]) assert.throws(() => assembleTestResult({ setId: bad, deployed: false }), /set id/, String(bad));
  });

  it('always makes something that can be posted', () => {
    for (const input of [{ build: built, deployed: true, smoke: { ok: true, failedUrl: null } }, { deployed: false }, { build: built, deployed: true }, { build: { included: [] }, deployed: true, smoke: { ok: false, failedUrl: 'u' } }]) {
      assert.doesNotThrow(() => checkRunPayload('agent-test-rebuild', 'auto', assembleTestResult({ setId, ...input })), JSON.stringify(input));
    }
  });

  it('command line: writes the result from what the steps left behind, and copes with what they did not', () => {
    const out = join(work, 'tr1.json');
    const result = run('assemble-test-result.mjs', ['--set-id', setId, '--build', file('b.json', built), '--deployed', 'true', '--smoke', file('s.json', { ok: true, failedUrl: null }), '--out', out]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(readFileSync(out, 'utf8')).smoke.ok, true);

    const out2 = join(work, 'tr2.json');
    const missing = run('assemble-test-result.mjs', ['--set-id', setId, '--build', join(work, 'no-build.json'), '--deployed', 'false', '--smoke', join(work, 'no-smoke.json'), '--out', out2]);
    assert.equal(missing.status, 0, missing.stderr);
    assert.deepEqual(JSON.parse(readFileSync(out2, 'utf8')), { setId, included: [], conflicts: [], deployed: false, smoke: { ok: false, failedUrl: null } });

    const out3 = join(work, 'tr3.json');
    assert.equal(run('assemble-test-result.mjs', ['--set-id', setId, '--build', file('bad.json', 'not json'), '--deployed', 'true', '--out', out3]).status, 0);
    assert.deepEqual(JSON.parse(readFileSync(out3, 'utf8')).included, []);
  });

  it('command line: exits 2, and writes nothing, for a set id or a yes-or-no it cannot read', () => {
    for (const bad of [['--set-id', 'nope', '--deployed', 'true'], ['--set-id', setId, '--deployed', 'maybe'], ['--set-id', setId], ['--deployed', 'true']]) {
      const out = join(work, `bad-${bad.join('')}.json`);
      assert.equal(run('assemble-test-result.mjs', [...bad, '--out', out]).status, 2, bad.join(' '));
      assert.throws(() => readFileSync(out), /ENOENT/);
    }
  });
});

describe('sameChanges: has Live changed since the sync', () => {
  const patch = 'diff --git a/Lindahls/umbraco/Deploy/Revision/x.uda b/Lindahls/umbraco/Deploy/Revision/x.uda\n--- a/x.uda\n+++ b/x.uda\n@@ -1 +1 @@\n-a\n+b\n';

  it('is the same when the patch is the same, whatever the line endings and the newlines at the end', () => {
    assert.equal(sameChanges(patch, patch), true);
    assert.equal(sameChanges(patch, patch.replaceAll('\n', '\r\n')), true);
    assert.equal(sameChanges(patch, `${patch}\n\n`), true);
    assert.equal(sameChanges(patch, patch.trimEnd()), true);
  });

  it('is the same when there were no changes then and there are none now', () => {
    for (const [then, now] of [[undefined, undefined], ['', ''], [undefined, ''], ['\n', undefined], [null, '  \n']]) assert.equal(sameChanges(then, now), true, JSON.stringify([then, now]));
  });

  it('is changed when there are changes now that there were not, or the other way round, or others', () => {
    assert.equal(sameChanges(undefined, patch), false);
    assert.equal(sameChanges('', patch), false);
    assert.equal(sameChanges(patch, undefined), false);
    assert.equal(sameChanges(patch, `${patch}diff --git a/y b/y\n+more\n`), false);
    assert.equal(sameChanges(patch, patch.replace('+b', '+c')), false);
  });

  it('is not fooled by a space: a change in the middle of a line is a change', () => {
    assert.equal(sameChanges('+a b\n', '+a  b\n'), false);
  });

  it('command line: exits 0 for the same, 1 for changed, 2 for what it cannot tell, and a missing file is no changes', () => {
    assert.equal(run('live-changed.mjs', ['--applied', file('p1.diff', patch), '--now', file('p2.diff', patch)]).status, 0);
    assert.equal(run('live-changed.mjs', ['--applied', file('p3.diff', patch), '--now', file('p4.diff', `${patch}+x\n`)]).status, 1);
    assert.equal(run('live-changed.mjs', ['--applied', join(work, 'none-1.diff'), '--now', join(work, 'none-2.diff')]).status, 0);
    assert.equal(run('live-changed.mjs', ['--applied', join(work, 'none-1.diff'), '--now', file('p5.diff', patch)]).status, 1);
    assert.equal(run('live-changed.mjs', ['--applied', file('p6.diff', patch)]).status, 2);
    assert.equal(run('live-changed.mjs', []).status, 2);
  });
});

describe('assembleTestResult: what the first tests left open', () => {
  const setId = '0123456789ab';
  const built = { included: [12], conflicts: [] };

  it('counts a ticket once, and keeps of a conflict its ticket and its reason only', () => {
    const result = assembleTestResult({ setId, build: { included: [12, 12, 13, 12], conflicts: [{ ticketId: 14, reason: 'x', secret: 'leaks', extra: 1 }] }, deployed: false });
    assert.deepEqual(result.included, [12, 13]);
    assert.deepEqual(result.conflicts, [{ ticketId: 14, reason: 'x' }]);
  });

  it('takes only the real true for a deploy', () => {
    for (const deployed of ['true', 'yes', 1, {}, [], undefined, null, false]) {
      assert.equal(assembleTestResult({ setId, build: built, deployed, smoke: { ok: true, failedUrl: null } }).deployed, false, String(deployed));
      assert.deepEqual(assembleTestResult({ setId, build: built, deployed, smoke: { ok: true, failedUrl: null } }).smoke, { ok: false, failedUrl: null }, String(deployed));
    }
    assert.equal(assembleTestResult({ setId, build: built, deployed: true }).deployed, true);
  });

  it('names the page that failed only when the pages were looked at, one failed, and the page is said', () => {
    assert.equal(assembleTestResult({ setId, deployed: false, smoke: { ok: false, failedUrl: 'https://t.example/x' } }).smoke.failedUrl, null);
    assert.equal(assembleTestResult({ setId, deployed: true, smoke: { ok: true, failedUrl: 'https://t.example/x' } }).smoke.failedUrl, null);
    for (const failedUrl of [undefined, null, 5, {}, ['a'], true]) assert.equal(assembleTestResult({ setId, deployed: true, smoke: { ok: false, failedUrl } }).smoke.failedUrl, null, JSON.stringify(failedUrl));
    assert.equal(assembleTestResult({ setId, deployed: true, smoke: { ok: false, failedUrl: 'https://t.example/x' } }).smoke.failedUrl, 'https://t.example/x');
  });

  it('takes a set id as the text it is, not as a number that reads like one', () => {
    assert.throws(() => assembleTestResult({ setId: 123456789012, deployed: false }), /set id/);
  });

  it('command line: says what is missing when there is nowhere to write', () => {
    const result = run('assemble-test-result.mjs', ['--set-id', setId, '--deployed', 'false']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /--out is needed/);
  });
});

describe('live-changed: what the first tests left open', () => {
  const patch = 'diff --git a/x b/x\n+a\n';

  it('says which it is, in words', () => {
    const same = run('live-changed.mjs', ['--applied', file('q1.diff', patch), '--now', file('q2.diff', patch)]);
    assert.equal(same.stdout.trim(), 'Live has not changed since the sync.');
    const changed = run('live-changed.mjs', ['--applied', file('q3.diff', patch), '--now', file('q4.diff', `${patch}+b\n`)]);
    assert.equal(changed.stdout.trim(), 'Live has changed since the sync.');
  });

  it('cannot tell, and says so, when it was not given both patches', () => {
    for (const args of [['--applied', file('q5.diff', patch)], ['--now', file('q6.diff', patch)]]) {
      const result = run('live-changed.mjs', args);
      assert.equal(result.status, 2, args.join(' '));
      assert.match(result.stderr, /--applied and --now are needed/);
    }
  });

  it('cannot tell, and does not call it "no changes", when a patch is there and cannot be read', () => {
    const result = run('live-changed.mjs', ['--applied', work, '--now', join(work, 'none-3.diff')]);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /^live-changed: /);
    assert.equal(result.stdout, '');
    assert.equal(run('live-changed.mjs', ['--applied', join(work, 'none-3.diff'), '--now', work]).status, 2);
  });
});
