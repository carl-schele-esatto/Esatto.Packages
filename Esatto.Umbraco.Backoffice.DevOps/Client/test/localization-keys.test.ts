import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { formFrom, reviewModeTextKey, REVIEW_MODES } from '../src/agent-settings';
import type { AgentSettings } from '../src/agent-settings';
import en from '../src/lang/en';

// The element files cannot run outside Umbraco, so a wrong key (a missing prefix, a doubled one, a typo) would only show as
// "[[key]]" in the backoffice. This reads their source and checks every key it can see against the English texts.
const PREFIX = 'esattoDevOps_';
const texts = en.esattoDevOps as Record<string, string>;
const sourceDir = new URL('../src/', import.meta.url);
const elements = readdirSync(sourceDir)
  .filter((file) => file.endsWith('.element.ts'))
  .map((file) => ({ file, source: readFileSync(new URL(file, sourceDir), 'utf8') }));

type Use = { file: string; key: string; viaWrapper: boolean };

const literalsOf = (source: string, call: string): string[] =>
  [...source.matchAll(new RegExp(`${call}\\(\\s*(['"\`])([^'"\`]*)\\1`, 'g'))].map((match) => match[2]);

const uses: Use[] = elements.flatMap(({ file, source }) => [
  ...literalsOf(source, 'localize\\.term')
    .filter((key) => key !== PREFIX + '${key}') // the shortcut's own definition, not a use of it
    .map((key) => ({ file, key, viaWrapper: false })),
  // `const t = (key) => this.localize.term(`esattoDevOps_${key}`)` is how the elements shorten it
  ...(source.includes('this.localize.term(`esattoDevOps_${key}`')
    ? literalsOf(source, '\\bt').map((key) => ({ file, key, viaWrapper: true }))
    : []),
]);

const fullKey = (use: Use): string => (use.viaWrapper ? PREFIX + use.key : use.key);
const isDynamic = (key: string): boolean => key.includes('${');

describe('the texts the elements ask for', () => {
  it('are found by the scan at all', () => {
    expect(elements.length).toBeGreaterThan(5);
    expect(uses.length).toBeGreaterThan(40);
  });

  it('carry the esattoDevOps_ prefix exactly once', () => {
    for (const use of uses.filter((u) => !isDynamic(u.key) || u.viaWrapper)) {
      const full = fullKey(use);
      expect(full.startsWith(PREFIX), `${use.file}: ${full} lacks the prefix`).toBe(true);
      expect(full.startsWith(PREFIX + PREFIX), `${use.file}: ${full} has the prefix twice`).toBe(false);
    }
  });

  it('exist in the English texts when they are written out in full', () => {
    for (const use of uses.filter((u) => !isDynamic(u.key))) {
      expect(texts[fullKey(use).slice(PREFIX.length)], `${use.file}: ${fullKey(use)}`).toBeTruthy();
    }
  });

  it('start like at least one English text when they are built with ${…}', () => {
    // a key that is nothing but a ${…} has no start to check; the review mode texts are covered below
    for (const use of uses.filter((u) => isDynamic(u.key) && !u.key.startsWith('${'))) {
      const stem = fullKey(use).slice(PREFIX.length).split('${')[0];
      expect(stem.length, `${use.file}: ${use.key} has no fixed start to check`).toBeGreaterThan(0);
      expect(
        Object.keys(texts).some((key) => key.startsWith(stem)),
        `${use.file}: nothing in en.ts starts with ${stem}`,
      ).toBe(true);
    }
  });

  it('are never made by running a key that already has the prefix through the prefixing shortcut', () => {
    for (const { file, source } of elements) {
      expect(source, file).not.toMatch(/\bt\(\s*reviewModeTextKey|\bt\(\s*[`'"]esattoDevOps_/);
    }
  });
});

describe('the settings form texts', () => {
  const settings: AgentSettings = {
    repository: 'esatto-ab/lindahls',
    appId: 1,
    installationId: 2,
    hasPrivateKey: true,
    writerWorkflow: 'agent.yml',
    testRebuildWorkflow: 'test-rebuild.yml',
    testSiteUrl: 'https://test.example.com',
    publicSiteUrl: 'https://live.example.com',
    reviewMode: 'AlwaysAsk',
    maxParallel: 2,
    maxMinutes: 30,
    maxUsd: 5,
    rebuildBatchSeconds: 180,
    smokePages: [],
  } as unknown as AgentSettings;

  it('has a label for every field of the form', () => {
    for (const field of Object.keys(formFrom(settings))) {
      expect(texts[`agentSettingsLabel_${field}`], field).toBeTruthy();
    }
  });

  it('has a hint for every field but the review mode, which explains each of its choices instead', () => {
    for (const field of Object.keys(formFrom(settings)).filter((f) => f !== 'reviewMode')) {
      expect(texts[`agentSettingsHint_${field}`], field).toBeTruthy();
    }
    for (const mode of REVIEW_MODES) {
      const key = reviewModeTextKey(mode);
      expect(key.startsWith(PREFIX), key).toBe(true);
      expect(texts[key.slice(PREFIX.length)], key).toBeTruthy();
      expect(texts[`${key.slice(PREFIX.length)}Hint`], `${key}Hint`).toBeTruthy();
    }
  });
});
