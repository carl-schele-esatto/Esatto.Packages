// The look at Test after a deploy: every named page must answer 200 and must not be an error page that says 200. Cloud restarts a site on a
// deploy, so a page that fails is asked again once, after a pause, before it counts.
//
// Node 24 (global fetch), no packages. Run by test-rebuild.yml; the answer is the `smoke` part of the `agent-test-rebuild` result.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_RETRIES = 1;
export const DEFAULT_RETRY_DELAY_MS = 15000;
export const DEFAULT_TIMEOUT_MS = 10000;
export const MAX_PAGES = 20;
export const MAX_PAGE_LENGTH = 200;

/**
 * Words that only an error page has, whatever status it was sent with. Compared without regard to capitals. Chosen from what ASP.NET Core and
 * Umbraco print; to be tuned on the first real failure (spike 8), which is why a caller can give its own.
 */
export const DEFAULT_ERROR_MARKERS = Object.freeze([
  'An unhandled exception occurred while processing the request',
  "Server Error in '/' Application",
  'HTTP Error 500',
  'Microsoft.CSharp.RuntimeBinder',
  'Umbraco.Cms.Core.Exceptions',
]);

/** A page is looked at for this much of its start; a page without end is not read to the end. */
const MAX_BODY_BYTES = 1024 * 1024;

const plain = (text) => String(text).replace(/[\u0000-\u001f\u007f]/g, '?').slice(0, MAX_PAGE_LENGTH);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function parseBase(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new TypeError('The address of the site is not an address.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError('Only http and https addresses are looked at.');
  if (url.username || url.password) throw new TypeError('The address of the site must not carry a user name or a password.');
  return { origin: url.origin, path: url.pathname.replace(/\/+$/, '') };
}

const isPath = (page) => typeof page === 'string' && page.length <= MAX_PAGE_LENGTH
  && page.startsWith('/') && !page.startsWith('//') && !/[\s\u0000-\u001f\u007f\\]/.test(page);

async function bodyStart(response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    text += decoder.decode(value, { stream: true });
    if (bytes >= MAX_BODY_BYTES) {
      await reader.cancel();
      break;
    }
  }
  return text;
}

async function answers(url, { timeoutMs, markers, fetchImpl }) {
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'user-agent': 'esatto-smoke-check', 'cache-control': 'no-cache' },
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return false;
    }
    const text = (await bodyStart(response)).toLowerCase();
    return !markers.some((marker) => text.includes(marker.toLowerCase()));
  } catch {
    return false;
  }
}

/**
 * Looks at each page of the site at `baseUrl`, in order, and stops at the first that is wrong.
 * Returns `{ ok, failedUrl }`. Throws, before any request, when the address is not an http or https address or the list is too long.
 */
export async function smoke({
  baseUrl,
  pages,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retries = DEFAULT_RETRIES,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  errorMarkers = DEFAULT_ERROR_MARKERS,
  fetchImpl = globalThis.fetch,
}) {
  const base = parseBase(baseUrl);

  const list = pages === undefined || pages === null || (Array.isArray(pages) && pages.length === 0) ? ['/'] : pages;
  if (!Array.isArray(list)) throw new TypeError('The pages are not a list.');
  if (list.length > MAX_PAGES) throw new TypeError(`There are more than ${MAX_PAGES} pages.`);

  // A page is a path on this site and nothing else, so that a list cannot send the check anywhere. Refused before anything is asked.
  const refused = list.find((page) => !isPath(page));
  if (list.some((page) => !isPath(page))) return { ok: false, failedUrl: plain(refused) };

  for (const page of list) {
    const url = `${base.origin}${base.path}${page}`;
    let passed = false;
    for (let attempt = 0; attempt <= retries && !passed; attempt += 1) {
      if (attempt > 0) await sleep(retryDelayMs);
      passed = await answers(url, { timeoutMs, markers: errorMarkers, fetchImpl });
    }
    if (!passed) return { ok: false, failedUrl: url };
  }

  return { ok: true, failedUrl: null };
}

// ---------------------------------------------------------------- the command line

const whole = (name, text) => {
  if (!/^\d+$/.test(text)) throw new Error(`${name} is not a whole number`);
  return Number(text);
};

/** `node smoke-check.mjs --base https://test.example.com [--pages-file pages.json] [--retries 1] [--retry-delay 15000] [--timeout 10000] [--out r.json]` → 0 ok, 1 not ok, 2 cannot tell. */
export async function main(argv) {
  let result;
  try {
    const options = {};
    for (let i = 0; i < argv.length; i += 2) {
      if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Cannot read the arguments at ${argv[i]}`);
      options[argv[i].slice(2)] = argv[i + 1];
    }
    if (!options.base) throw new Error('--base is needed: the address of the site');

    const pages = options['pages-file'] ? JSON.parse(readFileSync(options['pages-file'], 'utf8')) : undefined;
    if (pages !== undefined && !Array.isArray(pages)) throw new Error('The pages file is not a list');

    result = await smoke({
      baseUrl: options.base,
      pages,
      ...(options.retries && { retries: whole('--retries', options.retries) }),
      ...(options['retry-delay'] && { retryDelayMs: whole('--retry-delay', options['retry-delay']) }),
      ...(options.timeout && { timeoutMs: whole('--timeout', options.timeout) }),
    });
    if (options.out) writeFileSync(options.out, JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(`smoke-check: ${error.message}`);
    return 2;
  }

  console.log(JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}

// Not process.exit(): fetch's sockets are still closing at this point, and ending the process under them crashes Node on Windows.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
