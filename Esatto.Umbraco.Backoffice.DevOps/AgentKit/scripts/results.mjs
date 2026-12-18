// The results of the agent loop (contract C3): what a reviewer's answer is made into, what a check run carries, and how it is posted.
//
// The site reads these as check runs made by the GitHub App, and trusts nothing it reads: a result that is missing, late or unreadable
// counts as no result, never as an approval. This side holds to the same rule from the other end: a review that cannot be read is an
// escalation, and a result that is not the contract is not posted at all. The package's C# parser (AgentResults.cs) is tested on the same
// examples (AgentKit/results.examples.json), so the two agree.
//
// Node 24, no packages.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CHECK_NAMES = Object.freeze(['agent-writer', 'agent-review', 'agent-test-rebuild']);
export const CONCLUSIONS = Object.freeze(['success', 'failure', 'neutral']);

const VERDICTS = ['approve', 'changes', 'escalate'];
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const SET_ID = /^[0-9a-f]{12}$/;

const MAX_MODEL_TEXT = 1_000_000;
const MAX_FINDINGS = 50;
const MAX_CHANGES = 50;
const MAX_PAGES = 20;
const FILE_MAX = 300;
const PROBLEM_MAX = 1000;
const SCENARIO_MAX = 1000;
const SUMMARY_MAX = 2000;
const WRITER_SUMMARY_MAX = 400;
const REASON_MAX = 500;
const CONFLICT_REASON_MAX = 200;
const FAILED_URL_MAX = 300;
const PAGE_MAX = 200;
const CHECK_TEXT_LIMIT = 60000; // GitHub takes 65535 characters in output.text
const CHECK_SUMMARY_LIMIT = 1000;

// ---------------------------------------------------------------- small helpers

// Never cut between the two halves of a letter that is two characters long.
function cut(text, max) {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

const oneLine = (text, max) => cut(String(text).replace(/\s+/g, ' ').trim(), max);
const textOr = (value) => (typeof value === 'string' ? value : '');
const isId = (value) => Number.isSafeInteger(value) && value > 0;
const cost = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
const isPath = (page) => typeof page === 'string' && page.length > 0 && page.length <= PAGE_MAX
  && page.startsWith('/') && !page.startsWith('//') && !/[\s\u0000-\u001f\u007f\\]/.test(page);

function required(condition, message) {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------- a review

function findingOf(entry) {
  const object = entry !== null && typeof entry === 'object' && !Array.isArray(entry) ? entry : null;
  // Only "minor" does not block. A finding with no severity, or one nobody knows, is important: the site reads it the same way.
  const severity = typeof object?.severity === 'string' && object.severity.trim().toLowerCase() === 'minor' ? 'minor' : 'important';
  const line = object?.line;
  return {
    severity,
    file: cut(textOr(object?.file), FILE_MAX),
    line: Number.isSafeInteger(line) && line >= 0 && line <= 10_000_000 ? line : 0,
    problem: cut(object ? textOr(object.problem) : textOr(entry), PROBLEM_MAX),
    scenario: cut(textOr(object?.scenario), SCENARIO_MAX),
  };
}

/** The verdict, findings and summary of a review, cleaned. Returns null when there is no usable verdict; throws nothing. */
function reviewOf(object) {
  const given = typeof object.verdict === 'string' ? object.verdict.trim().toLowerCase() : null;
  if (!VERDICTS.includes(given)) return { problem: 'The review has no usable verdict.' };

  const raw = object.findings === undefined || object.findings === null ? [] : object.findings;
  if (!Array.isArray(raw)) return { problem: 'The findings are not a list.' };

  const all = raw.map(findingOf);
  const blocking = all.filter((finding) => finding.severity === 'important').length;
  const findings = [...all.filter((f) => f.severity === 'important'), ...all.filter((f) => f.severity === 'minor')].slice(0, MAX_FINDINGS);
  const summary = cut(textOr(object.summary).trim(), SUMMARY_MAX);

  if (given === 'approve' && blocking > 0) {
    return { verdict: 'escalate', findings, summary, reason: 'The review approves but lists an important finding.' };
  }
  return { verdict: given, findings, summary };
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    // A model often wraps JSON in a code fence. One fence is read; two are not chosen between.
    const fences = [...text.matchAll(/```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n?```/gi)];
    if (fences.length !== 1) return undefined;
    try {
      return JSON.parse(fences[0][1]);
    } catch {
      return undefined;
    }
  }
}

/**
 * What a reviewer said, made into `{ verdict, findings, summary }`. Fails closed: anything that cannot be read as a review, and an approval
 * that lists an important finding, is `{ verdict: 'escalate', reason }`. Only the parts the contract names are kept.
 */
export function parseVerdict(text) {
  const escalate = (reason) => ({ verdict: 'escalate', findings: [], summary: '', reason });

  if (typeof text !== 'string' || text.trim() === '') return escalate('The review is empty.');
  if (text.length > MAX_MODEL_TEXT) return escalate('The review is too long to read.');

  const parsed = readJson(text.trim());
  if (parsed === undefined) return escalate('The review is not JSON.');
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return escalate('The review is not a JSON object.');

  const review = reviewOf(parsed);
  return review.problem ? escalate(review.problem) : review;
}

// ---------------------------------------------------------------- what each check run carries

function normalizeReview(json) {
  required(json !== null && typeof json === 'object', 'The review result is not an object.');
  required(isId(json.runId), 'The review result has no run.');
  const round = json.round === undefined ? 1 : json.round;
  required(Number.isSafeInteger(round) && round >= 1, 'The round of the review is not a whole number from one.');
  if (json.findings !== undefined && json.findings !== null) required(Array.isArray(json.findings), 'The findings are not a list.');

  const review = reviewOf(json);
  required(!review.problem, review.problem);

  const result = { runId: json.runId, verdict: review.verdict, round, findings: review.findings, summary: review.summary, costUsd: cost(json.costUsd) };
  const reason = review.reason ?? (typeof json.reason === 'string' && json.reason.trim() ? oneLine(json.reason, CONFLICT_REASON_MAX) : null);
  if (reason) result.reason = reason;
  return result;
}

function normalizeWriter(json) {
  required(json !== null && typeof json === 'object', 'The writer result is not an object.');
  required(isId(json.runId), 'The writer result has no run.');
  required(json.status === 'done' || json.status === 'cannot', 'The status of the writer is neither done nor cannot.');

  const reason = json.status === 'cannot' && typeof json.reason === 'string' && json.reason.trim() ? oneLine(json.reason, REASON_MAX) : null;
  const pages = Array.isArray(json.pages) ? json.pages.filter(isPath).slice(0, MAX_PAGES) : [];
  return { runId: json.runId, status: json.status, reason, summarySv: cut(textOr(json.summarySv).trim(), WRITER_SUMMARY_MAX), pages, costUsd: cost(json.costUsd) };
}

function normalizeTestRebuild(json) {
  required(json !== null && typeof json === 'object', 'The rebuild result is not an object.');
  required(typeof json.setId === 'string' && SET_ID.test(json.setId), 'The set id is not twelve lowercase hex characters.');
  required(typeof json.deployed === 'boolean', 'Whether Test was deployed is not a yes or a no.');
  required(Array.isArray(json.included) && json.included.every(isId), 'The included changes are not a list of tickets.');

  const included = [...new Set(json.included)];
  required(included.length <= MAX_CHANGES, `There are more than ${MAX_CHANGES} changes.`);

  const given = json.conflicts === undefined || json.conflicts === null ? [] : json.conflicts;
  required(Array.isArray(given), 'The conflicts are not a list.');
  const conflicts = [];
  for (const conflict of given) {
    required(conflict !== null && typeof conflict === 'object' && isId(conflict.ticketId) && typeof conflict.reason === 'string', 'A conflict does not name a ticket and a reason.');
    if (!conflicts.some((known) => known.ticketId === conflict.ticketId)) conflicts.push({ ticketId: conflict.ticketId, reason: oneLine(conflict.reason, CONFLICT_REASON_MAX) });
  }
  required(conflicts.length <= MAX_CHANGES, `There are more than ${MAX_CHANGES} conflicts.`);

  // A deploy that did not happen never passed a smoke check, whatever it says. One that did has to say how the check went.
  let smoke = { ok: false, failedUrl: null };
  if (json.deployed) {
    required(json.smoke !== null && typeof json.smoke === 'object' && typeof json.smoke.ok === 'boolean', 'The deploy happened but the smoke check is not told.');
    const failedUrl = !json.smoke.ok && typeof json.smoke.failedUrl === 'string' ? oneLine(json.smoke.failedUrl, FAILED_URL_MAX) || null : null;
    smoke = { ok: json.smoke.ok, failedUrl };
  }

  return { setId: json.setId, included, conflicts, deployed: json.deployed, smoke };
}

const NORMALIZERS = { 'agent-review': normalizeReview, 'agent-writer': normalizeWriter, 'agent-test-rebuild': normalizeTestRebuild };

/** The conclusion the kit gives a result when it is asked to work it out: success is an approval, a change that is done, a Test that deployed and passed. */
const AUTO = 'auto';
function conclusionOf(name, result) {
  if (name === 'agent-review') return result.verdict === 'approve' ? 'success' : 'neutral';
  if (name === 'agent-writer') return result.status === 'done' ? 'success' : 'neutral';
  return result.smoke.ok ? 'success' : 'failure'; // smoke.ok is never true for a Test that was not deployed (normalizeTestRebuild)
}

function describe(name, result, notShown) {
  if (name === 'agent-review') {
    const blocking = result.findings.filter((finding) => finding.severity === 'important').length;
    const minor = result.findings.length - blocking;
    return {
      title: `Review, round ${result.round}`,
      summary: `Verdict: ${result.verdict}. ${blocking} important finding(s), ${minor} minor.${notShown ? ` ${notShown} finding(s) not shown.` : ''}${result.reason ? ` ${result.reason}` : ''}`,
    };
  }
  if (name === 'agent-writer') {
    return { title: 'Writer result', summary: `Status: ${result.status}.${result.reason ? ` ${result.reason}` : ''} ${result.pages.length} page(s) to look at.` };
  }
  const smoke = result.smoke.ok ? 'passed' : result.deployed ? `failed${result.smoke.failedUrl ? ` at ${result.smoke.failedUrl}` : ''}` : 'not run';
  return {
    title: `Test rebuild ${result.setId}`,
    summary: `Deployed: ${result.deployed ? 'yes' : 'no'}. Smoke check ${smoke}. Included: ${result.included.length}, left out: ${result.conflicts.length}.`,
  };
}

/**
 * The body GitHub takes for a finished check run of the agent. `json` is checked and cleaned to the contract; a result that is not one throws,
 * so that nothing but a contract result is ever posted. `headSha` goes in as `head_sha` when it is given.
 */
export function checkRunPayload(name, conclusion, json, headSha) {
  required(CHECK_NAMES.includes(name), `${String(name)} is not a check the agent posts.`);
  required(conclusion === AUTO || CONCLUSIONS.includes(conclusion), `${String(conclusion)} is not a conclusion the agent posts.`);
  if (headSha !== undefined) required(typeof headSha === 'string' && SHA.test(headSha), 'The commit is not a full commit name.');

  const result = NORMALIZERS[name](json);

  // The text of a check run is limited. A review with a great many findings is shown with the first of them (the blocking ones come first).
  let shown = result;
  let text = JSON.stringify(shown);
  const total = result.findings?.length ?? 0;
  while (text.length > CHECK_TEXT_LIMIT && shown.findings?.length > 0) {
    shown = { ...shown, findings: shown.findings.slice(0, Math.floor(shown.findings.length / 2)) };
    text = JSON.stringify(shown);
  }

  const { title, summary } = describe(name, result, total - (shown.findings?.length ?? 0));
  return {
    name,
    ...(headSha === undefined ? {} : { head_sha: headSha }),
    status: 'completed',
    conclusion: conclusion === AUTO ? conclusionOf(name, result) : conclusion,
    output: { title, summary: cut(summary, CHECK_SUMMARY_LIMIT), text },
  };
}

// ---------------------------------------------------------------- posting

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const REPOSITORY = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

function apiBase(apiUrl) {
  let url;
  try {
    url = new URL(apiUrl);
  } catch {
    throw new Error('The address of the GitHub API is not an address.');
  }
  const safe = url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname));
  required(safe, 'The GitHub API is reached over https only.');
  required(!url.username && !url.password, 'The address of the GitHub API must not carry a user name or a password.');
  return url.origin + url.pathname.replace(/\/+$/, '');
}

/**
 * Posts one check run to GitHub as whoever owns `token` (the App, for the site to trust it). Tries again on a server error, a rate limit
 * or a network error; a refusal is final. Returns `{ id }`. What it throws never contains the token.
 */
export async function postCheckRun({
  apiUrl = 'https://api.github.com', repository, token, headSha, name, conclusion, json, retries = 2, retryDelayMs = 2000, fetchImpl = globalThis.fetch,
}) {
  required(typeof repository === 'string' && REPOSITORY.test(repository) && repository.split('/').every((part) => part !== '.' && part !== '..'), 'The repository is not owner/name.');
  required(typeof headSha === 'string' && SHA.test(headSha), 'The commit is not a full commit name.');
  required(typeof token === 'string' && token.length > 0, 'There is no token to post with.');
  const base = apiBase(apiUrl);
  const body = JSON.stringify(checkRunPayload(name, conclusion, json, headSha));

  const url = `${base}/repos/${repository}/check-runs`;
  let failure;
  let created = null;
  for (let attempt = 0; attempt <= retries && created === null; attempt += 1) {
    if (attempt > 0) await sleep(retryDelayMs);
    try {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'content-type': 'application/json',
          'user-agent': 'esatto-agent-kit',
        },
        body,
        signal: AbortSignal.timeout(30000),
      });
      const text = await response.text();
      if (response.ok) {
        created = text; // made: from here on nothing is asked again, whatever the answer looks like
        break;
      }

      let said = text;
      try { said = JSON.parse(text).message ?? text; } catch { /* not JSON */ }
      failure = new Error(`GitHub answered ${response.status} for POST ${new URL(url).pathname}: ${oneLine(said, 200)}`);
      if (response.status < 500 && response.status !== 429) throw failure; // wrong, and will stay wrong
    } catch (error) {
      if (error === failure) throw error;
      failure = new Error(`Could not post to ${url}: ${oneLine(error.message, 200)}`);
    }
  }
  if (created === null) throw failure;

  let id;
  try { id = JSON.parse(created)?.id; } catch { /* not JSON */ }
  required(Number.isSafeInteger(id), 'The check run was made, but GitHub did not say the id of the check run.');
  return { id };
}

// ---------------------------------------------------------------- the command line

function optionsOf(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Cannot read the arguments at ${argv[i]}`);
    options[argv[i].slice(2)] = argv[i + 1];
  }
  return options;
}

const need = (options, name) => {
  if (!options[name]) throw new Error(`--${name} is needed`);
  return options[name];
};

const wholeFrom = (name, text, least) => {
  if (!/^\d{1,15}$/.test(text) || Number(text) < least) throw new Error(`--${name} is not a whole number from ${least}`);
  return Number(text);
};

const costFrom = (text) => {
  if (!/^\d{1,9}(\.\d{1,9})?$/.test(text)) throw new Error('--cost is not an amount of money');
  return Number(text);
};

/** The review result of a run: what the reviewer said, as a verdict, with the run, round and cost that go with it. */
function reviewResult(options, text) {
  if (options['run-id'] === undefined) {
    if (options.round !== undefined || options.cost !== undefined) throw new Error('--round and --cost go with --run-id');
    return parseVerdict(text);
  }
  const runId = wholeFrom('run-id', options['run-id'], 1);
  const round = options.round === undefined ? 1 : wholeFrom('round', options.round, 1);
  const costUsd = options.cost === undefined ? 0 : costFrom(options.cost);
  return { runId, round, costUsd, ...parseVerdict(text) };
}

/**
 * `results.mjs verdict --in review.txt [--run-id N [--round R] [--cost USD]] [--out verdict.json]`   what a reviewer said → the verdict (an escalation when it
 *     cannot be read); with --run-id, the whole review result of that run (round one and no cost when they are not said), ready to post
 * `results.mjs payload --name N --conclusion C --json result.json [--sha SHA]`   the body of the check run
 * `results.mjs post --repo owner/name --name N --conclusion C --json result.json --sha SHA`   posts it (token in RESULT_TOKEN, API in GITHUB_API_URL)
 * C is success, failure, neutral, or auto: the kit works it out from the result (see conclusionOf).
 * Exit 0, or 2 when it cannot do it; nothing is printed as a result then.
 */
export async function main(argv) {
  try {
    const [command, ...rest] = argv;
    const options = optionsOf(rest);
    let output;

    if (command === 'verdict') {
      let text = '';
      try { text = readFileSync(need(options, 'in'), 'utf8'); } catch (error) { if (!options.in) throw error; }
      output = reviewResult(options, text);
      if (options.out) { writeFileSync(options.out, JSON.stringify(output, null, 2)); return 0; }
    } else if (command === 'payload') {
      output = checkRunPayload(need(options, 'name'), need(options, 'conclusion'), JSON.parse(readFileSync(need(options, 'json'), 'utf8')), options.sha);
    } else if (command === 'post') {
      output = await postCheckRun({
        ...(process.env.GITHUB_API_URL && { apiUrl: process.env.GITHUB_API_URL }),
        repository: need(options, 'repo'),
        token: process.env.RESULT_TOKEN,
        headSha: need(options, 'sha'),
        name: need(options, 'name'),
        conclusion: need(options, 'conclusion'),
        json: JSON.parse(readFileSync(need(options, 'json'), 'utf8')),
      });
    } else {
      throw new Error('The commands are verdict, payload and post.');
    }

    console.log(JSON.stringify(output, null, 2));
    return 0;
  } catch (error) {
    console.error(`results: ${error.message}`);
    return 2;
  }
}

// Not process.exit(): fetch's sockets may still be closing, and ending the process under them crashes Node on Windows.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
