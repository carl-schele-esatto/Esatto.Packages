import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  KEY_MAX_LENGTH,
  LIMITS,
  REVIEW_MODES,
  SMOKE_PAGE_MAX_LENGTH,
  SMOKE_PAGES_MAX,
  WORKFLOW_PATTERN,
  canSave,
  formFrom,
  isDirty,
  keyIsUnreadable,
  problemsOf,
  requestFrom,
  reviewModeTextKey,
} from '../src/agent-settings';
import type { AgentForm, AgentSettings } from '../src/agent-settings';
import en from '../src/lang/en';

// The server's rules are the authority; the client's copy is checked against the C# source.
const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8');
const constants = read('../../src/AgentConstants.cs');
const rules = read('../../src/DeliveryRules.cs');
const number = (name: string): number => Number(new RegExp(`\\b${name} = ([\\d.]+)`).exec(constants)?.[1]);

const texts = en.esattoDevOps as Record<string, string>;
const textOf = (key: string): string | undefined => texts[key.replace('esattoDevOps_', '')];

const lindahls: AgentSettings = {
  saved: true,
  repository: 'esatto-ab/lindahls',
  appId: 123456,
  installationId: 7890123,
  hasKey: true,
  writerWorkflow: 'agent.yml',
  testRebuildWorkflow: 'test-rebuild.yml',
  testUrl: 'https://lindahls-test.example.com',
  siteUrl: 'https://lindahls.example.com',
  reviewMode: 'AlwaysAsk',
  maxParallel: 2,
  maxMinutes: 30,
  maxUsd: 5,
  rebuildBatchSeconds: 180,
  smokePages: '/\n/om-oss',
};

const fresh: AgentSettings = {
  saved: false,
  repository: '',
  appId: 0,
  installationId: 0,
  hasKey: false,
  writerWorkflow: 'agent.yml',
  testRebuildWorkflow: 'test-rebuild.yml',
  testUrl: '',
  siteUrl: '',
  reviewMode: 'AlwaysAsk',
  maxParallel: 2,
  maxMinutes: 30,
  maxUsd: 5,
  rebuildBatchSeconds: 180,
  smokePages: '/',
};

const filled = (settings: AgentSettings, change: Partial<AgentForm> = {}): AgentForm => ({ ...formFrom(settings), ...change });
const PEM = '-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----';

describe('the form and the server agree', () => {
  it('knows the limits the server enforces', () => {
    expect(LIMITS.maxParallel).toEqual({ min: number('MaxParallelMin'), max: number('MaxParallelMax') });
    expect(LIMITS.maxMinutes).toEqual({ min: number('MaxMinutesMin'), max: number('MaxMinutesMax') });
    expect(LIMITS.maxUsd).toEqual({ min: number('MaxUsdMin'), max: number('MaxUsdMax') });
    expect(LIMITS.rebuildBatchSeconds).toEqual({ min: number('RebuildBatchSecondsMin'), max: number('RebuildBatchSecondsMax') });
    expect(SMOKE_PAGES_MAX).toBe(number('SmokePagesMax'));
    expect(SMOKE_PAGE_MAX_LENGTH).toBe(number('SmokePageMaxLength'));
    expect(KEY_MAX_LENGTH).toBe(number('KeyMaxLength'));
  });

  it('knows the two review modes the server knows, the careful one first, each with a text', () => {
    const body = /enum AgentReviewMode\s*\{([\s\S]*?)\n\}/.exec(rules)?.[1] ?? '';
    const server = [...body.matchAll(/^\s{4}(\w+),?\s*$/gm)].map((match) => match[1]);

    expect(REVIEW_MODES).toEqual(['AlwaysAsk', 'RiskyOnly']);
    expect([...REVIEW_MODES].sort()).toEqual([...server].sort());
    for (const mode of REVIEW_MODES) {
      expect(textOf(reviewModeTextKey(mode)), mode).toBeTruthy();
      expect(textOf(`${reviewModeTextKey(mode)}Hint`), `${mode} hint`).toBeTruthy();
    }
  });

  it('checks a workflow with the server s pattern', () => {
    const server = /WorkflowFilePattern = @"([^"]+)"/.exec(constants)?.[1] ?? '';

    expect(WORKFLOW_PATTERN.source).toBe(server.replace('\\z', '$'));
  });
});

describe('the form', () => {
  it('starts from what the server says, as text, with the private key box empty', () => {
    expect(formFrom(lindahls)).toEqual({
      repository: 'esatto-ab/lindahls',
      appId: '123456',
      installationId: '7890123',
      privateKey: '',
      writerWorkflow: 'agent.yml',
      testRebuildWorkflow: 'test-rebuild.yml',
      testUrl: 'https://lindahls-test.example.com',
      siteUrl: 'https://lindahls.example.com',
      reviewMode: 'AlwaysAsk',
      maxParallel: '2',
      maxMinutes: '30',
      maxUsd: '5',
      rebuildBatchSeconds: '180',
      smokePages: '/\n/om-oss',
    });
  });

  it('shows no id for a form that has not been saved yet', () => {
    expect(formFrom(fresh).appId).toBe('');
    expect(formFrom(fresh).installationId).toBe('');
  });

  it('sends a blank private key as null, which keeps the saved one, and a typed one as it is', () => {
    expect(requestFrom(filled(lindahls)).privateKey).toBeNull();
    expect(requestFrom(filled(lindahls, { privateKey: '   \n' })).privateKey).toBeNull();
    expect(requestFrom(filled(lindahls, { privateKey: PEM })).privateKey).toBe(PEM);
  });

  it('sends numbers as numbers, trims the text, and takes a decimal comma', () => {
    const request = requestFrom(
      filled(lindahls, { repository: ' esatto-ab/lindahls ', appId: ' 42 ', maxUsd: '2,5', maxParallel: ' 3', smokePages: ' / \n\n/kontakt ' }),
    );

    expect(request).toMatchObject({ repository: 'esatto-ab/lindahls', appId: 42, maxUsd: 2.5, maxParallel: 3 });
    expect(request.smokePages).toBe(' / \n\n/kontakt '.trim());
  });
});

describe('what can be saved', () => {
  it('a form made from good settings can', () => {
    expect(canSave(filled(lindahls), lindahls)).toBe(true);
    expect(problemsOf(filled(lindahls), lindahls)).toEqual([]);
  });

  it('a form that has never been saved needs a key', () => {
    const form = filled(fresh, { repository: 'esatto-ab/lindahls', appId: '1', installationId: '2', testUrl: 'https://t.example.com', siteUrl: 'https://s.example.com' });

    expect(canSave(form, fresh)).toBe(false);
    expect(problemsOf(form, fresh)).toContain('privateKey');
    expect(canSave({ ...form, privateKey: PEM }, fresh)).toBe(true);
  });

  it('a saved key that can no longer be read has to be typed again, and is the one case where a blank key box is a problem after saving', () => {
    const unreadable = { ...lindahls, hasKey: false };

    expect(keyIsUnreadable(unreadable)).toBe(true);
    expect(keyIsUnreadable(lindahls)).toBe(false);
    expect(keyIsUnreadable(fresh)).toBe(false);
    expect(problemsOf(filled(unreadable), unreadable)).toContain('privateKey');
  });

  it('a key that is not a key is not sent, and neither is one that is too long', () => {
    expect(problemsOf(filled(lindahls, { privateKey: 'hunter2' }), lindahls)).toContain('privateKey');
    expect(problemsOf(filled(lindahls, { privateKey: PEM.replace('RSA PRIVATE', 'PUBLIC') }), lindahls)).toContain('privateKey');
    expect(problemsOf(filled(lindahls, { privateKey: PEM }), lindahls)).not.toContain('privateKey');
    expect(problemsOf(filled(lindahls, { privateKey: PEM + 'x'.repeat(KEY_MAX_LENGTH) }), lindahls)).toContain('privateKey');
  });

  it.each([
    ['repository', 'lindahls'],
    ['repository', 'esatto-ab/lindahls/extra'],
    ['repository', 'esatto-ab/..'],
    ['repository', 'esatto ab/lindahls'],
    ['appId', '0'],
    ['appId', 'abc'],
    ['appId', '1.5'],
    ['installationId', ''],
    ['testUrl', 'http://t.example.com'],
    ['testUrl', 'https://user:pw@t.example.com'],
    ['testUrl', 'https://t.example.com/?x=1'],
    ['testUrl', 'https://t.example.com/#top'],
    ['testUrl', 'https://t .example.com'],
    ['siteUrl', 'lindahls.example.com'],
    ['writerWorkflow', 'agent.yaml'],
    ['writerWorkflow', '../agent.yml'],
    ['writerWorkflow', '.github/workflows/agent.yml'],
    ['testRebuildWorkflow', 'test rebuild.yml'],
    ['reviewMode', 'Never'],
    ['maxParallel', '0'],
    ['maxParallel', '11'],
    ['maxMinutes', '4'],
    ['maxMinutes', '241'],
    ['maxUsd', '0.4'],
    ['maxUsd', '100.5'],
    ['maxUsd', 'free'],
    ['rebuildBatchSeconds', '29'],
    ['rebuildBatchSeconds', '1801'],
    ['smokePages', 'om-oss'],
    ['smokePages', '//evil.example.com'],
    ['smokePages', '/a b'],
    ['smokePages', '/a\\b'],
  ])('is refused before it is sent: %s = %s', (field, value) => {
    const form = filled(lindahls, { [field]: value });

    expect(problemsOf(form, lindahls), `${field}=${value}`).toContain(field);
    expect(canSave(form, lindahls)).toBe(false);
  });

  it.each([
    ['maxParallel', '1'],
    ['maxParallel', '10'],
    ['maxMinutes', '5'],
    ['maxMinutes', '240'],
    ['maxUsd', '0.5'],
    ['maxUsd', '100'],
    ['rebuildBatchSeconds', '30'],
    ['rebuildBatchSeconds', '1800'],
    ['repository', 'a/b'],
    ['repository', 'esatto-ab/lindahls.dev_2'],
    ['siteUrl', 'https://lindahls.example.com/'],
    ['testUrl', 'https://localhost:5001'],
    ['writerWorkflow', 'agent-2.yml'],
    ['reviewMode', 'RiskyOnly'],
    ['smokePages', ''],
    ['smokePages', '/\n/en/om-oss'],
  ])('is accepted at its edge: %s = %s', (field, value) => {
    expect(problemsOf(filled(lindahls, { [field]: value }), lindahls), `${field}=${value}`).toEqual([]);
  });

  it('smoke pages: at most 20, each at most 200 characters', () => {
    const pages = (count: number) => Array.from({ length: count }, (_, index) => `/page-${index}`).join('\n');

    expect(problemsOf(filled(lindahls, { smokePages: pages(SMOKE_PAGES_MAX) }), lindahls)).toEqual([]);
    expect(problemsOf(filled(lindahls, { smokePages: pages(SMOKE_PAGES_MAX + 1) }), lindahls)).toContain('smokePages');
    expect(problemsOf(filled(lindahls, { smokePages: '/' + 'x'.repeat(SMOKE_PAGE_MAX_LENGTH - 1) }), lindahls)).toEqual([]);
    expect(problemsOf(filled(lindahls, { smokePages: '/' + 'x'.repeat(SMOKE_PAGE_MAX_LENGTH) }), lindahls)).toContain('smokePages');
    expect(problemsOf(filled(lindahls, { smokePages: '/a\n/a\n\n/a' }), lindahls)).toEqual([]); // repeats and blank lines are dropped by the server
  });

  it('every problem has a text', () => {
    const everything = problemsOf(
      filled(fresh, { repository: 'x', appId: '0', installationId: '0', testUrl: 'x', siteUrl: 'x', writerWorkflow: 'x', testRebuildWorkflow: 'x', reviewMode: 'x', maxParallel: '0', maxMinutes: '0', maxUsd: '0', rebuildBatchSeconds: '0', smokePages: 'x', privateKey: 'x' }),
      fresh,
    );

    expect(everything.length).toBe(14);
    for (const problem of everything) expect(textOf(`esattoDevOps_agentSettingsProblem_${problem}`), problem).toBeTruthy();
  });
});

describe('what has changed', () => {
  it('nothing, for a form made from what the server says', () => {
    expect(isDirty(filled(lindahls), lindahls)).toBe(false);
  });

  it('a typed key counts, and so does any field; spaces around the text do not', () => {
    expect(isDirty(filled(lindahls, { privateKey: PEM }), lindahls)).toBe(true);
    expect(isDirty(filled(lindahls, { maxParallel: '3' }), lindahls)).toBe(true);
    expect(isDirty(filled(lindahls, { reviewMode: 'RiskyOnly' }), lindahls)).toBe(true);
    expect(isDirty(filled(lindahls, { repository: ' esatto-ab/lindahls ' }), lindahls)).toBe(false);
    expect(isDirty(filled(lindahls, { smokePages: '/\n/om-oss\n' }), lindahls)).toBe(false);
  });
});
