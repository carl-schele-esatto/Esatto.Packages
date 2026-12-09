import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/lang/en';
import {
  TICTAC_STATES,
  canRetry,
  hasWorkInProgress,
  isCodeAcceptable,
  optionsAreChanged,
  refreshDelayMs,
  stateHue,
  stateTextKey,
  type TicTacActivity,
} from '../src/tictac';

// The server's list of states is the authority; the client's copy is checked against the C# source.
const constants = readFileSync(new URL('../../src/TicTacConstants.cs', import.meta.url), 'utf8');
const serverStates = [...constants.matchAll(/public const string (\w+) = "(\w+)";\s*$/gm)]
  .filter((match) => /^(Pending|Creating|Failed|Created)$/.test(match[1]))
  .map((match) => match[2]);
const serverMaxCode = Number(/MaxCodeLength = (\d+);/.exec(constants)?.[1]);

const row = (state: string): TicTacActivity => ({
  id: 1,
  ticketId: 7,
  ticketTitle: 'Fix it',
  name: '7 - Fix it',
  activityId: null,
  projectName: 'Project',
  state,
  error: null,
  createdUtc: '2026-12-09T10:00:00Z',
  changedUtc: '2026-12-09T10:00:00Z',
});

describe('the states', () => {
  it('are the ones the server writes', () => {
    expect(serverStates.length).toBe(4);
    expect([...TICTAC_STATES].sort()).toEqual([...serverStates].sort());
  });

  it('each have an English text', () => {
    const texts = en.esattoDevOps as Record<string, string>;
    for (const state of TICTAC_STATES) {
      expect(texts[stateTextKey(state).replace('esattoDevOps_', '')], state).toBeTruthy();
    }
  });

  it('give an unknown state a text key of its own, not a crash', () => {
    expect(stateTextKey('Whatever')).toBe('esattoDevOps_tictacState_unknown');
    expect(stateHue('Whatever')).toBeTypeOf('number');
  });

  it('have a hue each: green for created, red for failed', () => {
    for (const state of TICTAC_STATES) expect(stateHue(state), state).toBeTypeOf('number');
    expect(stateHue('Created')).toBe(150);
    expect(stateHue('Failed')).toBe(2);
  });
});

describe('what can be done to a row', () => {
  it('can retry only a row that failed', () => {
    expect(canRetry(row('Failed'))).toBe(true);
    for (const state of ['Pending', 'Creating', 'Created']) expect(canRetry(row(state)), state).toBe(false);
  });

  it('knows work is in progress while a row waits or is being made', () => {
    expect(hasWorkInProgress([])).toBe(false);
    expect(hasWorkInProgress([row('Created'), row('Failed')])).toBe(false);
    expect(hasWorkInProgress([row('Created'), row('Pending')])).toBe(true);
    expect(hasWorkInProgress([row('Creating')])).toBe(true);
  });
});

describe('how soon the list looks again', () => {
  it('is quick while a row waits or is being made, and slow otherwise', () => {
    const quick = refreshDelayMs([row('Created'), row('Pending')]);
    const slow = refreshDelayMs([row('Created')]);

    expect(quick).toBeLessThanOrEqual(5000);
    expect(slow).toBeGreaterThanOrEqual(10000);
    expect(refreshDelayMs([])).toBe(slow);
    expect(refreshDelayMs([row('Creating')])).toBe(quick);
  });
});

describe('the options', () => {
  const saved = { enabled: true, projectId: 'p1' };

  it('are unchanged when the form shows what is saved', () => {
    expect(optionsAreChanged(saved, { enabled: true, projectId: 'p1' })).toBe(false);
  });

  it('are changed by the switch or by the project', () => {
    expect(optionsAreChanged(saved, { enabled: false, projectId: 'p1' })).toBe(true);
    expect(optionsAreChanged(saved, { enabled: true, projectId: 'p2' })).toBe(true);
  });

  it('count no project and an empty project as the same', () => {
    expect(optionsAreChanged({ enabled: false, projectId: null }, { enabled: false, projectId: '' })).toBe(false);
  });
});

describe('the code the form sends', () => {
  it('is not accepted when empty, blank or longer than the server takes', () => {
    expect(isCodeAcceptable('')).toBe(false);
    expect(isCodeAcceptable('   ')).toBe(false);
    expect(isCodeAcceptable('abc')).toBe(true);
    expect(isCodeAcceptable('a'.repeat(serverMaxCode))).toBe(true);
    expect(isCodeAcceptable('a'.repeat(serverMaxCode + 1))).toBe(false);
  });
});
