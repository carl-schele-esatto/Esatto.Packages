// What a workflow is given when the site starts it comes from outside the job, so each job looks at it before it uses it: a number is a plain
// number, the site is an https address and nothing more, a token has only what a token has. A job that is given anything else stops.
//
// The tokens are masked here too. The runner hides a masked value from the log from then on; the check that nothing but token characters is
// in it comes first, so that what is printed as `::add-mask::` cannot be a command of its own.
//
// Node 24, no packages. Reads the inputs from the environment, as the jobs hand them over (never in the text of a script).

import { pathToFileURL } from 'node:url';

const HOST = '[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?';
const RULES = {
  RUN_ID: { test: (value) => /^[1-9][0-9]{0,8}$/.test(value), says: 'is not a number from 1' },
  TICKET_ID: { test: (value) => /^[1-9][0-9]{0,8}$/.test(value), says: 'is not a number from 1' },
  SITE_URL: {
    test: (value) => new RegExp(`^https://${HOST}(?::[0-9]{1,5})?(?:/[A-Za-z0-9._~/-]*[A-Za-z0-9._~-])?$`).test(value) && !value.split('/').includes('..'),
    says: 'is not an https address of a site, without a slash at the end',
  },
  MAX_MINUTES: { test: (value) => /^[1-9][0-9]{0,2}$/.test(value) && Number(value) <= 240, says: 'is not a number of minutes from 1 to 240' },
  MAX_USD: { test: (value) => /^[0-9]{1,3}(?:\.[0-9]{1,4})?$/.test(value) && Number(value) > 0 && Number(value) <= 100, says: 'is not an amount of dollars above 0 and up to 100' },
  ROUND: { test: (value) => /^[12]$/.test(value), says: 'is not 1 or 2' },
  BRANCH_HEAD: { test: (value) => /^[0-9a-f]{40}$/.test(value), says: 'is not a full commit name' },
  TOKEN: { secret: true, test: (value) => /^[A-Za-z0-9._~+/=-]{8,4096}$/.test(value), says: 'does not look like a token' },
  REVIEWER_TOKEN: { secret: true, test: (value) => /^[A-Za-z0-9._~+/=-]{8,4096}$/.test(value), says: 'does not look like a token' },
  // The alias of the environment a deployment goes to. It is the Test one, so Live is refused here, whatever a variable was set to.
  TEST_ENVIRONMENT_ALIAS: { test: (value) => /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/.test(value) && value.toLowerCase() !== 'live', says: 'is not the alias of the Test environment (letters, digits and hyphens, and not Live)' },
  SET_ID: { test: (value) => /^[0-9a-f]{12}$/.test(value), says: 'is not twelve lowercase hex characters' },
};

/**
 * `env` is the environment, `need` the names that have to be there, `mask` the secrets to hide. Returns `{ problems, masks }`: what is wrong (never the
 * value of a secret), and, when nothing is, the values to mask. Throws for a name it does not know.
 */
export function checkInputs({ env, need, mask }) {
  for (const name of need) if (!(name in RULES)) throw new Error(`${name} is not an input this knows.`);
  for (const name of mask) if (!RULES[name]?.secret) throw new Error(`${name} is not a secret this masks.`);

  const problems = [];
  for (const [name, rule] of Object.entries(RULES)) {
    const value = env[name];
    const given = typeof value === 'string' && value !== '';
    if (!given) {
      if (need.includes(name)) problems.push(`${name} is needed and is not there.`);
      continue;
    }
    if (!rule.test(value)) problems.push(`${name} ${rule.says}.`);
  }

  const masks = problems.length > 0 ? [] : mask.map((name) => env[name]).filter((value) => typeof value === 'string' && value !== '');
  return { problems, masks };
}

const listOf = (text) => (text === undefined ? [] : text.split(',').filter(Boolean));

/** `node check-inputs.mjs --need RUN_ID,TOKEN [--mask TOKEN]` → exit 0 (and `::add-mask::` lines), 1 when an input is wrong, 2 for arguments it cannot read. */
export function main(argv) {
  let need;
  let mask;
  try {
    const options = {};
    for (let i = 0; i < argv.length; i += 2) {
      if (!argv[i].startsWith('--') || argv[i + 1] === undefined) throw new Error(`Cannot read the arguments at ${argv[i]}`);
      options[argv[i].slice(2)] = argv[i + 1];
    }
    need = listOf(options.need);
    mask = listOf(options.mask);
    checkInputs({ env: {}, need, mask }); // only to find a name that is not known, before the environment is looked at
  } catch (error) {
    console.error(`check-inputs: ${error.message}`);
    return 2;
  }

  const { problems, masks } = checkInputs({ env: process.env, need, mask });
  for (const problem of problems) console.log(`::error::${problem}`);
  for (const value of masks) console.log(`::add-mask::${value}`);
  return problems.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
