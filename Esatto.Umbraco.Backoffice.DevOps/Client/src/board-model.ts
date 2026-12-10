// The board as the client holds it, and the three things done to it without a server: moving a card (so a drop looks instant before
// the server answers), filtering, and tidying tags. Pure functions; none changes what it is given.

import type { Board, Card, MoveResult } from './api';

const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 30;

/** Where a card is: its column and its place in it. */
export interface CardPlace {
  columnId: number;
  index: number;
}

/** The column and place of a card, or undefined when it is not on the board. */
export function locateCard(board: Board, ticketId: number): CardPlace | undefined {
  for (const column of board.columns) {
    const index = column.cards.findIndex((card) => card.id === ticketId);
    if (index !== -1) return { columnId: column.id, index };
  }
  return undefined;
}

const clampIndex = (index: number, length: number) => (Number.isNaN(index) ? 0 : Math.min(Math.max(Math.trunc(index), 0), length));

/**
 * The board with the card moved to `toIndex` of the column. `toIndex` is where the card ends up, counted without the card itself
 * (the same reading as the server's Move), and is clamped into the column. An unknown card or column gives the same board back.
 */
export function applyMove(board: Board, ticketId: number, toColumnId: number, toIndex: number): Board {
  const source = board.columns.find((column) => column.cards.some((card) => card.id === ticketId));
  const target = board.columns.find((column) => column.id === toColumnId);
  if (!source || !target) return board;

  const moving = source.cards.find((card) => card.id === ticketId) as Card;
  const without = (cards: Card[]) => cards.filter((card) => card.id !== ticketId);

  return {
    columns: board.columns.map((column) => {
      let cards = column.cards;
      if (column.id === source.id) cards = without(cards);
      if (column.id === target.id) {
        const index = clampIndex(toIndex, cards.length);
        cards = [...cards.slice(0, index), moving, ...cards.slice(index)];
      }
      return cards === column.cards ? column : { ...column, cards };
    }),
  };
}

/**
 * Whether the board shows, in every column the server names, exactly the cards in the order the server says. After a move the server
 * answers with the order it ended up with; it differs from what we showed when someone else had changed that column in the meantime
 * (the drop was counted in a list that was already out of date), and then the board has to be fetched again.
 */
export function matchesMoveResult(board: Board, result: MoveResult): boolean {
  return result.columns.every(({ columnId, ticketIds }) => {
    const column = board.columns.find((candidate) => candidate.id === columnId);
    return !!column && column.cards.length === ticketIds.length && column.cards.every((card, index) => card.id === ticketIds[index]);
  });
}

/**
 * The board showing only the cards that match. `#12` matches the card numbered 12 and nothing else; anything else is a
 * case-insensitive piece of text in the title or a tag (never a pattern, so `(` or `.*` mean what they say). An empty query is
 * the board itself. Columns stay, even empty, so the layout does not jump while typing.
 */
export function filterBoard(board: Board, query: string): Board {
  const text = query.trim();
  if (text === '') return board;

  const number = /^#(\d+)$/.exec(text);
  const matches = number
    ? (card: Card) => card.id === Number(number[1])
    : ((needle) => (card: Card) => card.title.toLowerCase().includes(needle) || card.tags.some((tag) => tag.toLowerCase().includes(needle)))(
        text.toLowerCase(),
      );

  return { columns: board.columns.map((column) => ({ ...column, cards: column.cards.filter(matches) })) };
}

/** Trimmed, without empties, each cut to 30 characters, without repeats that differ only by case (the first spelling wins), at most 20. */
export function normalizeTags(input: string[]): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];

  for (const raw of input) {
    const tag = raw.trim().slice(0, MAX_TAG_LENGTH).trim();
    if (tag === '' || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    tags.push(tag);
    if (tags.length === MAX_TAGS) break;
  }

  return tags;
}

/**
 * Every tag on the board once, the most used first and then alphabetically. Spellings that differ only by case are one tag, shown as
 * the first spelling met. This is what the ticket panel offers as suggestions, so the same tag is not typed three ways.
 */
export function knownTags(board: Board): string[] {
  const tags = new Map<string, { name: string; count: number }>();

  for (const column of board.columns) {
    for (const card of column.cards) {
      for (const name of card.tags) {
        const key = name.toLowerCase();
        const entry = tags.get(key);
        if (entry) entry.count++;
        else tags.set(key, { name, count: 1 });
      }
    }
  }

  return [...tags.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map((tag) => tag.name);
}

/**
 * The known tags to offer while `typed` is being typed: those the ticket does not have yet, starting with the text first and
 * containing it next (case does not matter; the text is never a pattern), in the order given, at most `limit`. Nothing typed offers
 * the first ones, which are the most used when `known` comes from knownTags.
 */
export function suggestTags(known: string[], chosen: string[], typed: string, limit = 8): string[] {
  const taken = new Set(chosen.map((tag) => tag.trim().toLowerCase()));
  const needle = typed.trim().toLowerCase();
  const free = known.filter((tag) => !taken.has(tag.toLowerCase()));
  if (needle === '') return free.slice(0, limit);

  const starting = free.filter((tag) => tag.toLowerCase().startsWith(needle));
  const containing = free.filter((tag) => !tag.toLowerCase().startsWith(needle) && tag.toLowerCase().includes(needle));
  return [...starting, ...containing].slice(0, limit);
}

export function cardCount(board: Board): number {
  return board.columns.reduce((total, column) => total + column.cards.length, 0);
}

/**
 * A copy of the list with the item at the index; -1 (or any index past the end) puts it last. The sorter says -1 for a card dropped below
 * the last card, and its own list handling takes that as "one before the end".
 */
export function insertAt<T>(list: readonly T[], item: T, index: number): T[] {
  const copy = [...list];
  copy.splice(index < 0 ? copy.length : Math.min(index, copy.length), 0, item);
  return copy;
}

/**
 * A copy of the list with the card at `oldIndex` moved to `newIndex`: where it would go in the list as it is now, the card still in place
 * (the sorter's own rule, which never asks for the card's own place), or -1 for last.
 */
export function moveWithin<T>(list: readonly T[], oldIndex: number, newIndex: number): T[] {
  const copy = [...list];
  const [card] = copy.splice(oldIndex, 1);
  const target = newIndex < 0 ? copy.length : oldIndex < newIndex ? newIndex - 1 : newIndex;
  copy.splice(Math.min(target, copy.length), 0, card);
  return copy;
}

/** Whether two boards hold exactly the same columns and cards in the same order (used to leave the screen alone when a refresh found nothing new). */
export function boardsEqual(a: Board, b: Board): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
