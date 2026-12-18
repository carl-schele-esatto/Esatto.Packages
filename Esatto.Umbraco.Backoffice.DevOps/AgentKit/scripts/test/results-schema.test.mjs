import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { problems } from './mini-schema.mjs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8'));
const schema = read('results.schema.json');
const examples = read('results.examples.json');
const against = (kind, value) => problems(value, { $ref: `#/$defs/${kind}` }, schema);

describe('the schema of the results', () => {
  for (const example of examples.review) it(`holds for the review: ${example.name}`, () => assert.deepEqual(against('review', example.checkText), []));
  for (const example of examples.writer) it(`holds for the writer result: ${example.name}`, () => assert.deepEqual(against('writer', example.checkText), []));
  for (const example of examples.testRebuild) it(`holds for the test rebuild: ${example.name}`, () => assert.deepEqual(against('testRebuild', example.checkText), []));

  for (const example of examples.unusable) {
    it(`does not hold for what the site would not read: ${example.kind}, ${example.name}`, () => {
      assert.notDeepEqual(against(example.kind, example.json), []);
    });
  }

  it('tells the three results apart: each example fits one of them and no other', () => {
    for (const example of [...examples.review, ...examples.writer, ...examples.testRebuild]) {
      assert.deepEqual(problems(example.checkText, schema, schema), [], example.name);
    }
  });

  it('is checked by a checker that does not skip a keyword it does not know', () => {
    assert.throws(() => problems({}, { type: 'object', exclusiveMinimum: 3 }), /does not know the keyword/);
  });

  it('says what is wrong', () => {
    const text = against('review', { runId: 0, verdict: 'maybe', round: 1, findings: [{ severity: 'high' }], summary: 5, costUsd: -1, extra: true });
    assert.ok(text.some((line) => /runId: is under 1/.test(line)), text.join('\n'));
    assert.ok(text.some((line) => /verdict: is not one of/.test(line)));
    assert.ok(text.some((line) => /findings\[0\]: lacks file/.test(line)));
    assert.ok(text.some((line) => /extra, which is not in the schema/.test(line)));
  });
});
