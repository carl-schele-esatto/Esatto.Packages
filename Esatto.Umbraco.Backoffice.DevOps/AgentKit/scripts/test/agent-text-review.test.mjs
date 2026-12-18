// What the review of the kit found in agent-text.mjs, and the commands that take the place of `jq` in the workflows (jq is not on every machine the
// tests run on, so a step that used it could not be run here; these can).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { picturesOf, plainText, prText, writerResult } from '../agent-text.mjs';

const script = fileURLToPath(new URL('../agent-text.mjs', import.meta.url));
const promptsDir = fileURLToPath(new URL('../../prompts/', import.meta.url));
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const KEY = `sk-ant-${'a1B2c3D4'.repeat(5)}`;

const temp = () => mkdtempSync(join(tmpdir(), 'agent-text-review-'));
const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
const claude = (answer) => ({ subtype: 'success', is_error: false, total_cost_usd: 0.5, result: `Klart.\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\`` });
const done = (extra = {}) => writerResult({ claude: claude({ status: 'done', summarySv: 'Rubriken är större.', pages: ['/'], ...extra }), runId: 7, changed: true });

describe('a picture whose type is the name of something every object has', () => {
  it('is left out, not given an extension that is a function', () => {
    for (const mime of ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf']) {
      const { kept, left } = picturesOf({ pictures: [{ id: 3, mime, base64: PNG.toString('base64') }] });
      assert.deepEqual(kept, [], mime);
      assert.deepEqual(left.map((one) => one.id), [3], mime);
    }
  });
});

describe('what the writer says ends up on the board and in the pull request, so it is plain text and nothing that leaves the site', () => {
  it('has no link, whatever the form: a link to somewhere is how what a model has read could be carried away', () => {
    for (const [said, kept] of [
      ['Se https://evil.example/x?k=1 nu', 'Se'],
      ['Se http://evil.example/x nu', 'Se'],
      ['Se HTTPS://EVIL.EXAMPLE nu', 'Se'],
      ['Se //evil.example/x nu', 'Se'],
      ['Se www.evil.example/x nu', 'Se'],
      ['Klicka [här](https://evil.example/x?k=1) nu', 'Klicka här nu'],
      ['![bild](https://evil.example/pixel.png?k=1) Klart', 'bild Klart'],
      ['Se <https://evil.example/x> nu', 'Se'],
      ['Se <a href="https://evil.example">länk</a> nu', 'Se'],
    ]) {
      const result = done({ summarySv: said });
      assert.equal(result.status, 'done', said);
      assert.ok(!/evil|https?:|\/\/|www\./i.test(result.summarySv), `${said} → ${result.summarySv}`);
      assert.ok(result.summarySv.startsWith(kept), `${said} → ${result.summarySv}`);
    }
  });

  it('is one line, of at most 400 characters, with no control characters', () => {
    const result = done({ summarySv: `Rad ett\n\nRad två\r\n\tRad tre\u0007\u001b[31m ${'ö'.repeat(500)}` });
    assert.ok(!/[\u0000-\u001f\u007f]/.test(result.summarySv));
    assert.ok(result.summarySv.length <= 400, String(result.summarySv.length));
    assert.ok(result.summarySv.startsWith('Rad ett Rad två Rad tre'));
  });

  it('does not cut a character in two', () => {
    const result = done({ summarySv: `${'a'.repeat(399)}😀😀` });
    assert.ok(result.summarySv.length <= 400);
    assert.ok(!/[\ud800-\udbff]$/.test(result.summarySv));
  });

  it('is not used when it carries what looks like a key: the change is made a "cannot", and the key is not repeated', () => {
    for (const text of [`Klart. ${KEY}`, 'Klart -----BEGIN RSA PRIVATE KEY-----', `Klart ghp_${'x'.repeat(36)}`]) {
      const result = done({ summarySv: text });
      assert.equal(result.status, 'cannot', text);
      assert.ok(!JSON.stringify(result).includes('sk-ant') && !JSON.stringify(result).includes('ghp_') && !JSON.stringify(result).includes('PRIVATE KEY'), JSON.stringify(result));
      assert.match(result.reason, /secret|key/i);
    }
    const viaPage = done({ pages: [`/${KEY}`] });
    assert.equal(viaPage.status, 'cannot');
  });

  it('says why it cannot as one line of at most 500 characters, with no link and no key', () => {
    const said = writerResult({ claude: claude({ status: 'cannot', reason: `Kan inte.\nSe https://evil.example/?k=1\n::add-mask::x ${'z'.repeat(600)}` }), runId: 7, changed: false });
    assert.equal(said.status, 'cannot');
    assert.ok(!/[\n\r]/.test(said.reason));
    assert.ok(!/evil|https?:/.test(said.reason));
    assert.ok(said.reason.length <= 500);
    assert.ok(said.reason.startsWith('Kan inte.'));

    const leaked = writerResult({ claude: claude({ status: 'cannot', reason: `The key is ${KEY}` }), runId: 7, changed: false });
    assert.equal(leaked.status, 'cannot');
    assert.ok(!JSON.stringify(leaked).includes('sk-ant'));
  });

  it('names pages as paths of the site and nothing else', () => {
    const result = done({ pages: ['/', '/produkter/ny-kollektion', '/a_b-c.d/%C3%A5', 'https://evil.example/', '//evil.example', '/x?k=1', '/x#y', 'x', '/ ', '/a b', '', 5, null, `/${'a'.repeat(300)}`, '/1', '/2', '/3', '/4', '/5'] });
    assert.deepEqual(result.pages, ['/', '/produkter/ny-kollektion', '/a_b-c.d/%C3%A5', '/1', '/2']);
  });

  it('is the same in the text of the pull request, so that it is true whatever result is handed to it', () => {
    const { body } = prText({ result: { summarySv: `Klart [här](https://evil.example/?k=1) @team\nrad två`, pages: ['/ok', 'https://evil.example'] }, ticketId: 1, runId: 2 });
    assert.ok(!/evil|https?:/.test(body), body);
    assert.ok(!body.includes('@'));
    assert.ok(body.includes('/ok'));
  });
});

describe('plainText, one kind of markup at a time', () => {
  it('takes out a tag and keeps what is in it, and leaves a "less than" that is not a tag', () => {
    assert.equal(plainText('Hej <b>fet</b> text', 400), 'Hej fet text');
    assert.equal(plainText('<script>alert(1)</script>', 400), 'alert(1)');
    assert.equal(plainText('Se <img src=x onerror=y> här', 400), 'Se här');
    assert.equal(plainText('a < b and c > d', 400), 'a < b and c > d');
  });

  it('takes out the address of every kind a link can have, at the start of the text too', () => {
    for (const [said, left] of [
      ['Klicka javascript:alert(1) här', 'Klicka här'],
      ['Klicka data:text/html;base64,AAAA här', 'Klicka här'],
      ['Klicka mailto:x@example.com här', 'Klicka här'],
      ['Klicka ftp://example.com/x här', 'Klicka här'],
      ['Klicka file:///etc/passwd här', 'Klicka här'],
      ['//evil.example/x nu', 'nu'],
      ['www.evil.example nu', 'nu'],
    ]) assert.equal(plainText(said, 400), left, said);
  });

  it('turns every control character, the ones above 7f too, into a space', () => {
    assert.equal(plainText('a\u0085b\u007fc\u009fd\u2028e\u2029f', 400), 'a b c d e f');
  });

  it('is cut at the number it is given, exactly', () => {
    assert.equal(plainText('abcde', 5), 'abcde');
    assert.equal(plainText('abcdef', 5), 'abcde');
    assert.equal(plainText('ab cde', 3), 'ab');
    assert.equal(plainText('😀😀', 3), '😀');
    assert.equal(plainText('a\u{10FFFF}b', 2), 'a', 'the last high surrogate there is');
  });
});

describe('pages, to the length', () => {
  it('takes a path of 200 characters and not one of 201', () => {
    assert.deepEqual(done({ pages: [`/${'a'.repeat(199)}`] }).pages.map((page) => page.length), [200]);
    assert.deepEqual(done({ pages: [`/${'a'.repeat(200)}`] }).pages, []);
  });
});

describe('prepare, with the pictures put where the model can read them', () => {
  const brief = {
    role: 'writer', ticketId: 12, title: 'T', descriptionText: 'D', acceptanceText: 'A',
    pictures: [{ id: 5, mime: 'image/png', base64: PNG.toString('base64') }], comments: [], feedback: [],
    rules: { allow: ['**/Views/**'], deny: [], maxChangedLines: 400 },
  };

  it('writes them to the folder it is told to, and names them to the model by a path from the folder the model works in', () => {
    const dir = temp();
    const briefFile = join(dir, 'brief.json');
    writeFileSync(briefFile, JSON.stringify(brief));
    const workspace = join(dir, 'work');
    const result = run('prepare', '--brief', briefFile, '--role', 'writer', '--out-dir', join(dir, 'out'), '--template', join(promptsDir, 'writer.md'), '--pictures-dir', join(workspace, '.agent-pictures'));
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(join(workspace, '.agent-pictures', 'picture-5.png')));
    assert.ok(!existsSync(join(dir, 'out', 'pictures')), 'and not where it would have put them');
    assert.match(readFileSync(join(dir, 'out', 'prompt.md'), 'utf8'), /\.agent-pictures\/picture-5\.png/);
  });

  it('is as before when it is not told: the pictures beside the prompt, named plainly', () => {
    const dir = temp();
    const briefFile = join(dir, 'brief.json');
    writeFileSync(briefFile, JSON.stringify(brief));
    const result = run('prepare', '--brief', briefFile, '--role', 'writer', '--out-dir', join(dir, 'out'), '--template', join(promptsDir, 'writer.md'));
    assert.equal(result.status, 0, result.stderr);
    assert.ok(existsSync(join(dir, 'out', 'pictures', 'picture-5.png')));
    assert.match(readFileSync(join(dir, 'out', 'prompt.md'), 'utf8'), /files you can read\): picture-5\.png/);
  });
});

describe('say, get and violations: what the steps print and branch on, from a file a model had a hand in', () => {
  const file = (value) => {
    const path = join(temp(), 'x.json');
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
    return path;
  };

  it('say makes the line of the step summary from a result or a verdict, always one line', () => {
    assert.equal(run('say', '--file', file({ status: 'done', reason: null }), '--label', 'Writer', '--round', '1').stdout, 'Writer, round 1: done.\n');
    assert.equal(run('say', '--file', file({ status: 'cannot', reason: 'Kan inte.' }), '--label', 'Publish', '--round', '2').stdout, 'Publish, round 2: cannot. Kan inte.\n');
    assert.equal(run('say', '--file', file({ verdict: 'changes', reason: 'Fler fel.' }), '--label', 'Review', '--round', '1').stdout, 'Review, round 1: changes. Fler fel.\n');
    assert.equal(run('say', '--file', file({ verdict: 'approve' }), '--label', 'Review', '--round', '1').stdout, 'Review, round 1: approve.\n');
    const multi = run('say', '--file', file({ status: 'cannot', reason: 'En\n::add-mask::x\r\nTre' }), '--label', 'Writer', '--round', '1');
    assert.equal(multi.stdout.split('\n').length, 2, multi.stdout);
    assert.ok(!multi.stdout.includes('\r'));
  });

  it('say has nothing to say about what is not a result: it exits 2 and prints nothing', () => {
    for (const bad of ['', 'x', '[]', '{}', '{"status":5}', '{"status":"a b"}', '{"verdict":["x"]}']) {
      const result = run('say', '--file', file(bad), '--label', 'Writer', '--round', '1');
      assert.equal(result.status, 2, bad);
      assert.equal(result.stdout, '', bad);
    }
    assert.equal(run('say', '--file', join(temp(), 'missing.json'), '--label', 'Writer', '--round', '1').status, 2);
  });

  it('get prints one text field on one line, or the default, or fails', () => {
    assert.equal(run('get', '--file', file({ status: 'done' }), '--key', 'status').stdout, 'done\n');
    assert.equal(run('get', '--file', file({ verdict: 'approve' }), '--key', 'verdict').stdout, 'approve\n');
    assert.equal(run('get', '--file', file({ reason: 'a\nb' }), '--key', 'reason').stdout, 'a b\n');
    assert.equal(run('get', '--file', file({ reason: null }), '--key', 'reason', '--default', 'no reason given').stdout, 'no reason given\n');
    assert.equal(run('get', '--file', file({}), '--key', 'reason', '--default', 'no reason given').stdout, 'no reason given\n');
    assert.equal(run('get', '--file', file({ status: ['x'] }), '--key', 'status').status, 2);
    assert.equal(run('get', '--file', file({}), '--key', 'status').status, 2);
    assert.equal(run('get', '--file', file('nonsense'), '--key', 'status').status, 2);
    assert.equal(run('get', '--file', file({ 'a.b': 'x' }), '--key', 'a.b').status, 2, 'a key is a word');
  });

  it('say takes a label of letters and a round that is a number, and nothing a log could read as a command', () => {
    const ok = file({ status: 'done' });
    for (const [label, round] of [['Writer', 'x'], ['Writer', '0'], ['Writer', ''], ['::error::x', '1'], ['Wri\nter', '1'], ['', '1'], ['A'.repeat(21), '1']]) {
      const result = run('say', '--file', ok, '--label', label, '--round', round);
      assert.equal(result.status, 2, JSON.stringify([label, round]));
      assert.equal(result.stdout, '');
    }
    assert.equal(run('say', '--file', ok, '--label', 'Two words', '--round', '12').stdout, 'Two words, round 12: done.\n');
  });

  it('get does not read what every object has, and puts the default on one line too', () => {
    assert.equal(run('get', '--file', file({}), '--key', 'constructor', '--default', 'none').stdout, 'none\n');
    assert.equal(run('get', '--file', file({}), '--key', 'toString').status, 2);
    assert.equal(run('get', '--file', file({}), '--key', 'reason', '--default', 'no\nreason ::x').stdout, 'no reason ::x\n');
    assert.equal(run('get', '--file', file({ a: 'x' }), '--key', 'bad key').status, 2);
  });

  it('violations puts a rule that is not a word as a question mark and a path on one line', () => {
    const odd = file({ violations: [{ rule: 'bad rule\n::x', path: 'a\nb' }, { rule: 5, path: 7 }, null] });
    assert.equal(run('violations', '--file', odd).stdout, '? in a b; ?; ?\n');
  });

  it('count-set wants two lists, not two things that have a length', () => {
    assert.equal(run('count-set', '--file', file({ included: 'abc', conflicts: 'de' })).status, 2);
    assert.equal(run('count-set', '--file', file({ included: [], conflicts: 'de' })).status, 2);
    assert.equal(run('count-set', '--file', file({ included: 'abc', conflicts: [] })).status, 2);
    assert.equal(run('count-set', '--file', file({ included: [], conflicts: [] })).stdout, 'Test set: included 0, left out 0.\n');
  });

  it('violations names the first three as "rule in path"', () => {
    const violations = [1, 2, 3, 4, 5].map((i) => ({ rule: 'denied-path', path: `Lindahls/x${i}.cs`, detail: 'd' }));
    assert.equal(run('violations', '--file', file({ ok: false, violations })).stdout, 'denied-path in Lindahls/x1.cs; denied-path in Lindahls/x2.cs; denied-path in Lindahls/x3.cs\n');
    assert.equal(run('violations', '--file', file({ ok: false, violations: [{ rule: 'too-large', path: '', detail: 'd' }] })).stdout, 'too-large\n');
    assert.equal(run('violations', '--file', file({ ok: true, violations: [] })).stdout, '\n');
    assert.equal(run('violations', '--file', file({ ok: false })).status, 2);
    assert.equal(run('violations', '--file', file('x')).status, 2);
  });

  it('count says how many are included and how many are left out in a set that was built', () => {
    assert.equal(run('count-set', '--file', file({ included: [{ ticketId: 1 }, { ticketId: 2 }], conflicts: [{ ticketId: 3, reason: 'r' }] })).stdout, 'Test set: included 2, left out 1.\n');
    assert.equal(run('count-set', '--file', file({ included: [] })).status, 2);
  });
});
