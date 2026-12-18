// The result of a rebuild of Test (contract C3, agent-test-rebuild), put together from what the steps of test-rebuild.yml left behind. The workflow
// posts a result whatever step it stopped at, so this takes what is there and says no for the rest: nothing included when the build did not say,
// not deployed when the deploy did not, and never a passed smoke check that did not run.
//
// Node 24, no packages.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const SET_ID = /^[0-9a-f]{12}$/;
const isId = (value) => Number.isSafeInteger(value) && value > 0;

/** `build` is what build-test-branch.mjs said ({ included, conflicts }), `smoke` what smoke-check.mjs said ({ ok, failedUrl }); either may be missing. */
export function assembleTestResult({ setId, build, deployed, smoke }) {
  if (typeof setId !== 'string' || !SET_ID.test(setId)) throw new Error('The set id is not twelve lowercase hex characters.');

  const said = build !== null && typeof build === 'object' && Array.isArray(build.included) && build.included.every(isId);
  const included = said ? [...new Set(build.included)] : [];
  const conflicts = said && Array.isArray(build.conflicts)
    ? build.conflicts.filter((conflict) => conflict !== null && typeof conflict === 'object' && isId(conflict.ticketId) && typeof conflict.reason === 'string')
      .map(({ ticketId, reason }) => ({ ticketId, reason }))
    : [];

  const didDeploy = deployed === true;
  const smokeSaid = smoke !== null && typeof smoke === 'object' && typeof smoke.ok === 'boolean';
  const passed = didDeploy && smokeSaid && smoke.ok;
  const failedUrl = didDeploy && smokeSaid && !smoke.ok && typeof smoke.failedUrl === 'string' ? smoke.failedUrl : null;

  return { setId, included, conflicts, deployed: didDeploy, smoke: { ok: passed, failedUrl } };
}

const optionsOf = (argv) => {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Cannot read the arguments at ${argv[i]}`);
    options[argv[i].slice(2)] = argv[i + 1];
  }
  return options;
};

// A step that did not get as far as writing its file, or wrote what is not JSON, has said nothing.
const said = (path) => {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return undefined; }
};

/** `node assemble-test-result.mjs --set-id ID --deployed true|false [--build build.json] [--smoke smoke.json] --out result.json` → exit 0, or 2 (nothing written). */
export function main(argv) {
  try {
    const options = optionsOf(argv);
    if (options.deployed !== 'true' && options.deployed !== 'false') throw new Error('--deployed is true or false');
    if (!options.out) throw new Error('--out is needed');
    const result = assembleTestResult({ setId: options['set-id'], build: said(options.build), deployed: options.deployed === 'true', smoke: said(options.smoke) });
    writeFileSync(options.out, JSON.stringify(result, null, 2));
    return 0;
  } catch (error) {
    console.error(`assemble-test-result: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
