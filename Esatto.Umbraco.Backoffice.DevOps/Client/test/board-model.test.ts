import { describe, expect, it } from 'vitest';
import type { Board, Card, MoveResult } from '../src/api';
import { applyMove, cardCount, filterBoard, knownTags, locateCard, matchesMoveResult, normalizeTags, suggestTags } from '../src/board-model';

const card = (id: number, title = `Ticket ${id}`, tags: string[] = []): Card => ({ id, title, assigneeKey: null, assigneeName: null, tags, status: 'Open' });

/** A (id 10): 1 2 3   B (id 20): 4 5   C (id 30): empty */
const sample = (): Board => ({
  columns: [
    { id: 10, name: 'A', cards: [card(1), card(2), card(3)] },
    { id: 20, name: 'B', cards: [card(4), card(5)] },
    { id: 30, name: 'C', cards: [] },
  ],
});

const order = (board: Board, columnId: number) => board.columns.find((column) => column.id === columnId)!.cards.map((c) => c.id);

const deepFreeze = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

describe('locateCard', () => {
  it('gives the column and the place in it', () => {
    expect(locateCard(sample(), 3)).toEqual({ columnId: 10, index: 2 });
    expect(locateCard(sample(), 4)).toEqual({ columnId: 20, index: 0 });
  });

  it('gives undefined for a card that is not on the board', () => {
    expect(locateCard(sample(), 99)).toBeUndefined();
  });

  it('follows a card through applyMove', () => {
    expect(locateCard(applyMove(sample(), 1, 30, 0), 1)).toEqual({ columnId: 30, index: 0 });
  });
});

describe('applyMove', () => {
  it('moves a card to another column at an index', () => {
    const moved = applyMove(sample(), 2, 20, 1);

    expect(order(moved, 10)).toEqual([1, 3]);
    expect(order(moved, 20)).toEqual([4, 2, 5]);
    expect(order(moved, 30)).toEqual([]);
  });

  it('moves a card into an empty column', () => {
    const moved = applyMove(sample(), 5, 30, 0);

    expect(order(moved, 20)).toEqual([4]);
    expect(order(moved, 30)).toEqual([5]);
  });

  it('reorders within a column (down and up)', () => {
    // The index is where the card ends up, counted without the card itself, exactly as the server reads it.
    expect(order(applyMove(sample(), 1, 10, 2), 10)).toEqual([2, 3, 1]);
    expect(order(applyMove(sample(), 1, 10, 1), 10)).toEqual([2, 1, 3]);
    expect(order(applyMove(sample(), 3, 10, 0), 10)).toEqual([3, 1, 2]);
    expect(order(applyMove(sample(), 3, 10, 1), 10)).toEqual([1, 3, 2]);
  });

  it('clamps the index', () => {
    expect(order(applyMove(sample(), 1, 20, 99), 20)).toEqual([4, 5, 1]);
    expect(order(applyMove(sample(), 1, 20, -5), 20)).toEqual([1, 4, 5]);
    expect(order(applyMove(sample(), 1, 10, Number.MAX_SAFE_INTEGER), 10)).toEqual([2, 3, 1]);
  });

  it('treats a fractional or NaN index as the top rather than corrupting the column', () => {
    expect(order(applyMove(sample(), 1, 20, Number.NaN), 20)).toEqual([1, 4, 5]);
    expect(order(applyMove(sample(), 1, 20, 1.7), 20)).toEqual([4, 1, 5]);
  });

  it('ignores unknown ids and returns the same board', () => {
    const board = sample();

    expect(applyMove(board, 999, 20, 0)).toBe(board);
    expect(applyMove(board, 1, 999, 0)).toBe(board);
  });

  it('does not mutate its input', () => {
    const board = deepFreeze(sample());

    const moved = applyMove(board, 2, 20, 0);

    expect(moved).not.toBe(board);
    expect(order(board, 10)).toEqual([1, 2, 3]);
    expect(order(board, 20)).toEqual([4, 5]);
    expect(order(moved, 20)).toEqual([2, 4, 5]);
  });

  it('keeps every card exactly once', () => {
    const moved = applyMove(sample(), 3, 20, 1);

    expect(moved.columns.flatMap((column) => column.cards.map((c) => c.id)).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(cardCount(moved)).toBe(5);
  });
});

describe('matchesMoveResult', () => {
  const result = (...columns: [number, number[]][]): MoveResult => ({ columns: columns.map(([columnId, ticketIds]) => ({ columnId, ticketIds })) });

  it('is true when the server has the order the board shows, in both columns it touched', () => {
    const moved = applyMove(sample(), 1, 20, 1); // A: 2 3   B: 4 1 5
    expect(matchesMoveResult(moved, result([10, [2, 3]], [20, [4, 1, 5]]))).toBe(true);
  });

  it('is false when a colleague had put another card into the column, so the server order differs', () => {
    const moved = applyMove(sample(), 1, 20, 1); // we show B as 4 1 5; the server placed 1 among 4 9 5
    expect(matchesMoveResult(moved, result([10, [2, 3]], [20, [4, 9, 1, 5]]))).toBe(false);
  });

  it('is false when the same cards are in a different order', () => {
    expect(matchesMoveResult(sample(), result([10, [3, 2, 1]]))).toBe(false);
  });

  it('is false when a column the server mentions is not on the board', () => {
    expect(matchesMoveResult(sample(), result([99, [1]]))).toBe(false);
  });

  it('only looks at the columns the server mentions', () => {
    expect(matchesMoveResult(sample(), result([30, []]))).toBe(true);
  });
});

describe('filterBoard', () => {
  it('returns everything for an empty or blank query', () => {
    const board = sample();

    expect(filterBoard(board, '')).toBe(board);
    expect(filterBoard(board, '   ')).toBe(board);
  });

  it('matches title and tags ignoring case', () => {
    const board: Board = {
      columns: [
        { id: 10, name: 'A', cards: [card(1, 'Fix LOGIN page', ['ui']), card(2, 'Update docs', ['Bug']), card(3, 'Other')] },
        { id: 20, name: 'B', cards: [card(4, 'login again')] },
      ],
    };

    expect(order(filterBoard(board, 'login'), 10)).toEqual([1]);
    expect(order(filterBoard(board, 'login'), 20)).toEqual([4]);
    expect(order(filterBoard(board, 'BUG'), 10)).toEqual([2]);
    expect(order(filterBoard(board, '  ui '), 10)).toEqual([1]);
  });

  it('keeps the columns, even the ones with no match, so the layout does not jump', () => {
    const filtered = filterBoard(sample(), 'Ticket 4');

    expect(filtered.columns.map((column) => column.id)).toEqual([10, 20, 30]);
    expect(order(filtered, 10)).toEqual([]);
    expect(order(filtered, 20)).toEqual([4]);
  });

  it('#12 matches ticket 12 only, not 112 or a title containing 12', () => {
    const board: Board = {
      columns: [{ id: 10, name: 'A', cards: [card(12, 'Twelve'), card(112, 'One twelve'), card(5, 'Fix 12 things'), card(6, 'Tagged', ['12', '#12'])] }],
    };

    expect(order(filterBoard(board, '#12'), 10)).toEqual([12]);
    expect(order(filterBoard(board, ' #12 '), 10)).toEqual([12]);
    expect(order(filterBoard(board, '#112'), 10)).toEqual([112]);
    expect(order(filterBoard(board, '#99'), 10)).toEqual([]);
  });

  it('a # that is not followed only by digits is plain text', () => {
    const board: Board = { columns: [{ id: 10, name: 'A', cards: [card(1, 'Fix #abc now'), card(2, 'Other', ['#1x'])] }] };

    expect(order(filterBoard(board, '#abc'), 10)).toEqual([1]);
    expect(order(filterBoard(board, '#1x'), 10)).toEqual([2]);
    expect(order(filterBoard(board, '#'), 10)).toEqual([1, 2]);
  });

  it('treats ( [ .* as plain text and does not throw', () => {
    const board: Board = { columns: [{ id: 10, name: 'A', cards: [card(1, 'call f(x) [now]'), card(2, 'a.*b'), card(3, 'anything')] }] };

    for (const query of ['(', '[', '.*', '\\', '(?', '$^', '+', '?', '{1}', 'f(', '[now']) {
      expect(() => filterBoard(board, query)).not.toThrow();
    }
    expect(order(filterBoard(board, '('), 10)).toEqual([1]);
    expect(order(filterBoard(board, '['), 10)).toEqual([1]);
    expect(order(filterBoard(board, '.*'), 10)).toEqual([2]);
    expect(order(filterBoard(board, 'f(x)'), 10)).toEqual([1]);
  });

  it('does not mutate its input', () => {
    const board = deepFreeze(sample());

    expect(() => filterBoard(board, 'Ticket 1')).not.toThrow();
  });
});

describe('normalizeTags', () => {
  it('trims, dedupes ignoring case and caps at 20 tags of 30 characters', () => {
    expect(normalizeTags([' bug ', 'Bug', '', '   ', 'ui', 'BUG', 'Åtgärd', 'åtgärd'])).toEqual(['bug', 'ui', 'Åtgärd']);

    const many = Array.from({ length: 25 }, (_, index) => `tag${index}`);
    expect(normalizeTags(many)).toEqual(many.slice(0, 20));

    expect(normalizeTags(['x'.repeat(40)])).toEqual(['x'.repeat(30)]);
  });

  it('does not leave a trailing space where it cut a tag', () => {
    expect(normalizeTags([`${'x'.repeat(29)} tail`])).toEqual(['x'.repeat(29)]);
  });

  it('counts the cap after removing repeats', () => {
    const tags = [...Array.from({ length: 20 }, (_, index) => `tag${index}`), 'TAG0', ' tag1 '];

    expect(normalizeTags(tags)).toHaveLength(20);
  });

  it('does not mutate its input', () => {
    const input = deepFreeze([' a ', 'A']);

    expect(normalizeTags(input)).toEqual(['a']);
  });
});

describe('knownTags', () => {
  const tagged = (): Board => ({
    columns: [
      { id: 1, name: 'A', cards: [card(1, 't', ['bug', 'css']), card(2, 't', ['Bug', 'ui'])] },
      { id: 2, name: 'B', cards: [card(3, 't', ['css', 'bug']), card(4, 't', [])] },
    ],
  });

  it('lists each tag once, the most used first and then alphabetically', () => {
    expect(knownTags(tagged())).toEqual(['bug', 'css', 'ui']);
  });

  it('counts spellings that differ only by case as one tag and keeps the first spelling it sees', () => {
    expect(knownTags({ columns: [{ id: 1, name: 'A', cards: [card(1, 't', ['Bug']), card(2, 't', ['bug'])] }] })).toEqual(['Bug']);
  });

  it('is empty for a board without tags, and does not change the board', () => {
    expect(knownTags(sample())).toEqual([]);
    const frozen = deepFreeze(tagged());
    expect(() => knownTags(frozen)).not.toThrow();
  });
});

describe('suggestTags', () => {
  const known = ['bug', 'css', 'backend', 'ui', 'Cabbage'];

  it('without anything typed offers the most used ones first, up to the limit', () => {
    expect(suggestTags(known, [], '', 3)).toEqual(['bug', 'css', 'backend']);
  });

  it('puts tags that start with the text before tags that only contain it, ignoring case', () => {
    expect(suggestTags(known, [], 'B')).toEqual(['bug', 'backend', 'Cabbage']);
    expect(suggestTags(known, [], 'c')).toEqual(['css', 'Cabbage', 'backend']);
  });

  it('leaves out tags the ticket already has, whatever their case', () => {
    expect(suggestTags(known, ['BUG', 'Css'], '')).toEqual(['backend', 'ui', 'Cabbage']);
  });

  it('treats the typed text as text, never as a pattern', () => {
    expect(suggestTags(['a.b', 'axb'], [], 'a.')).toEqual(['a.b']);
    expect(suggestTags(known, [], '(')).toEqual([]);
  });

  it('ignores spaces around the text and gives nothing when nothing matches', () => {
    expect(suggestTags(known, [], '  ui ')).toEqual(['ui']);
    expect(suggestTags(known, [], 'zzz')).toEqual([]);
  });

  it('offers at most eight by default', () => {
    const many = Array.from({ length: 20 }, (_, i) => `tag${i}`);

    expect(suggestTags(many, [], '')).toHaveLength(8);
  });
});
