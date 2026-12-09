// The board settings dialog's rows as plain data: moving a row, whether it may be deleted, the same name rules as the server, and
// the list to send. No Umbraco imports, so it is unit-tested.

import type { ColumnDraft } from './api';

/** One row of the dialog. `id` is null for a column added in the dialog and not saved yet. */
export interface ColumnRow {
  id: number | null;
  name: string;
  cardCount: number;
}

export type ColumnProblem = 'NameRequired' | 'NameTooLong' | 'NameNotUnique';

/** The server's limit (DevOpsConstants.ColumnNameMaxLength). */
export const COLUMN_NAME_MAX_LENGTH = 50;

/** The rows with the one at `from` moved so it sits at `to` (clamped into the list). An index that is not a row changes nothing. */
export function moveRow<T extends ColumnRow>(rows: T[], from: number, to: number): T[] {
  const copy = [...rows];
  if (!Number.isInteger(from) || from < 0 || from >= rows.length) return copy;

  const target = Math.min(Math.max(Math.trunc(to), 0), rows.length - 1);
  const [moving] = copy.splice(from, 1);
  copy.splice(target, 0, moving);
  return copy;
}

/** A column may be deleted only when it holds no cards, and never when it is the last one: a board needs at least one column. */
export function canDelete(row: ColumnRow, rows: ColumnRow[]): boolean {
  return row.cardCount === 0 && rows.length > 1;
}

/**
 * The problems the server would refuse, per row, so they can be shown next to the field: the name (without surrounding spaces) must
 * be 1 to 50 characters and unique ignoring case. A repeated name is flagged on the later rows. One problem per row at most.
 */
export function validateRows(rows: ColumnRow[]): { index: number; code: ColumnProblem }[] {
  const problems: { index: number; code: ColumnProblem }[] = [];
  const seen = new Set<string>();

  rows.forEach((row, index) => {
    const name = row.name.trim();
    if (name === '') problems.push({ index, code: 'NameRequired' });
    else if (name.length > COLUMN_NAME_MAX_LENGTH) problems.push({ index, code: 'NameTooLong' });
    else if (seen.has(name.toLowerCase())) problems.push({ index, code: 'NameNotUnique' });
    else seen.add(name.toLowerCase());
  });

  return problems;
}

export function toDrafts(rows: ColumnRow[]): ColumnDraft[] {
  return rows.map((row) => ({ id: row.id, name: row.name.trim() }));
}

/** True when saving `rows` would change the board: another list of columns, another order, or another name. */
export function isChanged(original: ColumnRow[], rows: ColumnRow[]): boolean {
  return (
    original.length !== rows.length ||
    original.some((before, index) => before.id !== rows[index].id || before.name.trim() !== rows[index].name.trim())
  );
}
