import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AGENT_ACTIONS,
  AGENT_STATES,
  CONFLICT_REASON_PREFIX,
  DEPLOY_FAILED_REASON,
  NEEDS_CHANGES_MAX_LENGTH,
  NEEDS_DECISION_REASON,
  availableActions,
  handLabelKey,
  indexRuns,
  isWebAddress,
  needsChangesValid,
  runForRole,
  showsDeliverySection,
  stateLabelKey,
  stateTone,
  testLinksOf,
} from '../src/agent';
import type { AgentRun } from '../src/agent';
import en from '../src/lang/en';
import sv from '../src/lang/sv';

// The server's words are the authority; the client's copy is checked against the C# source.
const read = (relative: string): string => readFileSync(new URL(relative, import.meta.url), 'utf8');
const constants = read('../../src/AgentConstants.cs');
const rules = read('../../src/DeliveryRules.cs');
const devOpsConstants = read('../../src/DevOpsConstants.cs');

const classBody = (source: string, name: string): string => new RegExp(`static class ${name}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(source)?.[1] ?? '';
const stringConstants = (body: string): Record<string, string> =>
  Object.fromEntries([...body.matchAll(/public const string (\w+) = "((?:[^"\\]|\\.)*)";/g)].map((match) => [match[1], match[2]]));

const serverStates = Object.values(stringConstants(classBody(constants, 'AgentStates')));
const serverReasons = stringConstants(classBody(constants, 'AgentReasons'));
const serverRules = stringConstants(rules);

const texts = en.esattoDevOps as Record<string, string>;
const swedish = sv.esattoDevOps as Record<string, string>;
const textOf = (key: string): string | undefined => texts[key.replace('esattoDevOps_', '')];
const swedishOf = (key: string): string | undefined => swedish[key.replace('esattoDevOps_', '')];

const run = (state: string, extra: Partial<AgentRun> = {}): AgentRun => ({
  runId: 1,
  ticketId: 7,
  state,
  reason: null,
  prNumber: 12,
  prUrl: 'https://github.com/esatto-ab/lindahls/pull/12',
  summarySv: 'Rubriken på startsidan är ändrad.',
  testLinks: ['https://test.example.com/'],
  clientOk: false,
  costUsd: 0.42,
  merging: false,
  ...extra,
});

describe('the states', () => {
  it('are the ones the server writes, in the order of a change on its way', () => {
    expect([...AGENT_STATES].sort()).toEqual([...serverStates].sort());
    expect(AGENT_STATES.length).toBe(9);
  });

  it('each have a label in English and one in Swedish, and an unknown state gets a neutral label in both rather than a crash', () => {
    for (const state of AGENT_STATES) {
      expect(textOf(stateLabelKey(state)), `${state} (en)`).toBeTruthy();
      expect(swedishOf(stateLabelKey(state)), `${state} (sv)`).toBeTruthy();
    }
    expect(stateLabelKey('Whatever')).toBe('esattoDevOps_agentState_unknown');
    expect(textOf(stateLabelKey('Whatever'))).toBeTruthy();
    expect(swedishOf(stateLabelKey('Whatever'))).toBeTruthy();
  });

  it('are told apart by tone: waiting for the client is the one that asks for attention, live is good, failed is bad', () => {
    expect(stateTone('OnTest')).toBe('attention');
    expect(stateTone('Live')).toBe('good');
    expect(stateTone('Failed')).toBe('bad');
    for (const state of ['Working', 'InReview', 'Deploying']) expect(stateTone(state), state).toBe('busy');
    for (const state of ['Queued', 'NeedsChanges', 'Held', 'Whatever']) expect(stateTone(state), state).toBe('quiet');
  });
});

describe('the sentences the client has to know are the server s', () => {
  it('"needs an Esatto decision", "the deploy failed" and the start of a conflict reason', () => {
    expect(NEEDS_DECISION_REASON).toBe(serverRules.NeedsDecision);
    expect(DEPLOY_FAILED_REASON).toBe(serverRules.DeployFailed);
    expect(constants).toContain(`StartsWith("${CONFLICT_REASON_PREFIX}"`);
    expect(serverReasons.ConflictsWithMain.startsWith(CONFLICT_REASON_PREFIX.trim())).toBe(true);
  });

  it('the longest "needs changes" text is the longest comment less what the server puts in front of it', () => {
    const commentMax = Number(/CommentMaxLength = ([\d_]+);/.exec(devOpsConstants)?.[1]?.replace(/_/g, ''));
    const prefix = /NeedsChangesPrefix = "([^"]*)";/.exec(constants)?.[1] ?? '';
    expect(NEEDS_CHANGES_MAX_LENGTH).toBe(commentMax - prefix.length);
  });
});

describe('the actions a person is offered', () => {
  it('are named as the server names them', () => {
    expect([...AGENT_ACTIONS]).toEqual(['hand', 'approve', 'needsChanges', 'allowTest', 'takeOff']);
  });

  it('a client gets approve and needs-changes on a change on Test, and nothing else, ever', () => {
    expect(availableActions(run('OnTest'), false)).toEqual(['approve', 'needsChanges']);

    for (const state of AGENT_STATES.filter((state) => state !== 'OnTest')) {
      expect(availableActions(run(state), false), state).toEqual([]);
    }
    expect(availableActions(null, false)).toEqual([]);
    expect(availableActions(run('InReview', { reason: NEEDS_DECISION_REASON }), false)).toEqual([]);
    expect(availableActions(run('Held'), false)).toEqual([]);
  });

  it('a client who has said OK is not offered the OK again but can still send the change back', () => {
    expect(availableActions(run('OnTest', { clientOk: true }), false)).toEqual(['needsChanges']);
  });

  it('nobody can approve or send back a change that is being merged, and Esatto cannot take it off Test then either', () => {
    expect(availableActions(run('OnTest', { merging: true, clientOk: true }), false)).toEqual([]);
    expect(availableActions(run('OnTest', { merging: true }), false)).toEqual([]);
    expect(availableActions(run('OnTest', { merging: true }), true)).toEqual([]);
  });

  it('Esatto can hand over a ticket that has no run, or whose run is over', () => {
    expect(availableActions(null, true)).toEqual(['hand']);
    for (const state of ['Live', 'Failed', 'NeedsChanges']) expect(availableActions(run(state), true), state).toEqual(['hand']);
  });

  it('Esatto cannot hand over a ticket whose run is going', () => {
    for (const state of ['Queued', 'Working', 'InReview', 'Deploying']) {
      expect(availableActions(run(state, { reason: 'dispatching' }), true), state).not.toContain('hand');
    }
    expect(availableActions(run('OnTest'), true)).not.toContain('hand');
  });

  it('Esatto can rerun a run that nothing will move: one on hold, one waiting out a clash, one whose deploy failed', () => {
    expect(availableActions(run('Held'), true)).toEqual(['hand']);
    expect(availableActions(run('Queued', { reason: 'conflicts with #12' }), true)).toEqual(['hand']);
    expect(availableActions(run('Queued', { reason: serverReasons.ConflictsWithMain }), true)).toEqual(['hand']);
    expect(availableActions(run('Deploying', { reason: DEPLOY_FAILED_REASON }), true)).toEqual(['hand']);
  });

  it('a queued run that waits for a free agent, and a deploy that is only late, are not rerun', () => {
    expect(availableActions(run('Queued', { reason: serverReasons.WaitingForAgent }), true)).toEqual([]);
    expect(availableActions(run('Deploying', { reason: serverRules.DeployLate }), true)).toEqual([]);
    expect(availableActions(run('Deploying'), true)).toEqual([]);
  });

  it('Esatto can take a change off Test while it is in review or on Test, and is offered the client actions too', () => {
    expect(availableActions(run('OnTest'), true)).toEqual(['approve', 'needsChanges', 'takeOff']);
    expect(availableActions(run('OnTest', { clientOk: true }), true)).toEqual(['needsChanges', 'takeOff']);
    expect(availableActions(run('InReview'), true)).toEqual(['takeOff']);
  });

  it('Esatto can let a change that needs a decision onto Test, and only that one', () => {
    expect(availableActions(run('InReview', { reason: NEEDS_DECISION_REASON }), true)).toEqual(['allowTest', 'takeOff']);
    expect(availableActions(run('InReview', { reason: 'something else' }), true)).toEqual(['takeOff']);
    expect(availableActions(run('Working', { reason: NEEDS_DECISION_REASON }), true)).toEqual([]);
  });

  it('a run with a state this client does not know offers nothing', () => {
    expect(availableActions(run('Whatever'), true)).toEqual([]);
    expect(availableActions(run('Whatever'), false)).toEqual([]);
  });

  it('the hand-over button says "rerun" when there was a run before', () => {
    expect(handLabelKey(null)).toBe('esattoDevOps_agentHand');
    expect(handLabelKey(run('Held'))).toBe('esattoDevOps_agentRerun');
    expect(textOf('esattoDevOps_agentHand')).toBeTruthy();
    expect(textOf('esattoDevOps_agentRerun')).toBeTruthy();
  });
});

describe('what a client is shown of a run', () => {
  it('has no pull request, no link to one, no cost and none of the reason that is about the machinery', () => {
    const shown = runForRole(run('OnTest', { reason: 'GitHub answered 502' }), false);

    expect(shown.prNumber).toBeNull();
    expect(shown.prUrl).toBeNull();
    expect(shown.costUsd).toBeNull();
    expect(shown.summarySv).toBe('Rubriken på startsidan är ändrad.');
    expect(shown.testLinks).toEqual(['https://test.example.com/']);
  });

  it('keeps everything for Esatto', () => {
    const everything = run('OnTest', { reason: 'GitHub answered 502' });

    expect(runForRole(everything, true)).toEqual(everything);
  });

  it('the delivery section is Esatto s, always, and a client s only once there is a run', () => {
    expect(showsDeliverySection(null, true)).toBe(true);
    expect(showsDeliverySection(null, false)).toBe(false);
    expect(showsDeliverySection(run('Working'), false)).toBe(true);
    expect(showsDeliverySection(run('Working'), true)).toBe(true);
  });

  it('links to Test are web addresses only, and at most ten', () => {
    const many = Array.from({ length: 14 }, (_, index) => `https://test.example.com/p${index}`);

    expect(testLinksOf(run('OnTest', { testLinks: ['javascript:alert(1)', 'https://a.example.com/', 'data:text/html,x', 'http://b.example.com/', 'not a link'] }))).toEqual([
      'https://a.example.com/',
      'http://b.example.com/',
    ]);
    expect(testLinksOf(run('OnTest', { testLinks: many }))).toHaveLength(10);
    expect(testLinksOf(run('Working', { testLinks: [] }))).toEqual([]);
  });
});

describe('an address from the server', () => {
  it('is only linked when it is a web address', () => {
    expect(isWebAddress('https://github.com/esatto-ab/lindahls/pull/12')).toBe(true);
    expect(isWebAddress('http://test.example.com/')).toBe(true);
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example.com', 'https://a.example.com/x y', '', 'ftp://x.example.com/']) {
      expect(isWebAddress(bad), bad).toBe(false);
    }
  });
});

describe('the runs of a board', () => {
  it('are found by ticket, and when the server sends two for one ticket the newer run is the one shown', () => {
    const runs = [run('Working', { ticketId: 1, runId: 4 }), run('Live', { ticketId: 2, runId: 3 }), run('Failed', { ticketId: 1, runId: 2 })];

    const byTicket = indexRuns(runs);

    expect(Object.keys(byTicket).sort()).toEqual(['1', '2']);
    expect(byTicket[1].state).toBe('Working');
    expect(byTicket[2].state).toBe('Live');
    expect(indexRuns([])).toEqual({});
  });
});

describe('what the client writes when a change is not right', () => {
  it('has to say something, and not more than the ticket thread takes', () => {
    expect(needsChangesValid('')).toBe(false);
    expect(needsChangesValid('   \n ')).toBe(false);
    expect(needsChangesValid('Knappen ska vara blå')).toBe(true);
    expect(needsChangesValid('x'.repeat(NEEDS_CHANGES_MAX_LENGTH))).toBe(true);
    expect(needsChangesValid('x'.repeat(NEEDS_CHANGES_MAX_LENGTH + 1))).toBe(false);
    expect(needsChangesValid(` ${'x'.repeat(NEEDS_CHANGES_MAX_LENGTH)} `)).toBe(true); // the server trims it
  });
});

describe('the Swedish texts', () => {
  // The settings and the status of the loop are Esatto s; the rest of the agent texts are the client s and must be in Swedish too.
  const esattoOnly = /^agent(Settings|Status)/;

  it('cover every agent text the client can see, and say nothing the English texts do not', () => {
    const clientKeys = Object.keys(texts).filter((key) => key.startsWith('agent') && !esattoOnly.test(key));

    expect(clientKeys.length).toBeGreaterThan(15);
    for (const key of clientKeys) expect(swedish[key], key).toBeTruthy();
    for (const key of Object.keys(swedish)) expect(texts[key], `${key} is not in English`).toBeTruthy();
  });

  it('are not the English texts over again', () => {
    for (const [key, text] of Object.entries(swedish)) {
      if (key === 'agentState_Live') continue; // "Live" is the same word
      expect(text, key).not.toBe(texts[key]);
    }
  });
});
