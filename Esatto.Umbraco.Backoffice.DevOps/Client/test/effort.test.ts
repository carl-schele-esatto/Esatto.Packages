import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/lang/en';
import { EFFORT_POINTS, NO_EFFORT, isEffortPoints, showsEffortOnCard } from '../src/effort';

// The server's scale is the authority (it refuses any other value), so the client's copy is checked against the C# source.
const constants = readFileSync(new URL('../../src/DevOpsConstants.cs', import.meta.url), 'utf8');
const serverNoEffort = Number(/NoEffort = (\d+);/.exec(constants)?.[1]);
const serverPoints = (/EffortPoints = \[([^\]]+)\]/.exec(constants)?.[1] ?? '').split(',').map((item) => Number(item.trim()));

describe('story points', () => {
  it('are the ones the server accepts, in the same order', () => {
    expect(serverPoints.length).toBeGreaterThan(1);
    expect([...EFFORT_POINTS]).toEqual(serverPoints);
  });

  it('use the same value for "not estimated" as the server', () => {
    expect(NO_EFFORT).toBe(serverNoEffort);
  });

  it('go up, are whole numbers above the "not estimated" value, so the order in the box is the order of the sizes', () => {
    for (const [index, points] of EFFORT_POINTS.entries()) {
      expect(Number.isInteger(points), String(points)).toBe(true);
      expect(points).toBeGreaterThan(NO_EFFORT);
      if (index > 0) expect(points).toBeGreaterThan(EFFORT_POINTS[index - 1]);
    }
  });

  it('are a scale of sizes and not hours: no label or text in the box says hours', () => {
    const texts = en.esattoDevOps as Record<string, string>;
    for (const key of ['effortLabel', 'effortNone', 'effortOnCard']) {
      expect(texts[key], key).toBeTruthy();
      expect(texts[key], key).not.toMatch(/hour|\bh\b|\bhrs?\b/i);
    }
  });
});

describe('isEffortPoints', () => {
  it('recognises each point value, and nothing else (not "not estimated", not a number between the steps, not a text)', () => {
    for (const points of EFFORT_POINTS) expect(isEffortPoints(points), String(points)).toBe(true);
    for (const other of [NO_EFFORT, 4, 6, 7, 14, -1, 1.5, Number.NaN]) expect(isEffortPoints(other), String(other)).toBe(false);
  });
});

describe('showsEffortOnCard', () => {
  it('stays quiet for a card that is not estimated and shows every estimate', () => {
    expect(showsEffortOnCard(NO_EFFORT)).toBe(false);
    for (const points of EFFORT_POINTS) expect(showsEffortOnCard(points), String(points)).toBe(true);
  });
});
