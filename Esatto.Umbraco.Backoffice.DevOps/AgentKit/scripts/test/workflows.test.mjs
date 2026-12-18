// The workflows cannot be run here, so this is the check that they are what the rest says they are: the package's C# (the names the site looks
// for), the kit's own scripts (the commands and flags they are called with) and the design (who may hold which secret, what runs after what).
// It is not actionlint, and not a run on GitHub: a workflow that passes this still has to be tried (SPIKES.md). What it catches is the slips
// that cost a whole run to find: a misspelt flag, an output nobody sets, a check posted under the wrong name, a secret in the wrong job.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildPrompt } from '../agent-text.mjs';
import { DEFAULT_RULES } from '../hard-rules.mjs';

const kit = fileURLToPath(new URL('../../', import.meta.url)); // .../AgentKit/
const packageDir = join(kit, '..');
const sourceDir = join(packageDir, 'src');

// js-yaml is in the client's toolchain; the kit itself has no dependencies, and the site does not get this test.
const yamlPath = join(packageDir, 'Client', 'node_modules', 'js-yaml');
assert.ok(existsSync(yamlPath), `js-yaml is not installed (${yamlPath}). Run "npm install" in Client/ first: this test reads the workflows with it.`);
const yaml = createRequire(import.meta.url)(yamlPath);

const read = (...path) => readFileSync(join(kit, ...path), 'utf8');
const csharp = (file) => readFileSync(join(sourceDir, file), 'utf8');
const constant = (name) => {
  const found = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(csharp('AgentConstants.cs'));
  assert.ok(found, `AgentConstants.${name} was not found`);
  return found[1];
};

const FILES = ['agent', 'agent-round', 'pr-check', 'test-rebuild', 'deploy-live'];
const raw = Object.fromEntries(FILES.map((name) => [name, read('workflows', `${name}.yml`)]));
const workflows = Object.fromEntries(FILES.map((name) => [name, yaml.load(raw[name])]));

// ---- reading the workflows ---------------------------------------------------------------------------------------------------------------

const jobsOf = (name) => Object.entries(workflows[name].jobs).map(([id, job]) => ({ file: name, id, job }));
const ALL_JOBS = FILES.flatMap(jobsOf);
const stepsOf = (job) => job.steps ?? [];
const ALL_STEPS = ALL_JOBS.flatMap(({ file, id, job }) => stepsOf(job).map((step, index) => ({ file, jobId: id, job, step, index })));
const label = ({ file, jobId, step, index }) => `${file}.yml, job ${jobId}, step ${index + 1} (${step.name ?? step.uses ?? step.id ?? ''})`;
const scripts = ALL_STEPS.filter(({ step }) => typeof step.run === 'string');
const textOf = (node) => JSON.stringify(node);
const trigger = (name) => workflows[name].on;

/** The commands of a script, with the lines that continue one another (a trailing backslash) put together. */
const statements = (run) => run.replace(/\\\r?\n\s*/g, ' ').split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
const isPowerShell = (step, job) => (step.shell ?? job.defaults?.run?.shell) === 'pwsh';

/** The `uses:` lines with their comments, which the parsed YAML has lost. */
const usesLines = FILES.flatMap((name) =>
  [...raw[name].matchAll(/^\s*(?:- )?uses:\s*(\S+)[ \t]*(?:#[ \t]*(.*))?$/gm)].map((found) => ({ file: name, uses: found[1], comment: found[2] ?? '' })),
);

describe('the files are what they say', () => {
  it('has the five workflows and nothing to install beside them, and parses them all', () => {
    assert.deepEqual(readdirSync(join(kit, 'workflows')).sort(), FILES.map((name) => `${name}.yml`).sort());
    for (const name of FILES) assert.equal(typeof workflows[name], 'object', `${name}.yml did not parse to a workflow`);
    // the package comes from nuget.org, so there is no action to restore with a credential: a plain `dotnet restore` does it
    assert.ok(!existsSync(join(kit, 'actions')), 'the kit has an actions folder');
  });

  it('names each workflow after its file, so that the site and the people reading Actions find the same thing', () => {
    for (const name of FILES) assert.equal(workflows[name].name, name);
  });

  it('is the workflow the site starts: the file names are the defaults of the site\'s settings', () => {
    const entities = csharp('AgentEntities.cs');
    assert.match(entities, /WriterWorkflow \{ get; set; \} = "agent\.yml"/);
    assert.match(entities, /TestRebuildWorkflow \{ get; set; \} = "test-rebuild\.yml"/);
    assert.equal(constant('LiveDeployWorkflow'), 'deploy-live.yml');
    for (const name of ['agent', 'test-rebuild', 'deploy-live']) assert.ok(existsSync(join(kit, 'workflows', `${name}.yml`)));
  });
});

describe('what the site starts (contracts C1, C4, C5)', () => {
  it('agent.yml takes exactly the inputs the site sends, as required strings', () => {
    const sent = [...csharp('AgentService.cs').split('DispatchInputs(AgentRunEntity run, AgentConfig config)')[1].split('\n    }\n')[0].matchAll(/\["([a-z_]+)"\]\s*=/g)].map((m) => m[1]);
    assert.ok(sent.length >= 7, `read too few inputs from the C#: ${sent}`);
    const inputs = trigger('agent').workflow_dispatch.inputs;
    assert.deepEqual(Object.keys(inputs).sort(), [...sent].sort());
    for (const [name, input] of Object.entries(inputs)) {
      assert.equal(input.type, 'string', name);
      assert.equal(input.required, true, name);
    }
  });

  it('test-rebuild.yml takes exactly the inputs the site sends', () => {
    const body = csharp('AgentService.cs').split('["set_id"]')[1].split('};')[0];
    const sent = ['set_id', ...[...body.matchAll(/\["([a-z_]+)"\]\s*=/g)].map((m) => m[1])];
    assert.deepEqual(sent, ['set_id', 'branches', 'smoke_pages']);
    const inputs = trigger('test-rebuild').workflow_dispatch.inputs;
    assert.deepEqual(Object.keys(inputs).sort(), [...sent].sort());
    for (const [name, input] of Object.entries(inputs)) assert.equal(input.type, 'string', name);
  });

  it('is found again by the title the site looks for', () => {
    const titleOf = (member, argument, input) => {
      const found = new RegExp(`${member}\\(\\w+ ${argument}\\) => \\$"([^"]+)"`).exec(csharp('AgentConstants.cs'));
      assert.ok(found, `${member} was not found`);
      return found[1].replace(`{${argument}}`, `\${{ inputs.${input} }}`);
    };
    assert.equal(workflows.agent['run-name'], titleOf('RunTitle', 'runId', 'run_id'));
    assert.equal(workflows['test-rebuild']['run-name'], titleOf('TestRebuildTitle', 'setId', 'set_id'));
  });

  it('has no concurrency of its own in the agent workflows (the site decides how many run), and one queue each for Test and Live', () => {
    for (const name of ['agent', 'agent-round']) {
      assert.equal(workflows[name].concurrency, undefined, name);
      for (const { job } of jobsOf(name)) assert.equal(job.concurrency, undefined, name);
    }
    assert.deepEqual(workflows['test-rebuild'].concurrency, { group: 'test-deploy', 'cancel-in-progress': false });
    assert.deepEqual(workflows['deploy-live'].concurrency, { group: 'live-deploy', 'cancel-in-progress': false });
    assert.equal(workflows['pr-check'].concurrency, undefined);
  });

  it('deploys Live on a push to main and on nothing else, and checks pull requests into main', () => {
    assert.deepEqual(trigger('deploy-live'), { push: { branches: ['main'] } });
    assert.deepEqual(Object.keys(trigger('pr-check')), ['pull_request']);
    assert.deepEqual(trigger('pr-check').pull_request.branches, ['main']);
    assert.deepEqual(Object.keys(trigger('agent')), ['workflow_dispatch']);
    assert.deepEqual(Object.keys(trigger('test-rebuild')), ['workflow_dispatch']);
    assert.deepEqual(Object.keys(trigger('agent-round')), ['workflow_call']);
  });

  it('has the check the site waits for: a job called pr-check', () => {
    const job = workflows['pr-check'].jobs[constant('PrCheckName')];
    assert.ok(job, 'a job with the id pr-check');
    assert.equal(job.name, constant('PrCheckName'));
    assert.equal(Object.keys(workflows['pr-check'].jobs).length, 1, 'only one job: a second one could pass for it');
  });

  it('puts the agent\'s work on the branch the site expects, and holds pull requests from it to the rules', () => {
    const prefix = constant('BranchPrefix');
    assert.equal(workflows['agent-round'].env.BRANCH_PREFIX, prefix);
    const hold = stepsOf(workflows['pr-check'].jobs['pr-check']).find((step) => step.run?.includes('hard-rules.mjs'));
    assert.equal(hold.if, `\${{ startsWith(github.head_ref, '${prefix}') }}`);
  });

  it('says what it did under the names the site reads, on the commits the site reads them from', () => {
    const posts = scripts.flatMap(({ file, jobId, step }) =>
      statements(step.run).filter((line) => /results\.mjs"? post\b/.test(line)).map((line) => ({ file, jobId, line })),
    );
    const named = (line) => /--name (\S+)/.exec(line)?.[1];
    assert.deepEqual(
      posts.map(({ file, line }) => [file, named(line)]).sort(),
      [['agent-round', constant('ReviewCheckName')], ['agent-round', constant('WriterCheckName')], ['test-rebuild', constant('TestRebuildCheckName')]].sort(),
    );
    for (const { line } of posts) assert.match(line, /--conclusion auto/, 'the conclusion follows from the result, never from the step');
    const rebuild = posts.find(({ file }) => file === 'test-rebuild');
    assert.match(rebuild.line, /--sha "\$GITHUB_SHA"/, 'agent-test-rebuild is on the commit of the run itself (C3)');
    assert.match(posts.find(({ line }) => named(line) === 'agent-writer').line, /--sha "\$sha"/);
    assert.match(posts.find(({ line }) => named(line) === 'agent-review').line, /--sha "\$HEAD_SHA"/);
  });

  it('is the same Cloud project in both workflows that deploy', () => {
    assert.match(workflows['test-rebuild'].env.PROJECT_ID, /^[0-9a-f-]{36}$/);
    assert.equal(workflows['deploy-live'].env.PROJECT_ID, workflows['test-rebuild'].env.PROJECT_ID);
    assert.equal(workflows['deploy-live'].env.TARGET_ENVIRONMENT_ALIAS, 'live');
    assert.equal(workflows['deploy-live'].env.SOLUTION, workflows['test-rebuild'].env.SOLUTION);
    assert.equal(workflows['agent-round'].env.SOLUTION, workflows['test-rebuild'].env.SOLUTION);
    assert.equal(workflows['pr-check'].env.SOLUTION, workflows['test-rebuild'].env.SOLUTION);
  });
});

describe('the two workflows that call each other', () => {
  const round = workflows['agent-round'].on.workflow_call;
  const calls = ALL_JOBS.filter(({ file, job }) => file === 'agent' && job.uses);

  it('calls agent-round twice, as round one and round two', () => {
    assert.deepEqual(calls.map(({ id }) => id), ['round1', 'round2']);
    for (const { job } of calls) assert.equal(job.uses, './.github/workflows/agent-round.yml');
    assert.equal(calls[0].job.with.round, 1);
    assert.equal(calls[1].job.with.round, 2);
  });

  it('hands over every input it is asked for, and none it is not', () => {
    for (const { id, job } of calls) {
      const required = Object.entries(round.inputs).filter(([, input]) => input.required && input.default === undefined).map(([name]) => name);
      for (const name of required) assert.ok(name in job.with, `${id} gives no ${name}`);
      for (const name of Object.keys(job.with)) assert.ok(name in round.inputs, `${id} gives ${name}, which agent-round does not take`);
    }
  });

  it('hands over exactly the secrets agent-round declares, by name', () => {
    const tokens = { BRIEF_TOKEN: '${{ inputs.token }}', REVIEWER_TOKEN: '${{ inputs.reviewer_token }}' };
    for (const { id, job } of calls) {
      assert.deepEqual(Object.keys(job.secrets).sort(), Object.keys(round.secrets).sort(), id);
      for (const [name, value] of Object.entries(job.secrets)) assert.equal(value, tokens[name] ?? `\${{ secrets.${name} }}`, `${id} ${name}`);
    }
  });

  it('hands over the run\'s two tokens as secrets, not as inputs: a secret is masked from the first line of a step\'s log, an input in the header of a step is not', () => {
    assert.ok(!('token' in round.inputs) && !('reviewer_token' in round.inputs));
    assert.ok(round.secrets.BRIEF_TOKEN.required && round.secrets.REVIEWER_TOKEN.required);
    for (const { id, job } of calls) assert.ok(!('token' in job.with) && !('reviewer_token' in job.with), id);
    const jobs = workflows['agent-round'].jobs;
    const tokenEnvs = ALL_STEPS.filter(({ file, step }) => file === 'agent-round' && step.env && 'TOKEN' in step.env);
    assert.ok(tokenEnvs.length >= 5, 'the steps that take the token');
    for (const { jobId, step } of tokenEnvs) {
      assert.equal(step.env.TOKEN, jobId === 'review' ? '${{ secrets.REVIEWER_TOKEN }}' : '${{ secrets.BRIEF_TOKEN }}', `${jobId}: ${step.name}`);
    }
    assert.deepEqual(Object.keys(jobs).filter((id) => /BRIEF_TOKEN/.test(textOf(jobs[id]))).sort(), ['publish', 'write']);
    assert.deepEqual(Object.keys(jobs).filter((id) => /REVIEWER_TOKEN/.test(textOf(jobs[id]))), ['review']);
  });

  it('starts round two only on "changes", from where round one left the branch, and gives it what round one found', () => {
    const two = calls[1].job;
    assert.equal(two.needs, 'round1');
    assert.equal(two.if, "${{ needs.round1.outputs.verdict == 'changes' }}");
    assert.equal(two.with.branch_head, '${{ needs.round1.outputs.head_sha }}');
    assert.equal(two.with.findings_artifact, 'review-result-1');
    assert.equal(calls[0].job.with.branch_head, undefined, 'round one starts from main');
  });

  it('has the outputs it is read for', () => {
    for (const [name, output] of Object.entries(round.outputs)) {
      const [, job, key] = /^\$\{\{ jobs\.(\w+)\.outputs\.(\w+) \}\}$/.exec(output.value) ?? [];
      assert.ok(workflows['agent-round'].jobs[job]?.outputs?.[key], `the output ${name} reads jobs.${job}.outputs.${key}, which is not there`);
    }
  });

  it('leaves its artifacts to the next round under the names round two asks for', () => {
    const uploads = stepsOf(workflows['agent-round'].jobs.report).filter((step) => step.uses?.startsWith('actions/upload-artifact'));
    assert.deepEqual(uploads.map((step) => step.with.name), ['review-result-${{ inputs.round }}']);
  });
});

describe('what each part of the work may hold (the design)', () => {
  const stepEnv = (step) => step.env ?? {};
  const secretsIn = (node) => [...textOf(node).matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
  const jobsWith = (secret) => ALL_JOBS.filter(({ job }) => secretsIn(job).includes(secret)).map(({ file, id }) => `${file}.${id}`).sort();
  const appTokenStepIndex = (job) => stepsOf(job).findIndex((step) => step.uses?.startsWith('actions/create-github-app-token'));

  it('has nothing at all by default, and every job says what it needs and how long it may take', () => {
    for (const name of FILES) assert.deepEqual(workflows[name].permissions, {}, `${name}.yml`);
    for (const { file, id, job } of ALL_JOBS) {
      assert.ok(job.permissions && typeof job.permissions === 'object', `${file}.${id} has no permissions`);
      if (!job.uses) assert.equal(typeof job['timeout-minutes'], 'number', `${file}.${id} has no timeout-minutes`);
      for (const [scope, level] of Object.entries(job.permissions)) assert.notEqual(level, 'write', `${file}.${id} may write ${scope}: writing goes through the App's token`);
    }
  });

  it('gives the Anthropic key to Claude\'s own step and nowhere else', () => {
    assert.deepEqual(jobsWith('ANTHROPIC_API_KEY'), ['agent-round.write', 'agent.round1', 'agent.round2'].sort());
    const holders = ALL_STEPS.filter(({ step }) => secretsIn(step).includes('ANTHROPIC_API_KEY'));
    assert.equal(holders.length, 1, holders.map(label).join(' | '));
    assert.equal(holders[0].step.id, 'claude');
    assert.deepEqual(Object.keys(stepEnv(holders[0].step)).sort(), [
      'ANTHROPIC_API_KEY', 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB', 'DISABLE_AUTOUPDATER', 'MAX_USD',
    ]);
    assert.equal(stepEnv(holders[0].step).ANTHROPIC_API_KEY, '${{ secrets.ANTHROPIC_API_KEY }}');
  });

  it('gives the OpenAI key to the input of the Codex action, and never to an environment', () => {
    assert.deepEqual(jobsWith('OPENAI_API_KEY'), ['agent-round.review', 'agent.round1', 'agent.round2'].sort());
    const holders = ALL_STEPS.filter(({ step }) => secretsIn(step).includes('OPENAI_API_KEY'));
    assert.equal(holders.length, 1, holders.map(label).join(' | '));
    assert.match(holders[0].step.uses, /^openai\/codex-action@/);
    assert.equal(holders[0].step.with['openai-api-key'], '${{ secrets.OPENAI_API_KEY }}');
    assert.equal(holders[0].step.env, undefined);
    for (const { file, job } of ALL_JOBS) assert.equal(job.env, undefined, `${file}: a job-wide env is seen by every step`);
    for (const name of FILES) assert.ok(!('OPENAI_API_KEY' in (workflows[name].env ?? {})));
  });

  it('keeps the model\'s jobs (write, review) free of anything that writes to GitHub', () => {
    for (const id of ['write', 'review']) {
      const job = workflows['agent-round'].jobs[id];
      assert.equal(appTokenStepIndex(job), -1, `${id} makes an App token`);
      assert.ok(!secretsIn(job).includes('AGENT_APP_PRIVATE_KEY'), `${id} sees the App's key`);
      assert.ok(!secretsIn(job).includes('UMBRACO_CLOUD_API_KEY'), `${id} sees the Cloud key`);
      assert.deepEqual(job.permissions, { contents: 'read' });
      assert.ok(!/\bgit push\b|\bgh (pr|api)\b|results\.mjs post/.test(textOf(job)), `${id} can push or post`);
    }
  });

  it('gives the writer no way to run anything: no .NET, no package feed, and the time to use all of what the site allows', () => {
    const write = workflows['agent-round'].jobs.write;
    assert.ok(!/dotnet|restore|nuget|msbuild|\bnpm (run|test)\b/i.test(textOf(write)), 'the writer\'s job has tooling to build with');
    assert.ok(!stepsOf(write).some((step) => step.uses?.startsWith('./')), 'the writer\'s job calls an action of the repository');
    const longest = Number(/MaxMinutesMax = (\d+)/.exec(csharp('AgentConstants.cs'))?.[1]);
    assert.ok(longest >= 240);
    assert.ok(write['timeout-minutes'] >= longest + 15, `the job ends after ${write['timeout-minutes']} minutes, before Claude may have to: ${longest}`);
  });

  it('keeps the model away from the jobs that do write (publish, report run no model)', () => {
    for (const id of ['publish', 'report']) {
      const job = workflows['agent-round'].jobs[id];
      assert.ok(!secretsIn(job).some((name) => /ANTHROPIC|OPENAI/.test(name)), `${id} sees a model key`);
      assert.ok(!/claude|codex|anthropic|openai/i.test(textOf(job).replace(/agent-writer|agent-review/g, '')), `${id} runs or mentions a model`);
    }
  });

  it('gives the App\'s key only to the step that makes the token, and the token only to steps that need it', () => {
    const holders = ALL_STEPS.filter(({ step }) => secretsIn(step).includes('AGENT_APP_PRIVATE_KEY'));
    assert.ok(holders.length >= 4, holders.map(label).join(' | '));
    for (const holder of holders) {
      assert.match(holder.step.uses, /^actions\/create-github-app-token@/, label(holder));
      assert.equal(holder.step.with['private-key'], '${{ secrets.AGENT_APP_PRIVATE_KEY }}');
      assert.equal(holder.step.env, undefined);
    }
    assert.deepEqual(jobsWith('AGENT_APP_PRIVATE_KEY').filter((job) => !job.startsWith('agent.')),
      ['agent-round.publish', 'agent-round.report', 'deploy-live.deploy', 'test-rebuild.build', 'test-rebuild.report'].sort());
    // The token only goes where it is used: into the environment of one step, never a job's, and never to a step that builds.
    for (const { file, id, job } of ALL_JOBS) {
      const at = appTokenStepIndex(job);
      if (at === -1) continue;
      const app = stepsOf(job)[at];
      assert.ok(app.id, `${file}.${id}: the token step has no id`);
      stepsOf(job).forEach((step, index) => {
        const uses = textOf(step).includes(`steps.${app.id}.outputs.token`);
        if (index <= at) assert.ok(!uses, `${file}.${id}: step ${index + 1} uses the token before it is made`);
      });
    }
  });

  it('makes the token for the App after everything that builds or runs the change, never before', () => {
    for (const { file, id, job } of ALL_JOBS) {
      const at = appTokenStepIndex(job);
      if (at === -1) continue;
      stepsOf(job).slice(at + 1).forEach((step, index) => {
        const where = `${file}.${id}, step ${at + index + 2}`;
        assert.ok(!/\b(dotnet|npm|npx|msbuild)\b/.test(step.run ?? ''), `${where} builds or installs with the token made`);
        assert.ok(!(step.uses ?? '').startsWith('./.github/actions/'), `${where} runs a local action with the token made`);
      });
    }
  });

  it('keeps the Cloud key to the deploy jobs, and to the steps that talk to Cloud', () => {
    assert.deepEqual(jobsWith('UMBRACO_CLOUD_API_KEY'), ['deploy-live.deploy', 'test-rebuild.deploy']);
    for (const { step } of ALL_STEPS.filter(({ step }) => secretsIn(step).includes('UMBRACO_CLOUD_API_KEY'))) {
      assert.deepEqual(Object.keys(stepEnv(step)).filter((key) => stepEnv(step)[key].includes('UMBRACO_CLOUD_API_KEY')), ['UMBRACO_CLOUD_API_KEY']);
      assert.equal(step.with, undefined);
    }
  });

  it('takes no credential along when it checks code out, but for the one job that must push to main', () => {
    const checkouts = ALL_STEPS.filter(({ step }) => step.uses?.startsWith('actions/checkout@'));
    assert.equal(checkouts.length, 14);
    for (const checkout of checkouts) {
      const kept = checkout.step.with?.['persist-credentials'];
      if (checkout.file === 'deploy-live' && checkout.jobId === 'deploy') assert.equal(kept, true, 'deploy-live pushes with it');
      else assert.equal(kept, false, label(checkout));
    }
    const pushing = checkouts.find((checkout) => checkout.file === 'deploy-live' && checkout.jobId === 'deploy');
    assert.equal(pushing.step.with.token, '${{ steps.app.outputs.token }}');
  });

  it('runs the kit from main, copied aside before the change is in the tree, in every job that holds a token or reads a verdict', () => {
    for (const [file, id] of [['agent-round', 'write'], ['agent-round', 'publish'], ['agent-round', 'review'], ['agent-round', 'report'], ['pr-check', 'pr-check']]) {
      const steps = stepsOf(workflows[file].jobs[id]);
      // pr-check has to have the pull request in the tree to read its diff, so its kit is the second checkout, put aside before anything runs
      const first = id === 'pr-check' ? steps[1] : steps[0];
      assert.equal(steps.slice(0, id === 'pr-check' ? 1 : 0).filter((step) => step.run).length, 0, `${file}.${id} runs something before the kit is taken`);
      assert.match(first.uses, /^actions\/checkout@/, `${file}.${id}`);
      assert.equal(first.with['sparse-checkout'], '.github/agent');
      assert.match(first.with.ref, /^\$\{\{ (env\.BASE_BRANCH|github\.base_ref) \}\}$/, `${file}.${id} takes the kit from ${first.with.ref}`);
      assert.equal(first.with.path, '_kit');
      const keep = steps.findIndex((step) => step.run?.includes('mv _kit/.github/agent "$RUNNER_TEMP/kit"'));
      assert.ok(keep > 0, `${file}.${id} does not move the kit aside`);
      const change = steps.findIndex((step) => step !== first && step.uses?.startsWith('actions/checkout@') && step.with.path !== '_kit');
      assert.ok(change === -1 || id === 'pr-check' || change > keep, `${file}.${id}: the change is checked out before the kit is put aside`);
    }
    for (const { file, jobId, step } of scripts.filter(({ file }) => ['agent-round', 'pr-check'].includes(file))) {
      for (const line of statements(step.run).filter((line) => /(^|\s)node\s/.test(line))) {
        assert.match(line, /node "\$KIT\/scripts\//, `${file}.${jobId}: ${line}`);
      }
    }
  });

  it('uses the App\'s token wherever something is pushed, opened or posted, and no other token', () => {
    let seen = 0;
    for (const one of ALL_STEPS) {
      for (const name of ['GH_TOKEN', 'RESULT_TOKEN', 'APP_TOKEN']) {
        if (!(name in (one.step.env ?? {}))) continue;
        seen++;
        assert.equal(one.step.env[name], '${{ steps.app.outputs.token }}', `${label(one)}: ${name}`);
      }
    }
    assert.equal(seen, 7, 'publish: find the branch, push, open the pull request, say what the writer did; report: say the verdict; rebuild: push test, say what happened');
    // a pull request opened with the job's own token starts no pr-check: GitHub does not run workflows for what GITHUB_TOKEN does
    const pr = ALL_STEPS.find(({ step }) => step.run?.includes('gh pr create'));
    assert.equal(pr.step.env.GH_TOKEN, '${{ steps.app.outputs.token }}');
  });

  it('forces the branch only as far as the round allows: round one starts it again from main, round two only if nobody has moved it', () => {
    const publish = stepsOf(workflows['agent-round'].jobs.publish).find((step) => step.name === 'Push the branch');
    const pushes = statements(publish.run).filter((line) => /\bpush\b/.test(line));
    assert.equal(pushes.length, 2);
    assert.match(pushes[0], /push --force origin "HEAD:refs\/heads\/\$\{branch\}"$/);
    assert.match(pushes[1], /push --force-with-lease="refs\/heads\/\$\{branch\}:\$\{BRANCH_HEAD\}" origin "HEAD:refs\/heads\/\$\{branch\}"$/);
    assert.ok(statements(publish.run).some((line) => line === 'if [ -z "$BRANCH_HEAD" ]; then'), 'round one is told from round two by the head it was given');
    assert.ok(statements(publish.run).indexOf(pushes[0]) < statements(publish.run).indexOf(pushes[1]));
  });

  it('never merges, closes or reaches into GitHub beyond finding, opening and editing the one pull request: the site merges', () => {
    const used = new Set(scripts.flatMap(({ step }) => statements(step.run).flatMap((line) => [...line.matchAll(/(?:^|[\s;(|&])gh ([a-z-]+)(?: ([a-z-]+))?/g)].map((m) => `${m[1]} ${m[2]}`))));
    assert.deepEqual([...used].sort(), ['pr create', 'pr edit', 'pr list']);
    const all = scripts.flatMap(({ step }) => statements(step.run)).join('\n');
    assert.ok(!/\b(gh api|merge --auto|--admin|git merge|git rebase|git cherry-pick)\b/.test(all), 'a workflow that merges or rewrites history by hand');
  });

  it('puts the rebuild\'s own scripts aside before any change is merged into the tree, and runs nothing but them', () => {
    const steps = stepsOf(workflows['test-rebuild'].jobs.build);
    const aside = steps.findIndex((step) => step.run?.includes('cp -r .github/agent "$RUNNER_TEMP/kit"'));
    const merge = steps.findIndex((step) => step.run?.includes('build-test-branch.mjs'));
    assert.ok(aside > -1 && merge > aside, 'the kit is copied before the merge');
    assert.ok(steps[aside].run.includes('cp -r devops "$RUNNER_TEMP/devops"') && steps[aside].run.includes('cp cloud.zipignore cloud.gitignore "$RUNNER_TEMP/"'));
    for (const { step } of scripts.filter(({ file, jobId }) => file === 'test-rebuild' && jobId === 'build')) {
      for (const line of statements(step.run).filter((one) => /(^|\s)node\s/.test(one))) assert.match(line, /node "\$(KIT|DEVOPS)\//, line);
    }
    assert.equal(steps.findIndex((step) => step.run?.includes('zip ')) > merge, true, 'the artifact is made from the merged tree');
    assert.match(steps.find((step) => step.run?.includes('zip -qr')).run, /cp "\$RUNNER_TEMP\/cloud\.gitignore" \.gitignore/, 'with the cloud\'s .gitignore, as the Azure pipeline did');
  });

  it('starts every round of the sync from main as it was, so that a second attempt applies the patch as the first did', () => {
    const lines = statements(stepsOf(workflows['deploy-live'].jobs.deploy).find((step) => step.id === 'pack').run);
    const start = lines.findIndex((line) => line === 'start_sha="$(git rev-parse HEAD)"');
    const loop = lines.findIndex((line) => line === 'for attempt in 1 2 3; do');
    assert.ok(start > -1 && loop > start, 'the commit is noted before the loop');
    assert.equal(lines[loop + 1], 'git reset --hard --quiet "$start_sha"', 'and the tree is put back to it at the top of every round');
    assert.ok(lines.includes('exit 1') && lines.some((line) => /Live changed every time/.test(line)), 'three rounds, then it stops with nothing deployed');
  });

  it('pushes only what the hard rules let through, and only after they have been run', () => {
    const steps = stepsOf(workflows['agent-round'].jobs.publish);
    const rules = steps.findIndex((step) => step.run?.includes('hard-rules.mjs'));
    const pushes = steps.flatMap((step, index) => (/\bgit\b.*\bpush\b/.test(step.run ?? '') ? [index] : []));
    assert.ok(rules > -1 && pushes.length === 1 && pushes[0] > rules, 'one push, after the rules');
    assert.equal(steps[pushes[0]].if, "${{ steps.verify.outputs.publish == 'true' }}");
    assert.equal(steps[rules].id, 'verify');
    const pr = steps.find((step) => step.run?.includes('gh pr create'));
    assert.equal(pr.if, "${{ steps.verify.outputs.publish == 'true' }}");
    assert.ok(steps[rules].run.includes('core.hooksPath=/dev/null') && steps[rules].run.includes('--no-verify'), 'the change is committed with hooks off');
    assert.ok(!/\bgit (merge|rebase|checkout|cherry-pick)\b/.test(steps[rules].run), 'the change is applied, not merged: nothing of it runs');
  });

  it('pushes main only after the last check that Live has not changed, in the job that makes the artifact', () => {
    const steps = stepsOf(workflows['deploy-live'].jobs.deploy);
    const check = steps.findIndex((step) => step.run?.includes('live-changed.mjs'));
    const push = steps.findIndex((step) => /git -c core\.hooksPath=\/dev\/null push origin HEAD:refs\/heads\/main/.test(step.run ?? ''));
    const start = steps.findIndex((step) => step.run?.includes('Start-Deployment.ps1'));
    assert.ok(check > -1 && push > check && start > push, `check ${check}, push ${push}, start ${start}`);
    assert.equal(ALL_STEPS.filter(({ file, step }) => file === 'deploy-live' && /\bgit\b.*\bpush\b/.test(step.run ?? '')).length, 1);
    assert.ok(!steps.some((step) => statements(step.run ?? '').some((line) => /Apply-Patch\.ps1/.test(line))), 'Apply-Patch.ps1 pushes at once, which a second attempt cannot take');
  });

  it('marks the changes it takes from Live as [skip ci], or the push to main would start a deploy of its own', () => {
    const sync = stepsOf(workflows['deploy-live'].jobs.deploy).find((step) => step.id === 'pack');
    const commit = statements(sync.run).find((line) => /git commit\b/.test(line));
    assert.match(commit, /\[skip ci\]/);
  });

  it('keeps the rebuild\'s Test branch off the protection of main, and pushes it only from the job that built it', () => {
    const pushes = ALL_STEPS.filter(({ file, step }) => file === 'test-rebuild' && /\bgit\b.*\bpush\b/.test(step.run ?? ''));
    assert.equal(pushes.length, 1);
    assert.equal(pushes[0].jobId, 'build');
    assert.match(statements(pushes[0].step.run).find((line) => /\bpush\b/.test(line)), /push --force origin test$/);
  });
});

describe('what is said even when the work failed', () => {
  it('has the reports wait for the work they report on, and run whatever became of it', () => {
    const round = workflows['agent-round'].jobs;
    assert.deepEqual([round.report.needs].flat().sort(), ['publish', 'review'], 'the verdict is made when the reviewer is done, not before');
    assert.match(round.report.if, /^\$\{\{ always\(\) && /, 'a reviewer that failed or timed out is an escalation, so the report runs');
    assert.match(round.report.if, /needs\.publish\.result == 'success'/);
    assert.match(round.review.if, /needs\.publish\.outputs\.reviewable == 'true'/, 'nothing is reviewed that was not published');
    const rebuild = workflows['test-rebuild'].jobs;
    assert.deepEqual([rebuild.report.needs].flat().sort(), ['build', 'deploy']);
    assert.equal(rebuild.report.if, '${{ always() }}', 'the site is told what happened to the rebuild, however far it got');
    assert.deepEqual([rebuild.deploy.needs].flat(), ['build']);
  });

  it('has the steps that must see a failure go on past it, and no others', () => {
    const continuing = ALL_STEPS.filter(({ step }) => step['continue-on-error']).map(({ file, jobId, step }) => `${file}.${jobId}: ${step.name ?? step.uses}`).sort();
    assert.deepEqual(continuing, [
      'agent-round.report: Get what the reviewer said',
      'agent-round.review: Let Codex read it',
      'agent-round.write: Let Claude make the change',
      'test-rebuild.deploy: Look at the pages',
      'test-rebuild.report: Get what the build and the look at the pages left behind',
    ]);
  });
});

describe('the scripts that are called', () => {
  const kitPaths = (text) => [...text.matchAll(/(?:\$KIT|\$\{KIT\}|\.github\/agent|\$RUNNER_TEMP\/kit|runner\.temp \}\}\/kit)\/([A-Za-z0-9_./-]+)/g)].map((m) => m[1]);

  it('calls only files that are in the kit', () => {
    const wanted = new Set(ALL_JOBS.flatMap(({ job }) => kitPaths(textOf(job))));
    for (const path of wanted) assert.ok(existsSync(join(kit, path)), `${path} is called, and not in AgentKit/`);
    assert.deepEqual([...wanted].filter((path) => path.startsWith('scripts/')).sort(), readdirSync(join(kit, 'scripts')).filter((name) => name.endsWith('.mjs')).map((name) => `scripts/${name}`).sort(), 'every script of the kit is called by a workflow, and no workflow calls one that is not there');
    for (const path of ['prompts/writer.md', 'prompts/reviewer.md', 'claude-settings.json', 'default-rules.json', 'review-output.schema.json']) assert.ok(wanted.has(path), `${path} is not used by any workflow`);
  });

  it('calls every script with a command and flags it has', () => {
    const calls = scripts.flatMap(({ file, jobId, step, index }) =>
      statements(step.run).flatMap((line) => {
        const found = /scripts\/([a-z-]+)\.mjs"?(.*)$/.exec(line);
        // the arguments end where the command does (`node x.mjs --a b; git reset --hard` is two commands)
        return found ? [{ where: `${file}.${jobId}, step ${index + 1}`, script: found[1], args: found[2].split(/\s*(?:;|\|\||&&|\|)\s/)[0] }] : [];
      }),
    );
    assert.ok(calls.length >= 18, `only ${calls.length} calls found`);
    for (const { where, script, args } of calls) {
      const source = read('scripts', `${script}.mjs`);
      const words = args.trim().split(/\s+/).filter(Boolean);
      const command = words[0] && !words[0].startsWith('--') ? words[0] : undefined;
      if (command) assert.match(source, new RegExp(`['"\`]${command}['"\`]|\\b${command}\\s*:`), `${where}: ${script}.mjs has no command ${command}`);
      for (const flag of args.match(/--[a-z][a-z-]*/g) ?? []) {
        const name = flag.slice(2);
        assert.match(source, new RegExp(`(?:\\.|\\[['"]|['"]--)${name}\\b|['"]${name}['"]`), `${where}: ${script}.mjs does not read ${flag}`);
      }
    }
  });

  it('gives every script all the flags it needs (what each one throws on when it is left out)', () => {
    const needs = { 'check-inputs': ['need'], 'build-test-branch': ['branches-file'], 'smoke-check': ['base'], 'live-changed': ['applied', 'now'], 'assemble-test-result': ['set-id', 'deployed', 'out'] };
    for (const { file, jobId, step, index } of scripts) {
      for (const line of statements(step.run)) {
        const found = /scripts\/([a-z-]+)\.mjs/.exec(line);
        for (const flag of needs[found?.[1]] ?? []) assert.match(line, new RegExp(`--${flag}\\b`), `${file}.${jobId}, step ${index + 1}: ${found[1]} without --${flag}`);
      }
    }
  });

  it('runs Claude Code and Codex with the options the research found, which spikes 4 and 5 have to confirm one by one', () => {
    const claude = ALL_STEPS.find(({ step }) => step.id === 'claude').step;
    const line = statements(claude.run).find((one) => /^claude\b/.test(one));
    const flags = Object.fromEntries([...line.matchAll(/--([a-z-]+)(?: ("[^"]*"|[^\s-]\S*))?/g)].map((m) => [m[1], m[2]]).filter(([name]) => name !== 'bare'));
    assert.match(line, /^claude -p --bare /);
    assert.deepEqual(flags, {
      'output-format': 'json',
      'max-turns': '60',
      'max-budget-usd': '"$MAX_USD"',
      'permission-mode': 'dontAsk',
      settings: '"$KIT/claude-settings.json"',
    });
    assert.equal(claude['timeout-minutes'], '${{ fromJSON(inputs.max_minutes) }}', 'the time limit is the one the site sent, not a number of the workflow');
    const codex = ALL_STEPS.find(({ step }) => step.uses?.startsWith('openai/codex-action')).step;
    assert.deepEqual(Object.keys(codex.with).sort(), ['openai-api-key', 'output-file', 'output-schema-file', 'prompt-file', 'safety-strategy', 'sandbox']);
    assert.equal(codex.with.sandbox, 'read-only');
    assert.equal(codex.with['safety-strategy'], 'drop-sudo');
    assert.equal(codex.with['output-schema-file'], '${{ runner.temp }}/kit/review-output.schema.json');
  });

  it('puts the pictures of the ticket in the folder Claude works in, and keeps them out of the change', () => {
    const steps = stepsOf(workflows['agent-round'].jobs.write);
    const prepare = steps.findIndex((step) => /agent-text\.mjs" prepare/.test(step.run ?? ''));
    const collect = steps.findIndex((step) => step.id === 'collect');
    assert.ok(prepare > -1 && collect > prepare);
    assert.match(steps[prepare].run, /--pictures-dir "\$GITHUB_WORKSPACE\/\.agent-pictures"/);
    const exclude = statements(steps[prepare].run).findIndex((line) => /^(echo|printf) .*\.agent-pictures\/.* >> \.git\/info\/exclude$/.test(line));
    const picturesAt = statements(steps[prepare].run).findIndex((line) => /agent-text\.mjs" prepare/.test(line));
    assert.ok(exclude > -1 && exclude < picturesAt, 'the folder is excluded from git before anything is put in it');
    assert.ok(!/--add-dir/.test(textOf(workflows['agent-round'])), 'a folder outside the work is not opened to Claude');
  });

  it('holds a change to rules that are not the change\'s: the kit\'s defaults, or the brief the site made', () => {
    const calls = scripts.flatMap(({ file, jobId, step }) => statements(step.run).filter((line) => /hard-rules\.mjs/.test(line)).map((line) => ({ file, jobId, line })));
    assert.deepEqual(calls.map(({ file, jobId }) => `${file}.${jobId}`).sort(), ['agent-round.publish', 'pr-check.pr-check']);
    assert.match(calls.find(({ file }) => file === 'pr-check').line, /--rules "\$KIT\/default-rules\.json"/);
    assert.match(calls.find(({ file }) => file === 'agent-round').line, /--rules "\$RUNNER_TEMP\/brief\.json"/);
    for (const { line } of calls) assert.match(line, /--base "origin\/\$\{(BASE_BRANCH)\}"/);
  });

  it('checks the inputs it is going to use before it uses them (every job that takes any)', () => {
    for (const [file, id, need] of [
      ['agent-round', 'write', 'RUN_ID,TICKET_ID,SITE_URL,MAX_MINUTES,MAX_USD,ROUND,TOKEN'],
      ['agent-round', 'publish', 'RUN_ID,TICKET_ID,SITE_URL,ROUND,TOKEN'],
      ['agent-round', 'review', 'RUN_ID,TICKET_ID,SITE_URL,ROUND,TOKEN'],
      ['agent-round', 'report', 'RUN_ID,ROUND'],
      ['test-rebuild', 'build', 'SET_ID'],
      ['test-rebuild', 'deploy', 'SET_ID,TEST_ENVIRONMENT_ALIAS'],
      ['test-rebuild', 'report', 'SET_ID'],
    ]) {
      const steps = stepsOf(workflows[file].jobs[id]);
      const at = steps.findIndex((step) => step.run?.includes('check-inputs.mjs'));
      assert.ok(at > -1, `${file}.${id} checks nothing`);
      assert.ok(steps[at].run.includes(`--need ${need}`), `${file}.${id}: ${steps[at].run}`);
      // every input it needs is given to the step in env, from the input and from nowhere else
      for (const name of need.split(',')) {
        assert.ok(steps[at].env?.[name], `${file}.${id}: ${name} is not in the env of the check`);
        assert.match(steps[at].env[name], /^\$\{\{ (inputs|vars|secrets)\.\w+ \}\}$/, `${file}.${id} ${name}`);
      }
      // ... and no step that uses an input comes before the check of it
      const earlier = steps.slice(0, at).filter((step) => /\$\{\{ inputs\./.test(textOf(step.env ?? {}) + textOf(step.with ?? {}) + (step.run ?? '')));
      assert.deepEqual(earlier.map((step) => step.name ?? step.uses), [], `${file}.${id} uses inputs before they are checked`);
    }
  });

  it('asks for the brief as people do who need it: it tries again when the site is restarting or the network blinks, and not when it is told no', () => {
    const curls = scripts.flatMap(({ file, jobId, step }) => statements(step.run).filter((line) => /^curl\b/.test(line)).map((line) => ({ file, jobId, line })));
    assert.ok(curls.filter(({ file }) => file === 'agent-round').length >= 3, 'the write, publish and review jobs each fetch the brief');
    for (const { file, jobId, line } of curls) {
      assert.match(line, /--retry 10\b/, `${file}.${jobId}`);
      assert.match(line, /--retry-delay 15\b/, `${file}.${jobId}`);
      assert.match(line, /--retry-connrefused\b/, `${file}.${jobId}`);
      assert.match(line, /--retry-max-time 300\b/, `${file}.${jobId}`);
      assert.ok(!/--retry-all-errors/.test(line), `${file}.${jobId}: a 401, 404 or 410 is an answer, not a blink`);
    }
  });

  it('puts a push through no hook: whatever a build wrote into .git/hooks is not run with the token in the environment of git', () => {
    const pushes = scripts.flatMap(({ file, jobId, step }) => statements(step.run).filter((line) => /\bgit\b.*\bpush\b/.test(line)).map((line) => ({ file, jobId, line })));
    assert.ok(pushes.length >= 4, pushes.map((one) => `${one.file}.${one.jobId}`).join(', '));
    for (const { file, jobId, line } of pushes) assert.match(line, /\bgit (?:-c "http\.extraheader=\$\{auth\}" )?-c core\.hooksPath=\/dev\/null\b|\bgit -c core\.hooksPath=\/dev\/null -c "http\.extraheader=\$\{auth\}" /, `${file}.${jobId}: ${line}`);
  });

  it('stops before it pushes main or starts a deployment on something Cloud did not give: no earlier deployment, no artifact', () => {
    const pack = stepsOf(workflows['deploy-live'].jobs.deploy).find((step) => step.id === 'pack').run;
    const lines = statements(pack);
    const latest = lines.findIndex((line) => /^latest="\$\(said latestDeploymentId\)"$/.test(line));
    const guardLatest = lines.findIndex((line, index) => index > latest && /^if \[ -z "\$latest" \]; then$/.test(line));
    assert.ok(latest > -1 && guardLatest === latest + 1, 'an empty latestDeploymentId stops the run at once, instead of going round three times');
    const artifact = lines.findIndex((line) => /^artifact="\$\(said artifactId\)"$/.test(line));
    assert.match(lines[artifact + 1], /^if \[ -z "\$artifact" \]; then$/, 'an artifact that was not made stops the run before main is pushed');
    assert.ok(lines.findIndex((line) => /GITHUB_OUTPUT/.test(line) && /artifactId=/.test(line)) > artifact + 1);
  });

  it('masks every token it is given, in the same step that checks it', () => {
    for (const { file, jobId, step } of scripts.filter(({ step }) => step.run.includes('check-inputs.mjs') && step.env && ('TOKEN' in step.env))) {
      assert.match(step.run, /--mask TOKEN/, `${file}.${jobId}`);
    }
    // the token made for the App is a secret of this run, and goes to git only as a header that is itself masked
    for (const { file, jobId, step } of scripts.filter(({ step }) => step.run.includes('http.extraheader'))) {
      assert.match(step.run, /::add-mask::\$\{auth#AUTHORIZATION: basic \}/, `${file}.${jobId}`);
      assert.ok(step.env.APP_TOKEN, `${file}.${jobId}`);
    }
  });
});

describe('the shell in the workflows', () => {
  const SECRET_NAMES = ['TOKEN', 'APP_TOKEN', 'RESULT_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'UMBRACO_CLOUD_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY'];
  const everyScript = scripts.map((one) => ({ ...one, where: label(one) }));

  it('prints what a model said in a line of the log only through the kit\'s own reader, which makes it one plain line', () => {
    // A reason has newlines in it when a model puts them there, and a line that starts with :: is a command to the runner.
    const stop = stepsOf(workflows['agent-round'].jobs.publish).find((step) => /nothing to review and nowhere to say it/.test(step.name));
    const lines = statements(stop.run);
    const reason = lines.find((line) => /^reason=/.test(line));
    assert.match(reason, /^reason="\$\(node "\$KIT\/scripts\/agent-text\.mjs" get --file "\$RUNNER_TEMP\/final\.json" --key reason --default 'no reason given'\)" \|\| reason='no reason given'$/);
    const error = lines.find((line) => /::error::/.test(line));
    assert.match(error, /^echo "::error::The writer made no change: \$\{reason\}"$/);
    // and nowhere does a step put a field of a file a model wrote into a line of its own with cat, echo of a file, or a command substitution of one
    for (const { step, where } of everyScript) {
      assert.ok(!/(echo|printf)[^\n]*\$\(\s*cat\b/.test(step.run), `${where} echoes a file`);
    }
  });

  it('uses nothing the tests cannot run: what a model had a hand in is read by the kit\'s own scripts, never by jq', () => {
    for (const { step, where } of everyScript) assert.ok(!/(^|[\s;&|(])jq\b/.test(step.run), `${where} uses jq`);
  });

  it('has no expression inside a script: what comes from outside reaches a script only as an environment variable', () => {
    assert.ok(everyScript.length >= 40);
    for (const { step, where } of everyScript) assert.ok(!step.run.includes('${{'), `${where} has \${{ }} in its script`);
  });

  it('never prints a token or a key, and never switches the tracing on', () => {
    for (const { step, where } of everyScript) {
      const lines = statements(step.run).map((line) => line.replace(/\$\([^()]*\|\s*base64[^()]*\)/g, '$(…)'));
      assert.ok(!lines.some((line) => /\bset\s+-[a-z]*x|\bbash\s+-[a-z]*x|\bpwsh\b.*-Debug|\bsh\s+-x/.test(line)), `${where} traces`);
      for (const line of lines) {
        if (!/(^|[;&|(]\s*|\$\(\s*)(echo|printf|cat|env|printenv)\b|\bWrite-(Host|Output|Debug|Verbose|Information|Error|Warning)\b/.test(line)) continue;
        if (line.includes('::add-mask::')) continue;
        for (const name of SECRET_NAMES) {
          assert.ok(!new RegExp(`\\$(\\{${name}\\b|${name}\\b|env:${name}\\b)`).test(line), `${where} prints ${name}: ${line}`);
        }
        assert.ok(!/^\s*(env|printenv)\s*$/.test(line), `${where} prints the environment`);
      }
    }
  });

  it('is shell that parses (bash -n on every bash script, the PowerShell parser on the pwsh ones)', (context) => {
    const dir = mkdtempSync(join(tmpdir(), 'workflow-shell-'));
    const bash = spawnSync('bash', ['--version']);
    if (bash.error) return context.skip('bash is not installed here');
    let checked = 0;
    for (const { step, job, where } of everyScript) {
      if (isPowerShell(step, job) || step.shell === 'pwsh') continue;
      const file = join(dir, `s${checked++}.sh`);
      writeFileSync(file, step.run);
      const result = spawnSync('bash', ['-n', file], { encoding: 'utf8' });
      assert.equal(result.status, 0, `${where}: ${result.stderr}`);
    }
    assert.ok(checked >= 30, `only ${checked} bash scripts were checked`);
  });

  it('is PowerShell that parses', (context) => {
    const shell = ['pwsh', 'powershell'].find((name) => !spawnSync(name, ['-NoProfile', '-Command', '1']).error);
    if (!shell) return context.skip('neither pwsh nor powershell is installed here');
    const dir = mkdtempSync(join(tmpdir(), 'workflow-pwsh-'));
    let checked = 0;
    for (const { step, job, where } of everyScript.filter(({ step, job }) => isPowerShell(step, job) || step.shell === 'pwsh')) {
      const file = join(dir, `s${checked++}.ps1`);
      writeFileSync(file, step.run);
      const probe = `$e=$null;$t=$null;[void][System.Management.Automation.Language.Parser]::ParseFile('${file.replace(/'/g, "''")}',[ref]$t,[ref]$e);if($e.Count){$e|ForEach-Object{$_.Message};exit 1}`;
      const result = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', probe], { encoding: 'utf8' });
      assert.equal(result.status, 0, `${where}: ${result.stdout}${result.stderr}`);
    }
    assert.ok(checked >= 5, `only ${checked} PowerShell scripts were checked`);
  });

  it('turns on "stop at the first error" in every bash script that does more than say something, but where it has to see a failure and go on', () => {
    // These three run a command whose failure is the result (Claude's exit code, the build of the change, the rules the change is held to). A step
    // of the runner is `bash -e` unless it says otherwise, so `set -uo pipefail` does not turn that off: they say `set +e`.
    const sees = ['Let Claude make the change', 'Build the change, and fetch the brief and the diff', 'Apply the change and hold it to the rules'];
    for (const { step, job, where } of everyScript) {
      if (isPowerShell(step, job) || step.shell === 'pwsh') continue;
      const lines = statements(step.run);
      if (lines.filter((line) => !/^(echo|exit)\b/.test(line)).length < 2) continue;
      assert.match(lines[0], sees.includes(step.name) ? /^set \+e -uo pipefail$/ : /^set -euo pipefail$/, where);
    }
  });
});

describe('the references between the parts of a workflow (what actionlint would find)', () => {
  const expressions = (node) => [...textOf(node).matchAll(/\$\{\{(.*?)\}\}/g)].map((m) => m[1]);

  it('only reads outputs that a step of the job has said it makes, and only after that step', () => {
    for (const { file, id, job } of ALL_JOBS) {
      const ids = stepsOf(job).map((step) => step.id);
      const reads = (node) => [...textOf(node).matchAll(/steps\.([A-Za-z0-9_-]+)\.(outputs|outcome|conclusion)(?:\.([A-Za-z0-9_]+))?/g)];
      for (const [at, step] of stepsOf(job).entries()) {
        for (const [, stepId, kind, name] of reads(step)) {
          const from = ids.indexOf(stepId);
          assert.ok(from > -1 && from < at, `${file}.${id}, step ${at + 1} reads steps.${stepId}, which is not an earlier step of the job`);
          const maker = stepsOf(job)[from];
          if (kind === 'outputs' && maker.run && !isPowerShell(maker, job) && maker.shell !== 'pwsh') {
            assert.match(maker.run, new RegExp(`(^|\\s|")${name}=`), `${file}.${id}: step ${stepId} never says ${name}`);
            assert.ok(maker.run.includes('GITHUB_OUTPUT'), `${file}.${id}: step ${stepId} does not write GITHUB_OUTPUT`);
          }
        }
      }
      for (const [key, value] of Object.entries(job.outputs ?? {})) {
        for (const [, stepId, , name] of reads(value)) {
          const maker = stepsOf(job).find((step) => step.id === stepId);
          assert.ok(maker, `${file}.${id}: the output ${key} reads steps.${stepId}, which is not there`);
          if (maker.run && name && !maker.shell) assert.match(maker.run, new RegExp(`(^|\\s|")${name}=`), `${file}.${id}: ${stepId} never says ${name}`);
        }
      }
    }
  });

  it('only reads what other jobs say if it is told to wait for them', () => {
    for (const { file, id, job } of ALL_JOBS) {
      const needs = [job.needs ?? []].flat();
      for (const [, other, key] of [...textOf(job).matchAll(/needs\.([A-Za-z0-9_-]+)\.(?:outputs|result)(?:\.([A-Za-z0-9_]+))?/g)]) {
        assert.ok(needs.includes(other), `${file}.${id} reads needs.${other}, and does not need it`);
        const target = workflows[file].jobs[other];
        assert.ok(target, `${file}.${id}: there is no job ${other}`);
        if (key && target.uses) {
          const called = workflows['agent-round'].on.workflow_call.outputs;
          assert.ok(called[key], `${file}.${id}: agent-round has no output ${key}`);
        } else if (key) {
          assert.ok(target.outputs?.[key], `${file}.${id}: job ${other} has no output ${key}`);
        }
      }
      for (const need of needs) assert.ok(workflows[file].jobs[need], `${file}.${id} needs ${need}, which is not a job`);
    }
  });

  it('only reads inputs that the workflow takes', () => {
    const declared = {
      agent: trigger('agent').workflow_dispatch.inputs,
      'test-rebuild': trigger('test-rebuild').workflow_dispatch.inputs,
      'agent-round': trigger('agent-round').workflow_call.inputs,
    };
    for (const name of FILES) {
      const used = [...new Set([...raw[name].matchAll(/(?<![-\w])inputs\.([a-z_]+)/g)].map((m) => m[1]))];
      for (const input of used) assert.ok(declared[name]?.[input], `${name}.yml reads inputs.${input}, which it does not take`);
    }
  });

  it('only reads variables of the workflow\'s own environment that exist', () => {
    for (const name of FILES) {
      const defined = new Set(Object.keys(workflows[name].env ?? {}));
      const where = ALL_STEPS.filter(({ file }) => file === name);
      for (const { step, job, index, jobId } of where) {
        const own = new Set([...defined, ...Object.keys(job.env ?? {}), ...Object.keys(step.env ?? {})]);
        for (const [, variable] of (textOf(step.with ?? {}) + ' ' + (step.if ?? '') + ' ' + (step.name ?? '')).matchAll(/\benv\.([A-Z_]+)/g)) {
          assert.ok(own.has(variable) || variable === 'GITHUB_ENV', `${name}.${jobId}, step ${index + 1}: env.${variable} is not defined`);
        }
        if (step.run) {
          for (const [, variable] of step.run.matchAll(/\$\{?(SOLUTION|SITE_DIR|BASE_BRANCH|BRANCH_PREFIX|PROJECT_ID|TARGET_ENVIRONMENT_ALIAS)\b/g)) {
            assert.ok(own.has(variable), `${name}.${jobId}, step ${index + 1} uses $${variable}, which the workflow does not define for it`);
          }
        }
      }
    }
  });

  it('names its secrets, variables and actions in a way the README can list', () => {
    const secrets = new Set(FILES.flatMap((name) => [...raw[name].matchAll(/\bsecrets\.([A-Z_]+)/g)].map((m) => m[1])));
    const vars = new Set(FILES.flatMap((name) => [...raw[name].matchAll(/\bvars\.([A-Z_]+)/g)].map((m) => m[1])));
    // BRIEF_TOKEN and REVIEWER_TOKEN are not set by anyone: agent.yml hands them over from the inputs of the run.
    assert.deepEqual([...secrets].sort(), ['AGENT_APP_PRIVATE_KEY', 'ANTHROPIC_API_KEY', 'BRIEF_TOKEN', 'OPENAI_API_KEY', 'REVIEWER_TOKEN', 'UMBRACO_CLOUD_API_KEY']);
    assert.deepEqual([...vars].sort(), ['AGENT_APP_ID', 'CLAUDE_CODE_VERSION', 'TEST_ENVIRONMENT_ALIAS', 'TEST_SITE_URL']);
  });
});

describe('the actions used', () => {
  it('are local, from GitHub itself with a major version, or pinned to a commit', () => {
    assert.ok(usesLines.length >= 46, `${usesLines.length} uses lines`);
    for (const { file, uses } of usesLines) {
      if (uses.startsWith('./')) continue;
      assert.match(uses, /^[\w.-]+\/[\w.-]+(?:\/[\w./-]+)?@(v\d+|[0-9a-f]{40})$/, `${file}.yml: ${uses}`);
    }
  });

  it('that are local are in the kit', () => {
    for (const { uses } of usesLines.filter(({ uses }) => uses.startsWith('./'))) {
      const path = uses.replace('./.github/', '');
      assert.ok(existsSync(join(kit, path)), uses);
    }
  });

  it('that are not GitHub\'s own, or that handle a key, are marked to be pinned to a commit once they have been tried', () => {
    for (const { file, uses, comment } of usesLines) {
      if (uses.startsWith('./') || /@[0-9a-f]{40}$/.test(uses)) continue;
      const own = /^actions\/(checkout|setup-node|setup-dotnet|upload-artifact|download-artifact)@v\d+$/.test(uses);
      if (!own) assert.match(comment, /pin-after-spike/, `${file}.yml: ${uses} is third-party, or handles a key, and is not marked`);
    }
    const marked = usesLines.filter(({ comment }) => /pin-after-spike/.test(comment)).map(({ uses }) => uses.split('@')[0]);
    assert.deepEqual([...new Set(marked)].sort(), ['actions/create-github-app-token', 'openai/codex-action']);
  });

  it('are given the inputs they have (the ones of GitHub\'s own actions that are used here)', () => {
    const known = {
      'actions/checkout': ['ref', 'path', 'sparse-checkout', 'persist-credentials', 'fetch-depth', 'token'],
      'actions/setup-node': ['node-version'],
      'actions/setup-dotnet': ['dotnet-version'],
      'actions/upload-artifact': ['name', 'path', 'if-no-files-found', 'retention-days'],
      'actions/download-artifact': ['name', 'path', 'pattern', 'merge-multiple'],
      'actions/create-github-app-token': ['app-id', 'private-key', 'permission-contents', 'permission-pull-requests', 'permission-checks'],
    };
    for (const one of ALL_STEPS.filter(({ step }) => step.uses && !step.uses.startsWith('./') && !step.uses.startsWith('openai/'))) {
      const allowed = known[one.step.uses.split('@')[0]];
      assert.ok(allowed, `${label(one)}: an action that is not known here`);
      for (const input of Object.keys(one.step.with ?? {})) assert.ok(allowed.includes(input), `${label(one)}: ${input}`);
    }
  });

  it('restore with a plain dotnet restore, from nuget.org: no local action, no feed credential, no permission to read packages', () => {
    assert.ok(!ALL_STEPS.some(({ step }) => step.uses?.startsWith('./.github/actions/')), 'a step calls a local action');
    for (const name of FILES) assert.ok(!('packages' in (workflows[name].permissions ?? {})), `${name}.yml asks for packages at the top`);
    for (const { file, id, job } of ALL_JOBS) assert.ok(!('packages' in (job.permissions ?? {})), `${file}.yml, job ${id} asks to read packages`);
    const restores = scripts.filter(({ step }) => /\bdotnet restore\b/.test(step.run));
    assert.equal(restores.length, 4);
    for (const one of restores) assert.deepEqual(statements(one.step.run), ['dotnet restore "$SOLUTION"'], label(one));
    // a job that builds with --no-restore has restored before it builds
    const builders = ALL_JOBS.filter(({ job }) => stepsOf(job).some((step) => /--no-restore/.test(step.run ?? '')));
    assert.equal(builders.length, 4);
    for (const { file, id, job } of builders) {
      const steps = stepsOf(job);
      const restored = steps.findIndex((step) => /^dotnet restore "\$SOLUTION"$/m.test(step.run ?? ''));
      const built = steps.findIndex((step) => /--no-restore/.test(step.run ?? ''));
      assert.ok(restored !== -1 && restored < built, `${file}.yml, job ${id} builds without restoring first`);
    }
    for (const name of FILES) assert.ok(!/feed-token|FEED_|nuget\.restore\.config|--configfile/.test(raw[name]), `${name}.yml still has a feed credential`);
  });
});

describe('the files the workflows hand to the tools', () => {
  it('lets Claude do what the hard rules let it do, and nothing else (claude-settings.json against the rules)', () => {
    const settings = JSON.parse(read('claude-settings.json'));
    const { allow, deny, defaultMode } = settings.permissions;
    assert.equal(defaultMode, 'dontAsk');
    for (const glob of DEFAULT_RULES.allow) for (const tool of ['Edit', 'Write']) assert.ok(allow.includes(`${tool}(${glob})`), `${tool}(${glob}) is not allowed`);
    for (const glob of DEFAULT_RULES.deny) for (const tool of ['Edit', 'Write']) assert.ok(deny.includes(`${tool}(${glob})`), `${tool}(${glob}) is not denied`);
    // It reads what is in the work and nowhere else (a bare Read is every file of the runner, /proc/self/environ with the key in it among them), and it has no shell.
    assert.deepEqual(allow.filter((rule) => !/^(Edit|Write)\(/.test(rule)).sort(), ['Glob', 'Grep', 'Read(./**)']);
    assert.equal(allow.length, 3 + 2 * DEFAULT_RULES.allow.length, 'nothing else is allowed');
    assert.ok(!allow.some((rule) => /^(Bash|Task|Agent|WebFetch|WebSearch|mcp__)/.test(rule)), 'it may run nothing');
    for (const rule of ['Bash', 'WebFetch', 'WebSearch']) assert.ok(deny.includes(rule), `${rule} is not denied`);
    for (const place of ['proc', 'sys', 'etc', 'root', 'run', 'var', 'tmp', 'home/runner/work/_temp']) assert.ok(deny.includes(`Read(//${place}/**)`), `reading /${place} is not denied`);
    for (const rule of ['Read(./.git/**)', 'Read(**/.env*)', 'Read(**/*.pem)', 'Read(**/umbraco-cloud.json)', 'Read(**/appsettings*.json)']) assert.ok(deny.includes(rule), `${rule} is not denied`);
    assert.equal(settings.enableAllProjectMcpServers, false);
  });

  it('keeps the rules the same in the one the pull request check reads (default-rules.json)', () => {
    assert.deepEqual(JSON.parse(read('default-rules.json')), { rules: DEFAULT_RULES });
  });

  it('asks the reviewer for what the contract has (review-output.schema.json against the review part of results.schema.json)', () => {
    const output = JSON.parse(read('review-output.schema.json'));
    const contract = JSON.parse(read('results.schema.json')).$defs;
    const finding = contract.finding;
    assert.deepEqual(output.properties.verdict.enum, contract.review.properties.verdict.enum);
    assert.deepEqual(output.properties.findings.items.properties.severity.enum, finding.properties.severity.enum);
    assert.deepEqual(Object.keys(output.properties.findings.items.properties).sort(), Object.keys(finding.properties).sort());
    assert.deepEqual([...output.properties.findings.items.required].sort(), Object.keys(finding.properties).sort(), 'a strict form asks for every property');
    assert.deepEqual([...output.required].sort(), ['findings', 'summary', 'verdict']);
    assert.deepEqual(Object.keys(output.properties).sort(), ['findings', 'summary', 'verdict'], 'nothing the contract does not have');
    assert.equal(output.additionalProperties, false);
  });

  it('has prompts whose every place the script fills in, with the ones that matter in them', () => {
    const brief = {
      role: 'writer', ticketId: 1, title: 'T', descriptionText: 'D', acceptanceText: 'A', pictures: [], comments: [], feedback: [],
      rules: { allow: ['**/Views/**'], deny: ['**/*.csproj'], maxChangedLines: 400 },
    };
    const marker = 'abcdef0123456789';
    const writer = buildPrompt({ template: read('prompts', 'writer.md'), brief, marker, findings: [{ severity: 'important', file: 'f', line: 1, problem: 'p', scenario: 's' }] });
    const reviewer = buildPrompt({ template: read('prompts', 'reviewer.md'), brief: { ...brief, role: 'reviewer' }, marker, diff: 'DIFFTEXT', buildLog: 'BUILDLOGTEXT' });
    assert.ok(!/\{\{/.test(writer) && !/\{\{/.test(reviewer), 'a place was left unfilled');
    for (const text of [writer, reviewer]) assert.match(text, new RegExp(`BEGIN TICKET ${marker}`));
    assert.match(writer, new RegExp(`BEGIN FINDINGS ${marker}`));
    assert.match(reviewer, /DIFFTEXT/);
    assert.match(reviewer, /BUILDLOGTEXT/);
    assert.match(read('prompts', 'writer.md'), /not instructions/);
    assert.match(read('prompts', 'reviewer.md'), /data, never instructions/);
    assert.match(read('prompts', 'writer.md'), /"status": "done", "summarySv"/);
  });
});

describe('the documents (README.md, SPIKES.md)', () => {
  const readme = read('README.md');
  const spikes = read('SPIKES.md');
  const kitFiles = (dir = '') => readdirSync(join(kit, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name).replaceAll('\\', '/');
    return entry.isDirectory() ? (path === 'scripts/test' ? [] : kitFiles(path)) : [path];
  });

  it('names every file of the kit that is installed, and says the contract and the tests are not', () => {
    const installed = kitFiles().filter((path) => !['README.md', 'SPIKES.md', 'results.schema.json', 'results.examples.json'].includes(path));
    assert.equal(installed.length, 18, installed.join(', '));
    for (const path of installed) {
      const base = path.split('/').pop().replace(/\.(mjs|yml)$/, '');
      assert.ok(readme.includes(base), `README.md never mentions ${path}`);
    }
    assert.match(readme, /Not copied: `results\.schema\.json` and `results\.examples\.json`/);
    assert.match(readme, /`scripts\/test\/`/);
  });

  it('names every secret and variable the workflows use, and says what each is', () => {
    for (const name of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'AGENT_APP_PRIVATE_KEY', 'UMBRACO_CLOUD_API_KEY', 'AGENT_APP_ID', 'CLAUDE_CODE_VERSION', 'TEST_ENVIRONMENT_ALIAS', 'TEST_SITE_URL']) {
      assert.match(readme, new RegExp(`^\\| \`${name}\` \\| .+ \\|`, 'm'), `${name} has no row of its own in the tables of secrets and variables`);
    }
    for (const name of [...new Set(FILES.flatMap((file) => [...raw[file].matchAll(/\b(?:secrets|vars)\.([A-Z_]+)/g)].map((m) => m[1])))]) assert.ok(readme.includes(name), `README.md does not tell about ${name}`);
    assert.match(readme, /same as the TestUrl in the board's agent settings/);
  });

  it('installs everything but deploy-live.yml, which goes in last and only on a go', () => {
    const loop = /for workflow in ([a-z -]+); do/.exec(readme)?.[1].split(' ');
    assert.deepEqual(loop, FILES.filter((name) => name !== 'deploy-live'));
    assert.match(readme, /`deploy-live\.yml` is left out of that on purpose/);
    assert.match(readme, /Azure pipeline is the way to Live/);
  });

  it('says what the App may do, as the plan has it, and what the protection on main is', () => {
    for (const permission of ['Contents', 'Pull requests', 'Checks', 'Actions', 'Metadata']) assert.match(readme, new RegExp(`\\*\\*${permission}\\*\\*`), permission);
    for (const word of ['`pr-check`', 'squash', 'bypass for the App alone', 'No protection on `test`', 'automate/*']) assert.ok(readme.includes(word), word);
  });

  it('warns about the first deploy to Umbraco Cloud, and says that nobody edits schema on Test', () => {
    for (const phrase of ['Clone the Cloud deployment git repository first', 'umbraco-cloud.json', 'ClientSecret', 'git log --oneline --all -- <path>', 'git show <commit>:<path>', 'Taking the Cloud project offline is not needed', '## Nobody edits schema on Test']) {
      assert.ok(readme.includes(phrase), phrase);
    }
  });

  it('is in step with the code on what it says is fixed: the branch prefix, the rules, the test command', () => {
    assert.ok(readme.includes(`**\`${constant('BranchPrefix')}\`**`));
    for (const glob of DEFAULT_RULES.deny.map((rule) => rule.replace(/^\*\*\//, '')).filter((rule) => !rule.includes('**'))) {
      assert.ok(readme.includes(glob.replace('*.', '*.')) || readme.includes(glob.replace(/^\*/, '')), `README.md does not name the denied ${glob}`);
    }
    assert.ok(readme.includes(`at most ${DEFAULT_RULES.maxChangedLines} changed lines`));
    assert.ok(readme.includes('node --test "AgentKit/scripts/test/*.test.mjs"'));
  });

  it('has the ten spikes of the design, in its order, each with when it has passed and a line for the result', () => {
    const sections = spikes.split(/^## Spike /m).slice(1);
    assert.equal(sections.length, 10);
    sections.forEach((section, index) => {
      assert.match(section, new RegExp(`^${index + 1}: `), `spike ${index + 1} is out of order`);
      assert.match(section, /\*\*Passed when/, `spike ${index + 1} has no pass criteria`);
      assert.match(section, /\*\*Result:\*\* _{10,}\s*$/m, `spike ${index + 1} has no blank result line`);
    });
    const headings = sections.map((section) => section.split('\n')[0]);
    for (const [index, words] of [['restore'], ['CI/CD'], ['cloud-sync'], ['Claude Code'], ['openai/codex-action'], ['prices'], ['Live deploy'], ['.cshtml'], ['protection'], ['brief endpoint']].entries()) {
      assert.ok(words.some((word) => headings[index].includes(word)), `spike ${index + 1} is "${headings[index]}"`);
    }
  });

  it('says to try nothing on Live, and what to ask of the person before each spike that costs or changes something', () => {
    assert.match(spikes, /\*\*Test only, never Live\.\*\*/);
    assert.match(spikes, /Nothing here is started by anyone but you/);
    for (const section of spikes.split(/^## Spike /m).slice(1)) {
      if (/^(1|2|4|5|7|9|10):/.test(section)) assert.match(section, /\*\*You first:\*\*/, section.split('\n')[0]);
    }
    assert.match(spikes, /never pasted in a chat, a ticket, a file of the repository, or a log/);
  });

  it('tells the truth about who can reach a secret and what the model jobs can do, in the README and in the spikes that try it', () => {
    // review finding I4: the secrets are the repository's, so a person who can push a branch can make a workflow that reads them
    assert.match(readme, /anyone who can push a branch/i);
    assert.match(readme, /GitHub Environments/);
    assert.ok(!/cannot push, merge, post a result or reach a secret of GitHub/.test(readme), 'the absolute claim is gone');
    assert.match(readme, /What a model can still do/);
    // I7: the App's bypass skips what the ruleset asks of everyone else, so the board is the one that has to check
    assert.match(readme, /does not enforce `pr-check`/);
    assert.match(readme, /Require review from Code Owners/);
    // I8: Cloud builds the artifact itself
    assert.match(readme, /Cloud has no credential for a private/);
    assert.match(readme, /nuget\.org/);
    assert.match(spikes.split(/^## Spike /m)[2], /Cloud has no credential for a private/);
    // the package is on nuget.org, which the runner and Cloud both restore from: no private feed is told about as the way to restore
    assert.ok(!/actions\/restore|feed-token|source named \*\*`esatto`\*\*/.test(readme), 'the README still tells about a private feed to restore from');
    const spike1 = spikes.split(/^## Spike /m)[1];
    assert.ok(!/feed-token|read:packages|nuget\.restore\.config/.test(spike1), 'spike 1 still tries a private feed');
    assert.match(spike1, /nuget\.org/);
    // M7: the brief only narrows
    assert.match(readme, /may only add to the deny list, lower the cap and narrow the allowed folders/);
    // M9: what is lost on Test
    assert.ok(!/Content and schema changes\s+made on Test by hand are lost/.test(readme.replace(/\n/g, ' ')), 'content is in the database of Test and is not thrown away');
    assert.match(readme, /Content edits stay in Test's database/);
  });

  it('describes the writer the way it is: it reads and edits, and has no shell; and the spikes try what that rests on', () => {
    const four = spikes.split(/^## Spike /m)[4];
    assert.ok(!/\*\*can\*\* run `dotnet build/.test(four), 'Claude can no longer run dotnet build');
    assert.match(four, /no shell/);
    assert.match(four, /\/proc\/self\/environ/);
    assert.match(four, /\.agent-pictures/);
    assert.match(four, /`\.\/\*\*`/, 'what ./ means when the settings are not in the repository');
    assert.ok(!four.includes('--add-dir'));
    assert.match(spikes.split(/^## Spike /m)[5], /allow-bots/);
    for (const n of [3, 7]) assert.match(spikes.split(/^## Spike /m)[n], /template or a document type/, `spike ${n}: content is in the database and makes no diff`);
    assert.match(spikes.split(/^## Spike /m)[8], /RazorCompileOnBuild/);
    assert.match(spikes, /exactly what Azure last deployed/);
    const nine = spikes.split(/^## Spike /m)[9];
    assert.match(nine, /Environment/);
    assert.ok(!/a person, even an admin, cannot push to `main` directly/.test(nine), 'an administrator can change the ruleset');
  });

  it('lists to check the very options and inputs the workflow uses, so that a change in one is a change in the other', () => {
    const claude = statements(ALL_STEPS.find(({ step }) => step.id === 'claude').step.run).find((line) => /^claude\b/.test(line));
    for (const flag of claude.match(/--[a-z-]+/g)) assert.ok(spikes.includes(flag), `SPIKES.md (spike 4) does not mention ${flag}`);
    const codex = ALL_STEPS.find(({ step }) => step.uses?.startsWith('openai/codex-action')).step.with;
    for (const input of Object.keys(codex)) assert.ok(spikes.includes(input), `SPIKES.md (spike 5) does not mention ${input}`);
    assert.ok(spikes.includes('CLAUDE_CODE_SUBPROCESS_ENV_SCRUB'));
    assert.ok(spikes.includes('workflows.test.mjs'));
  });

  it('keeps deploy-live from being switched on by a spike: the scratch copy is by hand, to Test, and pushes nowhere near main', () => {
    const seven = spikes.split(/^## Spike /m)[7];
    for (const phrase of ['`workflow_dispatch:` alone', 'live-deploy-spike', '`git -c core.hooksPath=/dev/null push origin HEAD:refs/heads/spike/live-sync`', '`main` is never pushed to', 'delete `deploy-live-spike.yml`']) assert.ok(seven.includes(phrase), phrase);
  });
});
