import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/lang/en';
import { DEFAULT_STATUS, STATUSES, isStatus, showsStatusOnCard, statusHue, statusTextKey } from '../src/status';

// The server's list is the authority (it refuses any other value), so the client's copy is checked against the C# source.
const constants = readFileSync(new URL('../../src/DevOpsConstants.cs', import.meta.url), 'utf8');
const serverDefault = /DefaultStatus = "([A-Za-z]+)"/.exec(constants)?.[1];
const serverStatuses = (/Statuses = \[([^\]]+)\]/.exec(constants)?.[1] ?? '')
  .split(',')
  .map((item) => item.trim())
  .map((item) => (item === 'DefaultStatus' ? serverDefault : item.replace(/"/g, '')));

describe('statuses', () => {
  it('are the ones the server accepts, in the same order', () => {
    expect(serverStatuses.length).toBeGreaterThan(1);
    expect([...STATUSES]).toEqual(serverStatuses);
    expect(DEFAULT_STATUS).toBe(serverDefault);
  });

  it('start with the default, so a new ticket reads as the first choice', () => {
    expect(STATUSES[0]).toBe(DEFAULT_STATUS);
  });

  it('each have an English text', () => {
    const texts = en.esattoDevOps as Record<string, string>;
    for (const status of STATUSES) {
      expect(texts[statusTextKey(status).replace('esattoDevOps_', '')], status).toBeTruthy();
    }
  });

  it('are recognised by isStatus, and nothing else is', () => {
    for (const status of STATUSES) expect(isStatus(status)).toBe(true);
    expect(isStatus('open')).toBe(false);
    expect(isStatus('')).toBe(false);
    expect(isStatus('Done')).toBe(false);
  });
});

describe('showsStatusOnCard', () => {
  it('stays quiet for the default status and speaks for every other', () => {
    expect(showsStatusOnCard(DEFAULT_STATUS)).toBe(false);
    for (const status of STATUSES.filter((s) => s !== DEFAULT_STATUS)) expect(showsStatusOnCard(status), status).toBe(true);
  });
});

describe('statusHue', () => {
  it('gives every status that shows on a card its own hue in 0-359, and the same one every time', () => {
    const shown = STATUSES.filter(showsStatusOnCard);
    const hues = shown.map(statusHue);

    expect(new Set(hues).size).toBe(shown.length);
    for (const hue of hues) {
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
    expect(statusHue(shown[0])).toBe(hues[0]);
  });
});
