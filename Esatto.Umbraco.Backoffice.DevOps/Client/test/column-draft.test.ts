import { describe, expect, it } from 'vitest';
import { canDelete, isChanged, moveRow, toDrafts, validateRows } from '../src/column-draft';
import type { ColumnRow } from '../src/column-draft';

const row = (id: number | null, name: string, cardCount = 0): ColumnRow => ({ id, name, cardCount });
const names = (rows: ColumnRow[]) => rows.map((r) => r.name);

const abc = (): ColumnRow[] => [row(1, 'A'), row(2, 'B'), row(3, 'C')];

describe('moveRow', () => {
  it('moves up and down and clamps at the ends', () => {
    expect(names(moveRow(abc(), 1, 0))).toEqual(['B', 'A', 'C']);
    expect(names(moveRow(abc(), 1, 2))).toEqual(['A', 'C', 'B']);
    expect(names(moveRow(abc(), 0, -1))).toEqual(['A', 'B', 'C']); // up from the top stays
    expect(names(moveRow(abc(), 2, 9))).toEqual(['A', 'B', 'C']); // down from the bottom stays
    expect(names(moveRow(abc(), 0, 9))).toEqual(['B', 'C', 'A']); // a far target lands at the end
  });

  it('gives the same order for an index that is not a row', () => {
    expect(names(moveRow(abc(), 7, 0))).toEqual(['A', 'B', 'C']);
    expect(names(moveRow(abc(), -1, 0))).toEqual(['A', 'B', 'C']);
  });

  it('does not change the rows it is given', () => {
    const rows = abc();
    moveRow(rows, 0, 2);

    expect(names(rows)).toEqual(['A', 'B', 'C']);
  });
});

describe('canDelete', () => {
  it('is false for a row with cards', () => {
    expect(canDelete(row(2, 'B', 3), abc())).toBe(false);
  });

  it('is false for the only row', () => {
    const only = row(1, 'A');

    expect(canDelete(only, [only])).toBe(false);
  });

  it('is true for an empty row when others remain, new rows included', () => {
    expect(canDelete(row(2, 'B'), abc())).toBe(true);
    expect(canDelete(row(null, 'New one'), [...abc(), row(null, 'New one')])).toBe(true);
  });
});

describe('validateRows', () => {
  it('is empty for a valid list', () => {
    expect(validateRows(abc())).toEqual([]);
  });

  it('flags a blank name, a 51-character name and a duplicate ignoring case and spaces', () => {
    const rows = [row(1, '   '), row(2, 'x'.repeat(51)), row(3, 'New'), row(4, ' new ')];

    expect(validateRows(rows)).toEqual([
      { index: 0, code: 'NameRequired' },
      { index: 1, code: 'NameTooLong' },
      { index: 3, code: 'NameNotUnique' },
    ]);
  });

  it('accepts exactly 50 characters, counted after trimming', () => {
    expect(validateRows([row(1, ` ${'x'.repeat(50)} `)])).toEqual([]);
  });

  it('treats Åtgärd and åtgärd as duplicates', () => {
    expect(validateRows([row(1, 'Åtgärd'), row(2, 'åtgärd')])).toEqual([{ index: 1, code: 'NameNotUnique' }]);
  });

  it('reports one problem per row: a blank name is not also a duplicate of another blank', () => {
    expect(validateRows([row(1, ''), row(2, '')])).toEqual([
      { index: 0, code: 'NameRequired' },
      { index: 1, code: 'NameRequired' },
    ]);
  });
});

describe('toDrafts', () => {
  it('trims names and keeps null ids for new rows', () => {
    expect(toDrafts([row(1, '  Todo '), row(null, ' Blocked'), row(3, 'Done', 2)])).toEqual([
      { id: 1, name: 'Todo' },
      { id: null, name: 'Blocked' },
      { id: 3, name: 'Done' },
    ]);
  });
});

describe('isChanged', () => {
  it('is false for the rows as they were', () => {
    expect(isChanged(abc(), abc())).toBe(false);
  });

  it('is false when only spaces around a name differ', () => {
    expect(isChanged(abc(), [row(1, ' A '), row(2, 'B'), row(3, 'C')])).toBe(false);
  });

  it('is true after a rename, a move, a delete or an added row', () => {
    expect(isChanged(abc(), [row(1, 'A'), row(2, 'Granskning'), row(3, 'C')])).toBe(true);
    expect(isChanged(abc(), moveRow(abc(), 0, 1))).toBe(true);
    expect(isChanged(abc(), abc().slice(0, 2))).toBe(true);
    expect(isChanged(abc(), [...abc(), row(null, '')])).toBe(true);
  });
});
