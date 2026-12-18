import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkRunPayload, parseVerdict, postCheckRun } from '../results.mjs';

const examples = JSON.parse(readFileSync(new URL('../../results.examples.json', import.meta.url), 'utf8'));
const script = fileURLToPath(new URL('../results.mjs', import.meta.url));
const important = (verdict) => (verdict.findings ?? []).filter((finding) => finding.severity === 'important').length;
const finding = (extra = {}) => ({ severity: 'important', file: 'Lindahls/Views/a.cshtml', line: 3, problem: 'p', scenario: 's', ...extra });

describe('the examples both sides read', () => {
  for (const example of examples.review) {
    it(`review: ${example.name}`, () => {
      const verdict = parseVerdict(example.modelText);
      assert.equal(verdict.verdict, example.expect.verdict);
      assert.equal(important(verdict), example.expect.important);

      const payload = checkRunPayload('agent-review', example.conclusion, { runId: example.runId, round: example.round, costUsd: example.costUsd, ...verdict });
      assert.deepEqual(JSON.parse(payload.output.text), example.checkText);
      assert.equal(payload.conclusion, example.conclusion);
    });
  }

  for (const example of examples.writer) {
    it(`writer: ${example.name}`, () => {
      const payload = checkRunPayload('agent-writer', example.conclusion, example.input);
      assert.deepEqual(JSON.parse(payload.output.text), example.checkText);
    });
  }

  for (const example of examples.testRebuild) {
    it(`test rebuild: ${example.name}`, () => {
      const payload = checkRunPayload('agent-test-rebuild', example.conclusion, example.input);
      assert.deepEqual(JSON.parse(payload.output.text), example.checkText);
    });
  }

  const names = { review: 'agent-review', writer: 'agent-writer', testRebuild: 'agent-test-rebuild' };
  for (const example of examples.unusable) {
    it(`is not made into a check run: ${example.kind}, ${example.name}`, () => {
      assert.throws(() => checkRunPayload(names[example.kind], 'neutral', example.json), Error);
    });
  }
});

describe('parseVerdict: what a model says', () => {
  const asText = (value) => JSON.stringify(value);

  it('keeps a verdict it can read, and only the parts the contract names', () => {
    const verdict = parseVerdict(asText({ verdict: 'approve', findings: [], summary: 'ok', costUsd: 99, round: 9, secret: 'x', extra: { a: 1 } }));
    assert.deepEqual(Object.keys(verdict).sort(), ['findings', 'summary', 'verdict']);
    assert.deepEqual(verdict, { verdict: 'approve', findings: [], summary: 'ok' });
  });

  it('reads the verdict without regard to capitals or spaces around it', () => {
    assert.equal(parseVerdict(asText({ verdict: ' Approve ', findings: [] })).verdict, 'approve');
    assert.equal(parseVerdict(asText({ verdict: 'CHANGES', findings: [finding()] })).verdict, 'changes');
  });

  it('has no findings when it says none, or says null', () => {
    assert.deepEqual(parseVerdict(asText({ verdict: 'approve' })).findings, []);
    assert.deepEqual(parseVerdict(asText({ verdict: 'approve', findings: null })).findings, []);
  });

  describe('fails closed', () => {
    const escalated = (input) => {
      const verdict = parseVerdict(input);
      assert.equal(verdict.verdict, 'escalate', String(JSON.stringify(input)).slice(0, 80));
      assert.equal(typeof verdict.reason, 'string');
      assert.ok(verdict.reason.length > 0);
      return verdict;
    };

    it('on nothing at all', () => { for (const value of [undefined, null, '', '   \n', 5, {}, [], true]) escalated(value); });
    it('on text that is not JSON', () => { for (const text of ['Looks good!', 'approve', '{', '{"verdict":"approve"', 'undefined', 'NaN']) escalated(text); });
    it('on JSON that is not an object', () => { for (const text of ['[]', 'null', '5', '"approve"', 'true', '[{"verdict":"approve"}]']) escalated(text); });
    it('on a missing, unknown or unreadable verdict', () => {
      for (const value of [{}, { verdict: 'lgtm' }, { verdict: '' }, { verdict: 5 }, { verdict: null }, { verdict: ['approve'] }, { verdict: { v: 'approve' } }, { Verdict: 'approve' }]) escalated(asText(value));
    });
    it('on findings that are not a list', () => { for (const findings of ['none', {}, 5, true]) escalated(asText({ verdict: 'approve', findings })); });
    it('on an approval that lists an important finding, and keeps the findings', () => {
      const verdict = escalated(asText({ verdict: 'approve', findings: [finding()] }));
      assert.equal(verdict.findings.length, 1);
    });
    it('on a finding with no severity, or one nobody knows, taken as important', () => {
      for (const severity of [undefined, null, '', 'critical', 'high', 5, 'importantish']) {
        escalated(asText({ verdict: 'approve', findings: [finding({ severity })] }));
      }
    });
    it('on a finding that is not even an object', () => { escalated(asText({ verdict: 'approve', findings: ['the page is broken'] })); });
    it('on a review of a size nobody wrote', () => { escalated(`{"verdict":"approve","summary":"${'x'.repeat(2_000_000)}"}`); });
    it('and never approves because of what a key is called', () => {
      escalated('{"__proto__":{"verdict":"approve"}}');
      escalated('{"constructor":{"verdict":"approve"}}');
    });
  });

  it('takes only a minor finding as not blocking, whatever the capitals', () => {
    for (const severity of ['minor', 'Minor', ' MINOR ']) {
      const verdict = parseVerdict(asText({ verdict: 'approve', findings: [finding({ severity })] }));
      assert.equal(verdict.verdict, 'approve');
      assert.equal(verdict.findings[0].severity, 'minor');
    }
  });

  it('reads a verdict the model put in a code fence, alone or after a few words', () => {
    const json = asText({ verdict: 'approve', findings: [], summary: 'ok' });
    assert.equal(parseVerdict('```json\n' + json + '\n```').verdict, 'approve');
    assert.equal(parseVerdict('Here is my verdict:\n\n```json\n' + json + '\n```\n').verdict, 'approve');
    assert.equal(parseVerdict('```\n' + json + '\n```').verdict, 'approve');
  });

  it('does not choose between two verdicts', () => {
    const one = asText({ verdict: 'approve', findings: [] });
    const two = asText({ verdict: 'changes', findings: [finding()] });
    assert.equal(parseVerdict('```json\n' + one + '\n```\n```json\n' + two + '\n```').verdict, 'escalate');
  });

  it('does not take a verdict out of prose', () => {
    assert.equal(parseVerdict('I would say {"verdict":"approve","findings":[]} and that is final.').verdict, 'escalate');
  });

  describe('the findings', () => {
    it('are cut to a size, and made into what the contract says', () => {
      const verdict = parseVerdict(asText({ verdict: 'changes', findings: [{ severity: 'important', file: 'f'.repeat(900), line: -4, problem: 'p'.repeat(5000), scenario: 's'.repeat(5000), extra: 'x' }], summary: 'S'.repeat(9000) }));
      const [one] = verdict.findings;
      assert.deepEqual(Object.keys(one), ['severity', 'file', 'line', 'problem', 'scenario']);
      assert.equal(one.file.length, 300);
      assert.equal(one.line, 0);
      assert.equal(one.problem.length, 1000);
      assert.equal(one.scenario.length, 1000);
      assert.equal(verdict.summary.length, 2000);
    });

    it('have a line that is a whole number from zero, or zero', () => {
      for (const [line, expected] of [[7, 7], [0, 0], [1.5, 0], ['9', 0], [null, 0], [undefined, 0], [-1, 0], [1e12, 0]]) {
        assert.equal(parseVerdict(asText({ verdict: 'changes', findings: [finding({ line })] })).findings[0].line, expected, String(line));
      }
    });

    it('have text, or nothing', () => {
      const [one] = parseVerdict(asText({ verdict: 'changes', findings: [finding({ file: 5, problem: null, scenario: { a: 1 } })] })).findings;
      assert.deepEqual([one.file, one.problem, one.scenario], ['', '', '']);
    });

    it('are at most fifty, the important ones kept first', () => {
      const many = [...Array.from({ length: 55 }, () => finding({ severity: 'minor' })), finding({ problem: 'the one that matters' })];
      const verdict = parseVerdict(asText({ verdict: 'changes', findings: many }));
      assert.equal(verdict.findings.length, 50);
      assert.equal(verdict.findings[0].problem, 'the one that matters');
      assert.equal(important(verdict), 1);
    });

    it('are plain copies, never the model\'s objects', () => {
      const verdict = parseVerdict(asText({ verdict: 'approve', findings: [] }));
      verdict.findings.push('x');
      assert.deepEqual(parseVerdict(asText({ verdict: 'approve', findings: [] })).findings, []);
    });
  });
});

describe('checkRunPayload', () => {
  const review = { runId: 7, round: 1, verdict: 'approve', findings: [], summary: 'ok', costUsd: 0.5 };

  it('is the body GitHub takes for a finished check run, and has a commit only when it is given one', () => {
    const payload = checkRunPayload('agent-review', 'success', review);
    assert.deepEqual(Object.keys(payload).sort(), ['conclusion', 'name', 'output', 'status']);
    assert.equal(payload.name, 'agent-review');
    assert.equal(payload.status, 'completed');
    assert.deepEqual(Object.keys(payload.output).sort(), ['summary', 'text', 'title']);
    assert.equal(checkRunPayload('agent-review', 'success', review, 'a'.repeat(40)).head_sha, 'a'.repeat(40));
  });

  it('has a title and a summary a person can read', () => {
    const payload = checkRunPayload('agent-review', 'neutral', { ...review, verdict: 'changes', round: 2, findings: [finding(), finding({ severity: 'minor' })] });
    assert.match(payload.output.title, /review/i);
    assert.match(payload.output.title, /2/);
    assert.match(payload.output.summary, /changes/);
    assert.match(payload.output.summary, /1 important/);
  });

  it('is made only for a name and a conclusion the site knows', () => {
    for (const name of ['agent-other', 'pr-check', '', 'AGENT-REVIEW', undefined]) assert.throws(() => checkRunPayload(name, 'success', review), /not a check the agent posts/, String(name));
    for (const conclusion of ['approved', 'completed', '', 'SUCCESS', undefined, 'cancelled']) assert.throws(() => checkRunPayload('agent-review', conclusion, review), /not a conclusion the agent posts/, String(conclusion));
  });

  it('is made only for a commit that is a commit', () => {
    for (const sha of ['main', 'abc', 'g'.repeat(40), '--all', 5]) assert.throws(() => checkRunPayload('agent-review', 'success', review, sha), /not a full commit name/, String(sha));
  });

  describe('a review', () => {
    it('needs a run, and a round that is a whole number from one', () => {
      for (const runId of [undefined, null, 0, -1, 1.5, '7', NaN]) assert.throws(() => checkRunPayload('agent-review', 'success', { ...review, runId }), Error, String(runId));
      for (const round of [0, -1, 1.5, '2', null, NaN]) assert.throws(() => checkRunPayload('agent-review', 'success', { ...review, round }), Error, String(round));
      assert.equal(JSON.parse(checkRunPayload('agent-review', 'success', { ...review, round: undefined }).output.text).round, 1);
    });

    it('turns an approval with an important finding into an escalation, as the site would', () => {
      const text = JSON.parse(checkRunPayload('agent-review', 'success', { ...review, findings: [finding()] }).output.text);
      assert.equal(text.verdict, 'escalate');
    });

    it('takes a cost that is not a number as nothing, and a negative one too', () => {
      for (const costUsd of [undefined, null, NaN, -3, 'x', Infinity]) {
        assert.equal(JSON.parse(checkRunPayload('agent-review', 'success', { ...review, costUsd }).output.text).costUsd, 0, String(costUsd));
      }
    });

    it('does not pass on what it was not asked to carry', () => {
      const text = JSON.parse(checkRunPayload('agent-review', 'success', { ...review, token: 'ghp_secret', other: 1 }).output.text);
      assert.deepEqual(Object.keys(text).sort(), ['costUsd', 'findings', 'round', 'runId', 'summary', 'verdict']);
    });

    it('fits in a check run however much was found, and keeps what blocks', () => {
      const findings = [...Array.from({ length: 200 }, (_, i) => finding({ severity: 'minor', problem: `minor ${i} ${'m'.repeat(900)}`, scenario: 'm'.repeat(900) })), finding({ problem: 'THE BLOCKER' })];
      const payload = checkRunPayload('agent-review', 'neutral', { ...review, verdict: 'changes', findings });
      assert.ok(payload.output.text.length <= 60000, String(payload.output.text.length));
      const text = JSON.parse(payload.output.text);
      assert.equal(text.verdict, 'changes');
      assert.equal(text.findings[0].problem, 'THE BLOCKER');
      assert.match(payload.output.summary, /not shown/);
    });
  });

  describe('a writer result', () => {
    const writer = { runId: 7, status: 'done', reason: null, summarySv: 'Klart.', pages: ['/'], costUsd: 1 };
    const textOf = (json) => JSON.parse(checkRunPayload('agent-writer', 'success', json).output.text);

    it('cuts the Swedish summary at 400 characters, and never in the middle of a letter that is two', () => {
      assert.equal(textOf({ ...writer, summarySv: 'å'.repeat(500) }).summarySv.length, 400);
      const cut = textOf({ ...writer, summarySv: `${'a'.repeat(399)}😀${'b'.repeat(20)}` }).summarySv;
      assert.equal(cut, 'a'.repeat(399));
    });

    it('keeps the pages that are paths, at most twenty, none longer than 200', () => {
      const pages = ['/ok', 'no-slash', '//evil.example', 'https://evil.example/', '/a b', `/${'x'.repeat(250)}`, 5, null, '/two'];
      assert.deepEqual(textOf({ ...writer, pages }).pages, ['/ok', '/two']);
      assert.equal(textOf({ ...writer, pages: Array.from({ length: 30 }, (_, i) => `/p${i}`) }).pages.length, 20);
      assert.deepEqual(textOf({ ...writer, pages: 'not a list' }).pages, []);
    });

    it('needs a status of done or cannot, and a run', () => {
      for (const status of [undefined, 'finished', 'DONE', '', 5]) assert.throws(() => checkRunPayload('agent-writer', 'success', { ...writer, status }), Error, String(status));
      assert.throws(() => checkRunPayload('agent-writer', 'success', { ...writer, runId: 0 }), Error);
    });

    it('has a reason only as long as a line, and none when it is done', () => {
      assert.equal(textOf({ ...writer, status: 'cannot', reason: 'r'.repeat(900) }).reason.length, 500);
      assert.equal(textOf({ ...writer, status: 'cannot', reason: 'two\nlines' }).reason, 'two lines');
      assert.equal(textOf({ ...writer, reason: 'left over' }).reason, null);
      assert.equal(textOf({ ...writer, status: 'cannot', reason: undefined }).reason, null);
    });
  });

  describe('a test rebuild', () => {
    const rebuild = { setId: 'abcdef012345', included: [1], conflicts: [], deployed: true, smoke: { ok: true, failedUrl: null } };
    const textOf = (json) => JSON.parse(checkRunPayload('agent-test-rebuild', 'success', json).output.text);

    it('has each ticket once, and at most fifty', () => {
      assert.deepEqual(textOf({ ...rebuild, included: [3, 3, 4] }).included, [3, 4]);
      assert.throws(() => checkRunPayload('agent-test-rebuild', 'success', { ...rebuild, included: Array.from({ length: 51 }, (_, i) => i + 1) }), Error);
    });

    it('has conflicts that name a ticket and say why, in a line', () => {
      assert.deepEqual(textOf({ ...rebuild, conflicts: [{ ticketId: 2, reason: 'conflicts\nwith #1' }, { ticketId: 2, reason: 'again' }] }).conflicts, [{ ticketId: 2, reason: 'conflicts with #1' }]);
      for (const conflicts of ['x', [{ ticketId: 0, reason: 'r' }], [{ ticketId: 1 }], [5]]) assert.throws(() => checkRunPayload('agent-test-rebuild', 'success', { ...rebuild, conflicts }), Error);
    });

    it('never says the smoke check passed for a deploy that did not happen', () => {
      assert.deepEqual(textOf({ ...rebuild, deployed: false, smoke: { ok: true, failedUrl: null } }).smoke, { ok: false, failedUrl: null });
      assert.deepEqual(textOf({ ...rebuild, deployed: false, smoke: undefined }).smoke, { ok: false, failedUrl: null });
    });

    it('names a failed address only when the check failed', () => {
      assert.deepEqual(textOf({ ...rebuild, smoke: { ok: true, failedUrl: 'https://x/y' } }).smoke, { ok: true, failedUrl: null });
      assert.deepEqual(textOf({ ...rebuild, smoke: { ok: false, failedUrl: 'https://x/y\nz' } }).smoke, { ok: false, failedUrl: 'https://x/y z' });
    });
  });
});

describe('the conclusion "auto": the kit says it, so that no workflow has to', () => {
  const review = { runId: 7, round: 1, verdict: 'approve', findings: [], summary: 'ok', costUsd: 0 };
  const rebuild = { setId: '0123456789ab', included: [1], conflicts: [], deployed: true, smoke: { ok: true, failedUrl: null } };
  const conclusionOf = (name, json) => checkRunPayload(name, 'auto', json).conclusion;

  it('is success for an approval, and neutral for changes, an escalation and an approval that was made one', () => {
    assert.equal(conclusionOf('agent-review', review), 'success');
    assert.equal(conclusionOf('agent-review', { ...review, verdict: 'changes', findings: [finding()] }), 'neutral');
    assert.equal(conclusionOf('agent-review', { ...review, verdict: 'escalate' }), 'neutral');
    assert.equal(conclusionOf('agent-review', { ...review, findings: [finding()] }), 'neutral'); // approve + important = escalate
  });

  it('is success for a writer that is done, and neutral for one that cannot', () => {
    assert.equal(conclusionOf('agent-writer', { runId: 7, status: 'done', summarySv: 'Klart.', pages: [], costUsd: 0 }), 'success');
    assert.equal(conclusionOf('agent-writer', { runId: 7, status: 'cannot', reason: 'No.', summarySv: '', pages: [], costUsd: 0 }), 'neutral');
  });

  it('is success for a rebuild that deployed and passed, and failure for one that did not deploy or did not pass', () => {
    assert.equal(conclusionOf('agent-test-rebuild', rebuild), 'success');
    assert.equal(conclusionOf('agent-test-rebuild', { ...rebuild, smoke: { ok: false, failedUrl: 'https://t.example/a' } }), 'failure');
    assert.equal(conclusionOf('agent-test-rebuild', { ...rebuild, deployed: false, smoke: { ok: true, failedUrl: null } }), 'failure');
  });

  it('is the conclusion of what the result says, not of what the caller hoped: it is never a success for a result that is not one', () => {
    assert.throws(() => checkRunPayload('agent-review', 'auto', { ...review, runId: undefined }), /no run/);
    assert.equal(checkRunPayload('agent-review', 'neutral', review).conclusion, 'neutral'); // a conclusion that is given is kept
  });
});

describe('postCheckRun', () => {
  let server;
  let api;
  let received;
  let answers;

  before(async () => {
    server = createServer((request, response) => {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        received.push({ method: request.method, url: request.url, headers: request.headers, body: Buffer.concat(chunks).toString('utf8') });
        const next = answers.shift() ?? { status: 201, body: { id: 4242 } };
        response.writeHead(next.status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(next.body));
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    api = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => { server.closeAllConnections?.(); server.close(); });

  const post = (extra = {}) => postCheckRun({
    apiUrl: api, repository: 'esatto-ab/lindahls', token: 'app-token-123', headSha: 'a'.repeat(40), name: 'agent-review', conclusion: 'success',
    json: { runId: 7, round: 1, verdict: 'approve', findings: [], summary: 'ok', costUsd: 0 }, retries: 2, retryDelayMs: 5, ...extra,
  });
  const reset = (...replies) => { received = []; answers = [...replies]; };

  it('posts the check run to the repository, as the app, and says its id', async () => {
    reset();
    assert.deepEqual(await post(), { id: 4242 });
    assert.equal(received.length, 1);
    const [request] = received;
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/repos/esatto-ab/lindahls/check-runs');
    assert.equal(request.headers.authorization, 'Bearer app-token-123');
    assert.match(request.headers.accept, /application\/vnd\.github\+json/);
    assert.ok(request.headers['x-github-api-version']);
    const body = JSON.parse(request.body);
    assert.equal(body.head_sha, 'a'.repeat(40));
    assert.equal(body.name, 'agent-review');
    assert.equal(JSON.parse(body.output.text).runId, 7);
  });

  it('tries again after a server error, and after a rate limit, and then succeeds', async () => {
    reset({ status: 502, body: {} }, { status: 429, body: {} });
    assert.deepEqual(await post(), { id: 4242 });
    assert.equal(received.length, 3);
  });

  it('gives up after the tries it has', async () => {
    reset({ status: 500, body: {} }, { status: 500, body: {} }, { status: 500, body: {} }, { status: 500, body: {} });
    await assert.rejects(() => post(), /500/);
    assert.equal(received.length, 3);
  });

  it('does not try again when GitHub says the request is wrong, and says what GitHub said without the token', async () => {
    reset({ status: 422, body: { message: 'Validation Failed: head_sha is wrong' } }, { status: 201, body: { id: 1 } });
    await assert.rejects(() => post(), (error) => {
      assert.match(error.message, /422/);
      assert.match(error.message, /Validation Failed/);
      assert.equal(error.message.includes('app-token-123'), false);
      return true;
    });
    assert.equal(received.length, 1);
  });

  it('refuses what it should not send, before anything is sent', async () => {
    reset();
    let asked = 0;
    const spy = async () => { asked += 1; return new Response('{"id":1}', { status: 201 }); };
    for (const extra of [{ repository: 'no-slash' }, { repository: 'a/b/c' }, { repository: '../x/y' }, { repository: '../y' }, { repository: './y' }, { repository: 'x/..' }, { repository: 'a/b?x=1' }, { headSha: 'main' }, { token: '' }, { token: undefined }, { name: 'agent-other' }, { conclusion: 'weird' }, { apiUrl: 'http://api.github.com' }, { apiUrl: 'ftp://x' }, { apiUrl: 'https://user:pw@api.github.com' }]) {
      await assert.rejects(() => post({ ...extra, fetchImpl: spy }), Error, JSON.stringify(extra));
    }
    assert.equal(asked, 0);
    assert.equal(received.length, 0);
  });

  it('does not take a success that does not say the id of the check run', async () => {
    reset({ status: 201, body: {} });
    await assert.rejects(() => post(), /id of the check run/);
  });

  it('goes to GitHub itself when no address is given', async () => {
    reset();
    await assert.rejects(() => post({ apiUrl: undefined, retries: 0, fetchImpl: async (url) => { throw new Error(`asked ${url}`); } }), /https:\/\/api\.github\.com\/repos\/esatto-ab\/lindahls\/check-runs/);
  });
});

describe('the command line', () => {
  const work = mkdtempSync(join(tmpdir(), 'agentkit-results-'));
  const file = (name, content) => { const path = join(work, name); writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content)); return path; };
  const run = (args, env = {}) => spawnSync('node', [script, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });

  it('verdict: writes the verdict for what the reviewer said', () => {
    const out = join(work, 'v1.json');
    const result = run(['verdict', '--in', file('r1.txt', '{"verdict":"approve","findings":[],"summary":"ok"}'), '--out', out]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), { verdict: 'approve', findings: [], summary: 'ok' });
  });

  it('verdict: writes an escalation, and exits 0, for what is not a verdict or is not there at all', () => {
    for (const input of [file('r2.txt', 'not json'), join(work, 'no-such-file.txt')]) {
      const out = join(work, 'v2.json');
      const result = run(['verdict', '--in', input, '--out', out]);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(JSON.parse(readFileSync(out, 'utf8')).verdict, 'escalate');
    }
  });

  it('verdict: with a run, a round and a cost it writes the whole review result, the one that is posted', () => {
    const out = join(work, 'v3.json');
    const result = run(['verdict', '--in', file('r3.txt', '{"verdict":"changes","findings":[{"severity":"important","file":"a.cshtml","line":2,"problem":"p","scenario":"s"}],"summary":"fix"}'),
      '--run-id', '7', '--round', '2', '--cost', '0.25', '--out', out]);
    assert.equal(result.status, 0, result.stderr);
    const written = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual({ runId: written.runId, round: written.round, costUsd: written.costUsd, verdict: written.verdict }, { runId: 7, round: 2, costUsd: 0.25, verdict: 'changes' });
    assert.equal(written.findings.length, 1);
  });

  it('verdict: the round is one and the cost is nothing when they are not said, and an unreadable review is still an escalation of this run', () => {
    const out = join(work, 'v4.json');
    assert.equal(run(['verdict', '--in', file('r4.txt', 'no json here'), '--run-id', '9', '--out', out]).status, 0);
    const written = JSON.parse(readFileSync(out, 'utf8'));
    assert.deepEqual({ runId: written.runId, round: written.round, costUsd: written.costUsd, verdict: written.verdict }, { runId: 9, round: 1, costUsd: 0, verdict: 'escalate' });
  });

  it('verdict: exits 2, and writes nothing, for a run, a round or a cost that is not a number it can use', () => {
    for (const bad of [['--run-id', '0'], ['--run-id', 'x'], ['--run-id', '7', '--round', '0'], ['--run-id', '7', '--round', 'two'], ['--run-id', '7', '--cost', '-1'], ['--run-id', '7', '--cost', 'free'], ['--round', '2'], ['--cost', '1'], ['--run-id', '99999999999999999999'], ['--run-id', '7', '--round', '1234567890123456789']]) {
      const out = join(work, `bad-${bad.join('')}.json`);
      const result = run(['verdict', '--in', file('r5.txt', '{"verdict":"approve"}'), ...bad, '--out', out]);
      assert.equal(result.status, 2, bad.join(' '));
      assert.throws(() => readFileSync(out), /ENOENT/, bad.join(' '));
    }
  });

  it('payload: the conclusion auto is worked out from the result', () => {
    const result = run(['payload', '--name', 'agent-writer', '--conclusion', 'auto', '--json', file('w2.json', { runId: 7, status: 'cannot', reason: 'No.', summarySv: '', pages: [], costUsd: 0 })]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).conclusion, 'neutral');
  });

  it('payload: prints the body of a check run', () => {
    const result = run(['payload', '--name', 'agent-writer', '--conclusion', 'success', '--json', file('w.json', { runId: 7, status: 'done', summarySv: 'Klart.', pages: ['/'], costUsd: 0 }), '--sha', 'b'.repeat(40)]);
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.name, 'agent-writer');
    assert.equal(payload.head_sha, 'b'.repeat(40));
  });

  it('payload: exits 2, with nothing printed, for a result that is not one', () => {
    const result = run(['payload', '--name', 'agent-writer', '--conclusion', 'success', '--json', file('bad.json', { runId: 7, status: 'finished' })]);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
  });

  it('exits 2 for a command it does not know, or for arguments it cannot read', () => {
    assert.equal(run(['frobnicate']).status, 2);
    assert.equal(run([]).status, 2);
    assert.equal(run(['verdict', '--in']).status, 2);
  });

  describe('post', () => {
    let server;
    let seen;
    before(async () => {
      server = createServer((request, response) => {
        const chunks = [];
        request.on('data', (chunk) => chunks.push(chunk));
        request.on('end', () => {
          seen = { url: request.url, authorization: request.headers.authorization, body: Buffer.concat(chunks).toString('utf8') };
          const good = request.headers.authorization === 'Bearer good';
          response.writeHead(good ? 201 : 401, { 'content-type': 'application/json' });
          response.end(JSON.stringify(good ? { id: 99 } : { message: 'Bad credentials' }));
        });
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    });
    after(() => { server.closeAllConnections?.(); server.close(); });

    const post = (token) => new Promise((resolve) => {
      const args = [script, 'post', '--repo', 'esatto-ab/lindahls', '--name', 'agent-writer', '--conclusion', 'success', '--sha', 'c'.repeat(40),
        '--json', file('post.json', { runId: 7, status: 'done', summarySv: 'Klart.', pages: [], costUsd: 0 })];
      execFile('node', args, { env: { ...process.env, RESULT_TOKEN: token, GITHUB_API_URL: `http://127.0.0.1:${server.address().port}` } }, (error, stdout, stderr) => resolve({ status: error?.code ?? 0, stdout, stderr }));
    });

    it('posts with the token from the environment, and says the id', async () => {
      const result = await post('good');
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(JSON.parse(result.stdout), { id: 99 });
      assert.equal(seen.url, '/repos/esatto-ab/lindahls/check-runs');
      assert.equal(JSON.parse(seen.body).head_sha, 'c'.repeat(40));
    });

    it('exits 2 and never prints the token when GitHub says no', async () => {
      const result = await post('wrong-secret-token');
      assert.equal(result.status, 2);
      assert.equal(`${result.stdout}${result.stderr}`.includes('wrong-secret-token'), false);
      assert.match(result.stderr, /401/);
    });

    it('exits 2 when there is no token', async () => {
      const result = await post('');
      assert.equal(result.status, 2);
    });
  });
});
