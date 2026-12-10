import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/lang/en';
import { NO_PRIORITY, PRIORITIES, isPriority, priorityHue, priorityTextKey, showsPriorityOnCard } from '../src/priority';

// The server's list is the authority (it refuses any other value), so the client's copy is checked against the C# source.
const constants = readFileSync(new URL('../../src/DevOpsConstants.cs', import.meta.url), 'utf8');
const serverNoPriority = Number(/NoPriority = (\d+);/.exec(constants)?.[1]);
const serverLevels = (/PriorityLevels = \[([^\]]+)\]/.exec(constants)?.[1] ?? '').split(',').map((item) => Number(item.trim()));

describe('priorities', () => {
  it('are the ones the server accepts, in the same order', () => {
    expect(serverLevels.length).toBeGreaterThan(1);
    expect([...PRIORITIES]).toEqual(serverLevels);
  });

  it('use the same value for "not set" as the server', () => {
    expect(NO_PRIORITY).toBe(serverNoPriority);
  });

  it('are 1 to 5, whole numbers above the "not set" value, in order, so the box lists them from the highest', () => {
    expect([...PRIORITIES]).toEqual([1, 2, 3, 4, 5]);
    for (const level of PRIORITIES) expect(level).toBeGreaterThan(NO_PRIORITY);
  });

  it('each have an English text, and the two ends say which is which', () => {
    const texts = en.esattoDevOps as Record<string, string>;
    for (const level of PRIORITIES) expect(texts[priorityTextKey(level).replace('esattoDevOps_', '')], String(level)).toBeTruthy();
    expect(texts.priorityLevel1).toMatch(/highest/i);
    expect(texts.priorityLevel5).toMatch(/lowest/i);
    for (const key of ['priorityLabel', 'priorityNone', 'priorityOnCard']) expect(texts[key], key).toBeTruthy();
  });
});

describe('isPriority', () => {
  it('recognises 1 to 5 and nothing else (not "not set", not a number outside, not a fraction)', () => {
    for (const level of PRIORITIES) expect(isPriority(level), String(level)).toBe(true);
    for (const other of [NO_PRIORITY, 6, 10, -1, 1.5, Number.NaN]) expect(isPriority(other), String(other)).toBe(false);
  });
});

describe('showsPriorityOnCard', () => {
  it('stays quiet for a card with no priority and shows every level', () => {
    expect(showsPriorityOnCard(NO_PRIORITY)).toBe(false);
    for (const level of PRIORITIES) expect(showsPriorityOnCard(level), String(level)).toBe(true);
  });
});

describe('priorityHue', () => {
  it('colours only the two most urgent levels, each its own hue in 0-359, and leaves the rest neutral', () => {
    const [first, second] = [priorityHue(1), priorityHue(2)];

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first).not.toBe(second);
    for (const hue of [first!, second!]) {
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
    for (const level of [3, 4, 5, NO_PRIORITY]) expect(priorityHue(level), String(level)).toBeNull();
  });
});
