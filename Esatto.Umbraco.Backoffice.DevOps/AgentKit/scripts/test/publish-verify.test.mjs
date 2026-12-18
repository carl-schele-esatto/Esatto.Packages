// The step that holds the writer's change to the rules, run as the runner runs it (`bash -e`, the real script of agent-round.yml, a real repository),
// because what the step does when the rules say no cannot be seen by reading it. The review found that it did not do what it says: a step of the
// runner is `bash -e` and `set -uo pipefail` does not turn that off, so the first "no" ended the step instead of telling the client why.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_RULES } from '../hard-rules.mjs';
import { branch, cleanUp, git, makeRepo } from './git-helpers.mjs';

after(cleanUp);

const kit = fileURLToPath(new URL('../..', import.meta.url)).replaceAll('\\', '/').replace(/\/$/, '');
const packageDir = fileURLToPath(new URL('../../..', import.meta.url));
const yaml = createRequire(join(packageDir, 'Client', 'package.json'))('js-yaml');
const workflow = yaml.load(readFileSync(join(kit, 'workflows', 'agent-round.yml'), 'utf8'));
const verify = workflow.jobs.publish.steps.find((step) => step.id === 'verify');
const hasBash = !spawnSync('bash', ['--version']).error;

const GOOD = { 'Lindahls/Views/Home.cshtml': 'a\nB\nc\n' };

/** Runs the step in a repository whose base has a view, with `change` as the files the writer's patch writes. */
function runStep({ change, result, brief, patch }) {
  const repo = makeRepo({ 'Lindahls/Views/Home.cshtml': 'a\nb\nc\n' });
  const base = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'update-ref', 'refs/remotes/origin/main', base);
  let diff = patch ?? '';
  if (change) {
    branch(repo, 'writer', change);
    // as the workflow does it, byte for byte: the helper trims, and a binary patch ends in a blank line that is part of it
    diff = execFileSync('git', ['diff', '--binary', 'main', 'writer'], { cwd: repo });
    git(repo, 'checkout', '-q', 'main');
  }
  const temp = mkdtempSync(join(tmpdir(), 'verify-'));
  const writer = join(temp, 'writer');
  writeFileSync(join(temp, 'script.sh'), verify.run);
  mkdirSync(writer, { recursive: true });
  writeFileSync(join(writer, 'writer-result.json'), JSON.stringify(result ?? { runId: 7, status: 'done', reason: null, summarySv: 'Klart.', pages: ['/'], costUsd: 0 }));
  writeFileSync(join(writer, 'change.patch'), diff);
  writeFileSync(join(temp, 'brief.json'), typeof brief === 'string' ? brief : JSON.stringify(brief ?? { rules: { allow: DEFAULT_RULES.allow, deny: [], maxChangedLines: 400 } }));
  writeFileSync(join(temp, 'output.txt'), '');
  writeFileSync(join(temp, 'summary.md'), '');
  const ran = spawnSync('bash', ['-e', join(temp, 'script.sh')], {
    cwd: repo,
    encoding: 'utf8',
    env: {
      ...process.env,
      KIT: kit, RUNNER_TEMP: temp.replaceAll('\\', '/'), GITHUB_OUTPUT: join(temp, 'output.txt'), GITHUB_STEP_SUMMARY: join(temp, 'summary.md'),
      BASE_BRANCH: workflow.env.BASE_BRANCH, TICKET_ID: '12', RUN_ID: '7', ROUND: '1', BASE_SHA: base,
    },
  });
  return {
    ...ran,
    base,
    head: git(repo, 'rev-parse', 'HEAD'),
    final: JSON.parse(readFileSync(join(temp, 'final.json'), 'utf8')),
    output: readFileSync(join(temp, 'output.txt'), 'utf8'),
    summary: readFileSync(join(temp, 'summary.md'), 'utf8'),
  };
}

describe('the step that holds the writer\'s change to the rules, as the runner runs it', { skip: !hasBash && 'bash is not installed here' }, () => {
  it('commits a change that keeps the rules, and says it is to be published', () => {
    const run = runStep({ change: GOOD });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.final.status, 'done');
    assert.match(run.output, /^publish=true$/m);
    assert.notEqual(run.head, run.base, 'the change is committed');
    assert.match(run.summary, /^Publish, round 1: done\.$/m);
  });

  it('turns a change that breaks the rules into a "cannot" with the reason, puts the tree back, and does not fail the step', () => {
    const run = runStep({ change: { ...GOOD, 'Lindahls/Program.cs': 'class P {}\n' } });
    assert.equal(run.status, 0, `the step ended with ${run.status} instead of saying no: ${run.stderr}`);
    assert.equal(run.final.status, 'cannot');
    assert.match(run.final.reason, /breaks the rules of the site: denied-path in Lindahls\/Program\.cs/);
    assert.equal(run.final.summarySv, '');
    assert.match(run.output, /^publish=false$/m);
    assert.equal(run.head, run.base, 'what was committed is taken back');
    assert.match(run.summary, /^Publish, round 1: cannot\. The change breaks the rules/m);
  });

  it('does the same for server code in a view, and for a secret', () => {
    const code = runStep({ change: { 'Lindahls/Views/Home.cshtml': 'a\n@{ System.IO.File.Delete("x"); }\nc\n' } });
    assert.equal(code.status, 0, code.stderr);
    assert.match(code.final.reason, /server-code in Lindahls\/Views\/Home\.cshtml/);
    const secret = runStep({ change: { 'Lindahls/wwwroot/js/x.js': 'var k = "ghp_0123456789abcdefghijklmnopqrstuvwxyzAB";\n' } });
    assert.equal(secret.status, 0, secret.stderr);
    assert.match(secret.final.reason, /secret in Lindahls\/wwwroot\/js\/x\.js/);
    assert.ok(!secret.final.reason.includes('ghp_') && !secret.summary.includes('ghp_'));
  });

  it('does the same for a file git would not show (a NUL byte in a view)', () => {
    const run = runStep({ change: { 'Lindahls/Views/Home.cshtml': 'a\n@{ System.IO.File.Delete("x"); }\n\u0000\n' } });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.final.status, 'cannot');
    assert.match(run.final.reason, /binary-file in Lindahls\/Views\/Home\.cshtml/);
  });

  it('turns a patch that does not apply into a "cannot"', () => {
    const run = runStep({ patch: 'diff --git a/nothing b/nothing\n--- a/nothing\n+++ b/nothing\n@@ -1 +1 @@\n-x\n+y\n' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.final.status, 'cannot');
    assert.match(run.final.reason, /could not be applied/);
    assert.match(run.output, /^publish=false$/m);
  });

  it('says it cannot check the rules when the rules of the brief are not rules, and then does not use the change', () => {
    const run = runStep({ change: GOOD, brief: '{ "rules": 5 }' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.final.status, 'cannot');
    assert.match(run.final.reason, /rules could not be checked/);
    assert.equal(run.head, run.base);
  });

  it('leaves a writer\'s "cannot" as it is, and applies nothing', () => {
    const run = runStep({ change: GOOD, result: { runId: 7, status: 'cannot', reason: 'Kan inte.', summarySv: '', pages: [], costUsd: 0 } });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.final.reason, 'Kan inte.');
    assert.match(run.output, /^publish=false$/m);
    assert.equal(run.head, run.base);
  });
});

describe('the files this test needs', () => {
  it('has the step it runs, and the temp folder it makes', () => {
    assert.ok(verify?.run?.includes('hard-rules.mjs'));
    assert.ok(existsSync(join(kit, 'scripts', 'hard-rules.mjs')));
  });
});
