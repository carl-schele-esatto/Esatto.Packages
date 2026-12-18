import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ERROR_MARKERS, smoke } from '../smoke-check.mjs';

const script = fileURLToPath(new URL('../smoke-check.mjs', import.meta.url));

// A small site: what each path answers is set by the test, and every request is counted.
let server;
let base;
let routes;
let requests;

before(async () => {
  server = createServer((request, response) => {
    requests.push(request.url);
    const route = routes[request.url] ?? { status: 404, body: 'not here' };
    if (route.hang) return; // never answers
    const handler = typeof route === 'function' ? route : () => route;
    const answer = handler(request);
    response.writeHead(answer.status ?? 200, { 'content-type': 'text/html', ...(answer.headers ?? {}) });
    response.end(answer.body ?? '<html><body>fine</body></html>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => { server.closeAllConnections?.(); server.close(); });

const fast = { timeoutMs: 2000, retries: 0, retryDelayMs: 5 };
const reset = (table) => { routes = table; requests = []; };

describe('a site that answers', () => {
  it('is ok when every page answers 200', async () => {
    reset({ '/': {}, '/om-oss': {} });
    assert.deepEqual(await smoke({ baseUrl: base, pages: ['/', '/om-oss'], ...fast }), { ok: true, failedUrl: null });
    assert.deepEqual(requests, ['/', '/om-oss']);
  });

  it('is asked for the front page when no page is named', async () => {
    reset({ '/': {} });
    for (const pages of [undefined, null, []]) {
      requests = [];
      assert.equal((await smoke({ baseUrl: base, pages, ...fast })).ok, true);
      assert.deepEqual(requests, ['/']);
    }
  });

  it('follows a redirect to a page that answers', async () => {
    reset({ '/old': { status: 301, headers: { location: '/new' }, body: '' }, '/new': {} });
    assert.equal((await smoke({ baseUrl: base, pages: ['/old'], ...fast })).ok, true);
  });

  it('puts the base address and the page together whether or not the base ends in a slash', async () => {
    reset({ '/om-oss': {} });
    assert.equal((await smoke({ baseUrl: `${base}/`, pages: ['/om-oss'], ...fast })).ok, true);
  });

  it('keeps the path of the base: a site in a folder is looked at in its folder', async () => {
    reset({ '/sub/om-oss': {} });
    for (const baseUrl of [`${base}/sub`, `${base}/sub/`, `${base}/sub//`]) {
      requests = [];
      assert.equal((await smoke({ baseUrl, pages: ['/om-oss'], ...fast })).ok, true, baseUrl);
      assert.deepEqual(requests, ['/sub/om-oss'], baseUrl);
    }
  });

  it('asks a page that passed once, however many retries it has', async () => {
    reset({ '/': {}, '/om-oss': {} });
    assert.equal((await smoke({ baseUrl: base, pages: ['/', '/om-oss'], timeoutMs: 2000, retries: 3, retryDelayMs: 5 })).ok, true);
    assert.deepEqual(requests, ['/', '/om-oss']);
  });

  it('looks at twenty pages: that many are allowed', async () => {
    const pages = Array.from({ length: 20 }, (_, i) => `/p${i}`);
    reset(Object.fromEntries(pages.map((page) => [page, {}])));
    assert.equal((await smoke({ baseUrl: base, pages, ...fast })).ok, true);
    assert.deepEqual(requests, pages);
  });
});

describe('a page that does not', () => {
  it('fails the check and is the one named, with its whole address', async () => {
    reset({ '/': {}, '/om-oss': { status: 500, body: 'oops' }, '/kontakt': {} });
    const result = await smoke({ baseUrl: base, pages: ['/', '/om-oss', '/kontakt'], ...fast });
    assert.deepEqual(result, { ok: false, failedUrl: `${base}/om-oss` });
  });

  it('is found when it is a 404, a 503 or a redirect loop', async () => {
    reset({ '/gone': { status: 404 }, '/busy': { status: 503 }, '/loop': { status: 302, headers: { location: '/loop' }, body: '' } });
    for (const page of ['/gone', '/busy', '/loop']) {
      assert.equal((await smoke({ baseUrl: base, pages: [page], ...fast })).failedUrl, `${base}${page}`, page);
    }
  });

  it('is found when it answers with anything but a 200: a 201, a 204 and a 206 are not a page', async () => {
    reset({ '/created': { status: 201 }, '/empty': { status: 204 }, '/part': { status: 206 } });
    for (const page of ['/created', '/empty', '/part']) {
      assert.equal((await smoke({ baseUrl: base, pages: [page], ...fast })).failedUrl, `${base}${page}`, page);
    }
  });

  it('is found when it never answers', async () => {
    reset({ '/slow': { hang: true } });
    const started = Date.now();
    const result = await smoke({ baseUrl: base, pages: ['/slow'], timeoutMs: 150, retries: 0, retryDelayMs: 5 });
    assert.equal(result.ok, false);
    assert.ok(Date.now() - started < 2000);
  });

  it('is found when nothing is listening', async () => {
    const result = await smoke({ baseUrl: 'http://127.0.0.1:1', pages: ['/'], ...fast });
    assert.deepEqual(result, { ok: false, failedUrl: 'http://127.0.0.1:1/' });
  });

  it('stops at the first one: the rest are not asked', async () => {
    reset({ '/a': { status: 500 }, '/b': {} });
    await smoke({ baseUrl: base, pages: ['/a', '/b'], ...fast });
    assert.deepEqual(requests, ['/a']);
  });
});

describe('a page that says 200 and shows an error', () => {
  for (const marker of DEFAULT_ERROR_MARKERS) {
    it(`fails for: ${marker}`, async () => {
      reset({ '/': { body: `<html><h1>Oh no</h1><pre>${marker.toUpperCase()}</pre></html>` } });
      assert.deepEqual(await smoke({ baseUrl: base, pages: ['/'], ...fast }), { ok: false, failedUrl: `${base}/` });
    });
  }

  it('is found whatever the capitals, and when the marker is far down a long page', async () => {
    reset({ '/': { body: `${'<p>text</p>'.repeat(20000)}<p>An Unhandled Exception Occurred While Processing The Request.</p>` } });
    assert.equal((await smoke({ baseUrl: base, pages: ['/'], ...fast })).ok, false);
  });

  it('is told by the markers it is given, when it is given some', async () => {
    reset({ '/': { body: 'Maintenance window' } });
    assert.equal((await smoke({ baseUrl: base, pages: ['/'], errorMarkers: ['maintenance window'], ...fast })).ok, false);
    assert.equal((await smoke({ baseUrl: base, pages: ['/'], errorMarkers: [], ...fast })).ok, true);
  });

  it('is not mistaken for a page that is merely about errors in general', async () => {
    reset({ '/': { body: '<h1>Vi hjälper dig</h1><p>Fel och brister? Ring oss.</p>' } });
    assert.equal((await smoke({ baseUrl: base, pages: ['/'], ...fast })).ok, true);
  });

  it('does not read a page without end: only its first megabyte is looked at', async () => {
    reset({ '/': () => ({ body: `${'x'.repeat(1536 * 1024)}An unhandled exception occurred while processing the request` }) });
    const started = Date.now();
    assert.equal((await smoke({ baseUrl: base, pages: ['/'], ...fast })).ok, true);
    assert.ok(Date.now() - started < 5000);
  });

  it('does look at a megabyte: a marker just inside it is found', async () => {
    reset({ '/': () => ({ body: `${'x'.repeat(1000 * 1024)}An unhandled exception occurred while processing the request` }) });
    assert.equal((await smoke({ baseUrl: base, pages: ['/'], ...fast })).ok, false);
  });
});

describe('a site that is restarting', () => {
  it('passes when a page fails once and then answers, given a retry', async () => {
    let calls = 0;
    reset({ '/': () => (++calls === 1 ? { status: 503, body: 'starting' } : { status: 200 }) });
    assert.deepEqual(await smoke({ baseUrl: base, pages: ['/'], timeoutMs: 2000, retries: 1, retryDelayMs: 5 }), { ok: true, failedUrl: null });
    assert.equal(calls, 2);
  });

  it('fails when it is not given one', async () => {
    let calls = 0;
    reset({ '/': () => (++calls === 1 ? { status: 503 } : { status: 200 }) });
    assert.equal((await smoke({ baseUrl: base, pages: ['/'], ...fast })).ok, false);
    assert.equal(calls, 1);
  });

  it('gives up after the retries it has: one retry is two tries, not three', async () => {
    let calls = 0;
    reset({ '/': () => { calls += 1; return { status: 503 }; } });
    assert.equal((await smoke({ baseUrl: base, pages: ['/'], timeoutMs: 2000, retries: 1, retryDelayMs: 5 })).ok, false);
    assert.equal(calls, 2);
  });

  it('waits between the tries', async () => {
    let calls = 0;
    reset({ '/': () => (++calls === 1 ? { status: 503 } : { status: 200 }) });
    const started = Date.now();
    await smoke({ baseUrl: base, pages: ['/'], timeoutMs: 2000, retries: 1, retryDelayMs: 300 });
    assert.ok(Date.now() - started >= 290);
  });

  it('retries once after fifteen seconds when nothing else is said', async () => {
    const { DEFAULT_RETRIES, DEFAULT_RETRY_DELAY_MS } = await import('../smoke-check.mjs');
    assert.equal(DEFAULT_RETRIES, 1);
    assert.equal(DEFAULT_RETRY_DELAY_MS, 15000);
  });
});

describe('addresses that are not a site to look at', () => {
  it('are refused as the base: anything but http and https', async () => {
    for (const baseUrl of ['file:///etc/passwd', 'ftp://example.com', 'javascript:alert(1)', 'data:text/html,x', 'gopher://x', 'example.com', '', null, 'http://user:pass@example.com']) {
      await assert.rejects(() => smoke({ baseUrl, pages: ['/'], ...fast }), Error, String(baseUrl));
    }
  });

  it('are refused as a page: a page is a path on that site, nothing else, and nothing is asked', async () => {
    reset({ '/': {} });
    const refused = ['http://evil.example/', 'https://evil.example/x', '//evil.example/', 'file:///etc/passwd', 'om-oss', '?x=1', '', '/a b', '/a\tb', '/a\nb', '/a\\b', '/a\u0001b', '/a\u007fb', `/${'x'.repeat(250)}`, 5, null, {}];
    for (const page of refused) {
      const result = await smoke({ baseUrl: base, pages: [page], ...fast });
      assert.equal(result.ok, false, String(page));
      // the page is named as it was given, with what is not text made visible and cut to a line: a list cannot put anything into the report
      assert.equal(result.failedUrl, String(page).replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, 200), String(page));
    }
    assert.deepEqual(requests, []);
  });

  it('are refused as a list when there are too many pages, and nothing is asked', async () => {
    reset({ '/p0': {} });
    await assert.rejects(() => smoke({ baseUrl: base, pages: Array.from({ length: 21 }, (_, i) => `/p${i}`), ...fast }), /more than 20 pages/);
    assert.deepEqual(requests, []);
  });

  it('are refused as a list when it is not a list', async () => {
    for (const pages of ['/', '/om-oss', {}, 5, true]) {
      await assert.rejects(() => smoke({ baseUrl: base, pages, ...fast }), /pages are not a list/, JSON.stringify(pages));
    }
  });
});

describe('the command line', () => {
  const run = (args) => spawnSync('node', [script, ...args], { encoding: 'utf8' });
  // the site of these tests runs in this process, so a command that asks it has to be run asynchronously
  const runAsync = (args) => new Promise((resolve) => execFile('node', [script, ...args], (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr })));
  const file = (content, name = 'pages.json') => { const path = join(mkdtempSync(join(tmpdir(), 'agentkit-smoke-')), name); writeFileSync(path, content); return path; };

  it('says ok and exits 0', async () => {
    reset({ '/': {}, '/om-oss': {} });
    const result = await runAsync(['--base', base, '--pages-file', file('["/","/om-oss"]'), '--retries', '0']);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), { ok: true, failedUrl: null });
    assert.deepEqual(requests, ['/', '/om-oss']);
  });

  it('says what failed and exits 1', async () => {
    reset({ '/': { status: 500 } });
    const result = await runAsync(['--base', base, '--pages-file', file('["/"]'), '--retries', '0']);
    assert.equal(result.status, 1);
    assert.deepEqual(JSON.parse(result.stdout), { ok: false, failedUrl: `${base}/` });
  });

  it('asks for the front page when it is given no pages', async () => {
    reset({ '/': {} });
    assert.equal((await runAsync(['--base', base, '--retries', '0'])).status, 0);
    assert.deepEqual(requests, ['/']);
  });

  it('writes the result to the file it is given, as well as saying it', async () => {
    reset({ '/': { status: 500 } });
    const out = file('', 'result.json');
    const result = await runAsync(['--base', base, '--retries', '0', '--out', out]);
    assert.equal(result.status, 1);
    assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), { ok: false, failedUrl: `${base}/` });
    assert.deepEqual(JSON.parse(result.stdout), JSON.parse(readFileSync(out, 'utf8')));
  });

  it('tries again as often as it is told to: --retries 0 is one request, --retries 2 is three', async () => {
    reset({ '/': { status: 503 } });
    await runAsync(['--base', base, '--retries', '0']);
    assert.equal(requests.length, 1);
    requests = [];
    await runAsync(['--base', base, '--retries', '2', '--retry-delay', '0']);
    assert.equal(requests.length, 3);
  });

  it('waits as long as it is told to between the tries, not the default fifteen seconds', { timeout: 8000 }, async () => {
    reset({ '/': { status: 503 } });
    const started = Date.now();
    const result = await runAsync(['--base', base, '--retries', '1', '--retry-delay', '250']);
    const took = Date.now() - started;
    assert.equal(result.status, 1);
    assert.equal(requests.length, 2);
    assert.ok(took >= 240 && took < 8000, `took ${took} ms`);
  });

  it('gives up on a page as soon as it is told to, not after the default ten seconds', { timeout: 8000 }, async () => {
    reset({ '/': { hang: true } });
    const started = Date.now();
    const result = await runAsync(['--base', base, '--retries', '0', '--timeout', '200']);
    assert.equal(result.status, 1);
    assert.ok(Date.now() - started < 8000);
  });

  it('exits 2, with no verdict and a reason, when it cannot tell what to look at', () => {
    const nowhere = 'http://127.0.0.1:1';
    const cases = [
      [[], /--base is needed/],
      [['--base'], /Cannot read the arguments at --base/],
      [['base', nowhere], /Cannot read the arguments at base/],
      [['--base', 'file:///x', '--pages-file', file('["/"]')], /Only http and https/],
      [['--base', nowhere, '--pages-file', file('not json')], /smoke-check:/],
      [['--base', nowhere, '--pages-file', file('{"a":1}')], /pages file is not a list/],
      [['--base', nowhere, '--retries', 'abc'], /--retries is not a whole number/],
      [['--base', nowhere, '--retries', '-1'], /--retries is not a whole number/],
      [['--base', nowhere, '--retry-delay', '1.5'], /--retry-delay is not a whole number/],
      [['--base', nowhere, '--timeout', 'x'], /--timeout is not a whole number/],
    ];
    for (const [args, message] of cases) {
      const result = run(args);
      assert.equal(result.status, 2, args.join(' '));
      assert.equal(result.stdout, '', args.join(' '));
      assert.match(result.stderr, message, args.join(' '));
    }
  });
});
