import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkInputs } from '../check-inputs.mjs';

const script = fileURLToPath(new URL('../check-inputs.mjs', import.meta.url));
const good = {
  RUN_ID: '42', TICKET_ID: '7', SITE_URL: 'https://lindahls.example.com', MAX_MINUTES: '30', MAX_USD: '5', ROUND: '1', BRANCH_HEAD: '',
  TOKEN: 'eyJhbGciOi.abc-def_123~+/=', SET_ID: '0123456789ab',
};
const all = 'RUN_ID,TICKET_ID,SITE_URL,MAX_MINUTES,MAX_USD,ROUND,BRANCH_HEAD,TOKEN,SET_ID'.split(',');

describe('checkInputs', () => {
  it('accepts what the site sends', () => {
    assert.deepEqual(checkInputs({ env: good, need: all.filter((n) => n !== 'BRANCH_HEAD'), mask: ['TOKEN'] }), { problems: [], masks: ['eyJhbGciOi.abc-def_123~+/='] });
  });

  it('accepts a site in a folder, with a port, and a commit for the branch head', () => {
    assert.deepEqual(checkInputs({ env: { ...good, SITE_URL: 'https://test.example.com:8443/sub/site', BRANCH_HEAD: 'a'.repeat(40) }, need: ['SITE_URL', 'BRANCH_HEAD'], mask: [] }).problems, []);
  });

  it('refuses what it needs and is not there, or is empty', () => {
    for (const name of ['RUN_ID', 'TICKET_ID', 'SITE_URL', 'MAX_MINUTES', 'MAX_USD', 'ROUND', 'TOKEN', 'SET_ID']) {
      for (const env of [{ ...good, [name]: undefined }, { ...good, [name]: '' }]) {
        const { problems } = checkInputs({ env, need: [name], mask: [] });
        assert.equal(problems.length, 1, `${name} = ${env[name]}`);
        assert.ok(problems[0].includes(name));
      }
    }
  });

  it('refuses a number that is not a plain number, in every place a number is read', () => {
    const bad = {
      RUN_ID: ['0', '-1', '1.5', '01', 'x', '1 ', '1;id', '1\n2', '1234567890'],
      TICKET_ID: ['0', '-1', 'abc', '1e3', '$(id)'],
      MAX_MINUTES: ['0', '241', '-5', '1.5', 'x', '30; rm -rf /'],
      ROUND: ['0', '3', '12', '', 'one'],
    };
    for (const [name, values] of Object.entries(bad)) {
      for (const value of values) assert.equal(checkInputs({ env: { ...good, [name]: value }, need: [name], mask: [] }).problems.length, 1, `${name} = ${JSON.stringify(value)}`);
    }
  });

  it('refuses a cost that is not between a little and a hundred', () => {
    for (const value of ['0', '0.0', '100.01', '101', '-1', '1e2', 'five', '5 ', '5,5', '5;id']) {
      assert.equal(checkInputs({ env: { ...good, MAX_USD: value }, need: ['MAX_USD'], mask: [] }).problems.length, 1, value);
    }
    for (const value of ['0.5', '5', '5.25', '100', '99.99']) assert.deepEqual(checkInputs({ env: { ...good, MAX_USD: value }, need: ['MAX_USD'], mask: [] }).problems, [], value);
  });

  it('refuses a site that is not an https address with a host, and nothing else', () => {
    for (const value of ['http://site.example.com', 'ftp://x.example.com', 'file:///etc/passwd', 'https://', 'https://user:pw@site.example.com', 'https://site.example.com/', 'https://site.example.com/a b',
      'https://site.example.com/../x', 'https://site.example.com/?x=1', 'https://site.example.com/#x', 'https://-bad.example.com', 'site.example.com', 'https://site.example.com\n::set-env', 'https://site.example.com:99999x', 'https://[::1]']) {
      assert.equal(checkInputs({ env: { ...good, SITE_URL: value }, need: ['SITE_URL'], mask: [] }).problems.length, 1, JSON.stringify(value));
    }
  });

  it('refuses a token that has anything in it but what a token has, so that it can be masked safely', () => {
    for (const value of ['short', 'has space in it', 'new\nline::add-mask::x', 'quote"d-token-value', 'semi;colon-token', 'x'.repeat(5000), '$(id)--------']) {
      assert.equal(checkInputs({ env: { ...good, TOKEN: value }, need: ['TOKEN'], mask: ['TOKEN'] }).problems.length, 1, JSON.stringify(value));
    }
  });

  it('never says a token in what it says about it', () => {
    const secret = 'secret token with spaces';
    const { problems, masks } = checkInputs({ env: { ...good, TOKEN: secret }, need: ['TOKEN'], mask: ['TOKEN'] });
    assert.equal(problems.join('').includes(secret), false);
    assert.deepEqual(masks, []);
  });

  it('is content with a branch head that is empty (round one) or a commit, and refuses anything else', () => {
    for (const value of ['', undefined, 'a'.repeat(40)]) assert.deepEqual(checkInputs({ env: { ...good, BRANCH_HEAD: value }, need: [], mask: [] }).problems, [], String(value));
    for (const value of ['main', 'A'.repeat(40), 'a'.repeat(39), 'a'.repeat(41), '--all', 'abc 123']) assert.equal(checkInputs({ env: { ...good, BRANCH_HEAD: value }, need: [], mask: [] }).problems.length, 1, value);
  });

  it('looks at what is there even when it is not needed: a bad value is a bad value', () => {
    assert.equal(checkInputs({ env: { ...good, RUN_ID: 'x' }, need: [], mask: [] }).problems.length, 1);
  });

  it('refuses a set id that is not twelve lowercase hex characters', () => {
    for (const value of ['0123456789AB', '0123456789a', '0123456789abc', 'zzzzzzzzzzzz', '../../etc/pa']) assert.equal(checkInputs({ env: { ...good, SET_ID: value }, need: ['SET_ID'], mask: [] }).problems.length, 1, value);
  });

  it('masks what it is told to mask when it is there and fine, and does not mask what is not there', () => {
    assert.deepEqual(checkInputs({ env: { ...good, REVIEWER_TOKEN: 'another.token-value1' }, need: [], mask: ['TOKEN', 'REVIEWER_TOKEN'] }).masks, ['eyJhbGciOi.abc-def_123~+/=', 'another.token-value1']);
    assert.deepEqual(checkInputs({ env: good, need: [], mask: ['TOKEN', 'REVIEWER_TOKEN'] }).masks, ['eyJhbGciOi.abc-def_123~+/=']);
  });

  it('refuses a name to mask or to need that it does not know', () => {
    assert.throws(() => checkInputs({ env: good, need: ['NOT_A_THING'], mask: [] }), /NOT_A_THING/);
    assert.throws(() => checkInputs({ env: good, need: [], mask: ['RUN_ID'] }), /RUN_ID/);
  });
});

describe('the command line', () => {
  const run = (args, env) => spawnSync('node', [script, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });

  it('exits 0 and asks the runner to mask the token, and says nothing else on its own line', () => {
    const result = run(['--need', 'RUN_ID,TOKEN', '--mask', 'TOKEN'], { RUN_ID: '42', TOKEN: good.TOKEN });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split('\n'), [`::add-mask::${good.TOKEN}`]);
  });

  it('exits 1 with an error for each problem, and masks nothing, when an input is wrong', () => {
    const result = run(['--need', 'RUN_ID,TOKEN', '--mask', 'TOKEN'], { RUN_ID: 'nope', TOKEN: good.TOKEN });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^::error::RUN_ID /m);
    assert.ok(!result.stdout.includes('::add-mask::'));
    assert.ok(!`${result.stdout}${result.stderr}`.includes(good.TOKEN));
  });

  it('exits 2 for arguments it cannot read', () => {
    for (const args of [['--need'], ['need', 'RUN_ID'], ['--need', 'NOPE'], ['--mask', 'RUN_ID']]) assert.equal(run(args, good).status, 2, args.join(' '));
  });
});

describe('the edges of what is accepted', () => {
  const problemsOf = (name, value) => checkInputs({ env: { ...good, [name]: value }, need: [name], mask: [] }).problems.length;

  it('refuses a ticket number of ten digits, as it does a run number', () => {
    assert.equal(problemsOf('TICKET_ID', '1234567890'), 1);
    assert.equal(problemsOf('TICKET_ID', '123456789'), 0);
    assert.equal(problemsOf('RUN_ID', '123456789'), 0);
  });

  it('refuses a site with a slash at the end of a folder, a port that is not a port, and a host that ends in a dot or a dash', () => {
    for (const value of ['https://site.example.com/sub/', 'https://site.example.com/sub//', 'https://site.example.com:123456', 'https://site.example.com:', 'https://site.example.com.', 'https://site.example.com-', 'https://.site.example.com']) {
      assert.equal(problemsOf('SITE_URL', value), 1, value);
    }
    for (const value of ['https://site.example.com:1', 'https://site.example.com:65535', 'https://s', 'https://site.example.com/a/b-c_d.e~f']) assert.equal(problemsOf('SITE_URL', value), 0, value);
  });

  it('takes a cost to four decimals, and not a dot with nothing after it or nothing before it', () => {
    for (const value of ['5.', '0.00001', '.5', '5.12345']) assert.equal(problemsOf('MAX_USD', value), 1, value);
    for (const value of ['0.0001', '5.1234', '99.9999']) assert.equal(problemsOf('MAX_USD', value), 0, value);
  });

  it('holds the reviewer\'s token to the same rule as the writer\'s, and masks both', () => {
    for (const name of ['TOKEN', 'REVIEWER_TOKEN']) {
      for (const value of ['short', '1234567', 'x'.repeat(4097), 'abcdefgh ijkl', 'abcdefgh:ijkl', 'abcdefgh"ijkl']) assert.equal(problemsOf(name, value), 1, `${name} ${value.slice(0, 20)}`);
      for (const value of ['12345678', 'x'.repeat(4096), 'abcdefgh=ijkl', 'a.b-c_d~e+f/g=']) assert.equal(problemsOf(name, value), 0, `${name} ${value.slice(0, 20)}`);
      assert.deepEqual(checkInputs({ env: { ...good, [name]: 'abcdefgh1234' }, need: [name], mask: [name] }).masks, ['abcdefgh1234']);
    }
  });
});

describe('the command line, given its lists in part', () => {
  const run = (args, env) => spawnSync('node', [script, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });

  it('is content with a list to need and none to mask, and the other way round', () => {
    assert.equal(run(['--need', 'RUN_ID'], { RUN_ID: '5' }).status, 0);
    const masked = run(['--mask', 'TOKEN'], { TOKEN: 'abcdefgh1234' });
    assert.equal(masked.status, 0, masked.stderr);
    assert.equal(masked.stdout.trim(), '::add-mask::abcdefgh1234');
  });

  it('lets a comma at the end, or an empty list, be', () => {
    assert.equal(run(['--need', 'RUN_ID,'], { RUN_ID: '5' }).status, 0);
    assert.equal(run(['--need', ',RUN_ID,,SET_ID'], { RUN_ID: '5', SET_ID: '0123456789ab' }).status, 0);
    assert.equal(run(['--need', ''], {}).status, 0);
  });
});

describe('the name of the Test environment (a deploy to Test must never be one to Live)', () => {
  const problemsFor = (value) => checkInputs({ env: { TEST_ENVIRONMENT_ALIAS: value }, need: ['TEST_ENVIRONMENT_ALIAS'], mask: [] }).problems;

  it('takes what an environment alias is', () => {
    for (const alias of ['test', 'dev-2', 'staging', 'a', 'lindahls-test', 'x'.repeat(40)]) assert.deepEqual(problemsFor(alias), [], alias);
  });

  it('refuses Live, however it is written, and what is not an alias', () => {
    for (const alias of ['live', 'Live', 'LIVE', 'lIvE', '-test', 'te st', 'test;rm', 'test\n', 'x'.repeat(41), 'tëst', 'a/b', '$(x)']) {
      assert.equal(problemsFor(alias).length, 1, JSON.stringify(alias));
    }
  });

  it('is needed when it is asked for, and says what to do about it', () => {
    const missing = checkInputs({ env: {}, need: ['TEST_ENVIRONMENT_ALIAS'], mask: [] }).problems;
    assert.deepEqual(missing, ['TEST_ENVIRONMENT_ALIAS is needed and is not there.']);
    assert.match(problemsFor('live')[0], /Test/);
  });
});
