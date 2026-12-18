// Has Live changed since the sync? deploy-live.yml takes the changes made on Live (Umbraco Cloud's diff since the last deployment) into main, builds,
// and just before it deploys asks Cloud for that diff again. If the diff is not the one that was taken in, someone changed Live while the build ran, and
// a deploy now would overwrite their change: the workflow goes round again.
//
// Node 24, no packages.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Line endings and the empty lines at the end say nothing; nothing else is looked past.
const normal = (patch) => (typeof patch === 'string' ? patch.replaceAll('\r\n', '\n').trim() : '');

/** True when `now` is the same changes as `applied`. No patch at all (not there, empty) is "no changes", and is the same as another of its kind. */
export function sameChanges(applied, now) {
  return normal(applied) === normal(now);
}

const optionsOf = (argv) => {
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Cannot read the arguments at ${argv[i]}`);
    options[argv[i].slice(2)] = argv[i + 1];
  }
  return options;
};

// A file that is not there is a patch that was not made: Cloud answered "no changes" and the script wrote nothing.
const patchAt = (path) => {
  try { return readFileSync(path, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
};

/** `node live-changed.mjs --applied patch-taken-in.diff --now patch-asked-again.diff` → exit 0 the same, 1 Live has changed, 2 cannot tell. */
export function main(argv) {
  try {
    const options = optionsOf(argv);
    if (!options.applied || !options.now) throw new Error('--applied and --now are needed: the two patches');
    const same = sameChanges(patchAt(options.applied), patchAt(options.now));
    console.log(same ? 'Live has not changed since the sync.' : 'Live has changed since the sync.');
    return same ? 0 : 1;
  } catch (error) {
    console.error(`live-changed: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
