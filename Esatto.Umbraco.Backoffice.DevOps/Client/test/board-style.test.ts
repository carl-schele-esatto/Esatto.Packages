import { describe, expect, it } from 'vitest';
import { ACCENTS, accentFor, hueOf, initialsOf } from '../src/board-style';

describe('accentFor', () => {
  it('gives the default columns four different colours, in order', () => {
    const colours = [0, 1, 2, 3].map(accentFor);
    expect(new Set(colours).size).toBe(4);
    expect(colours).toEqual(ACCENTS.slice(0, 4));
  });

  it('starts over after the last colour and copes with a negative index', () => {
    expect(accentFor(ACCENTS.length)).toBe(accentFor(0));
    expect(accentFor(ACCENTS.length + 2)).toBe(accentFor(2));
    expect(accentFor(-1)).toBe(ACCENTS[ACCENTS.length - 1]);
  });
});

describe('hueOf', () => {
  it('is the same every time for the same text', () => {
    expect(hueOf('bug')).toBe(hueOf('bug'));
  });

  it('ignores case and surrounding spaces, so a tag keeps its colour when respelled', () => {
    expect(hueOf('Bug')).toBe(hueOf('bug'));
    expect(hueOf('  bug ')).toBe(hueOf('bug'));
  });

  it('stays a whole number of degrees in 0-359 for any text, even an empty or non-latin one', () => {
    for (const text of ['', 'a', 'Åtgärd', '日本語', '😀', 'x'.repeat(500)]) {
      const hue = hueOf(text);
      expect(Number.isInteger(hue)).toBe(true);
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
    }
  });

  it('spreads different texts over different hues', () => {
    const hues = new Set(['bug', 'feature', 'design', 'urgent', 'backend', 'frontend', 'docs', 'ops'].map(hueOf));
    expect(hues.size).toBeGreaterThanOrEqual(6);
  });
});

describe('initialsOf', () => {
  it('is the first letter of the first and the last name, in capitals', () => {
    expect(initialsOf('Ada Lovelace')).toBe('AL');
    expect(initialsOf('carl schéle')).toBe('CS');
    expect(initialsOf('Anna Maria Svensson')).toBe('AS');
  });

  it('is one letter for one name, and ignores extra spaces', () => {
    expect(initialsOf('ada')).toBe('A');
    expect(initialsOf('  Ada   Lovelace  ')).toBe('AL');
  });

  it('handles Swedish letters and does not split a character made of two code units', () => {
    expect(initialsOf('Åsa Öberg')).toBe('ÅÖ');
    expect(initialsOf('😀 Smith')).toBe('😀S');
  });

  it('is a question mark when there is no name', () => {
    expect(initialsOf('')).toBe('?');
    expect(initialsOf('   ')).toBe('?');
  });
});
