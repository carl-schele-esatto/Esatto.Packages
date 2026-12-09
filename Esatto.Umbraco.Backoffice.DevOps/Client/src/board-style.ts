// The small decisions behind the board's colours, kept apart from the elements so they can be tested: which colour a column
// gets, which hue a tag gets, and which letters go in an assignee's avatar. Pure functions; no Umbraco imports.

/** One accent per column, handed out by position: the four default columns (New, Active, Review, Done) get blue, amber, violet, green. */
export const ACCENTS = ['#4f7cff', '#f59e0b', '#8b5cf6', '#10b981', '#ec4899', '#06b6d4', '#f97316'] as const;

/** The accent of the column at `index` (counted from the left); the colours start over after the last one. */
export function accentFor(index: number): string {
  return ACCENTS[((index % ACCENTS.length) + ACCENTS.length) % ACCENTS.length];
}

/**
 * A hue in degrees (0-359) for a piece of text, always the same for the same text. Case and surrounding spaces do not count, so a
 * tag keeps its colour when its spelling changes from "bug" to "Bug".
 */
export function hueOf(text: string): number {
  let hash = 0x811c9dc5; // FNV-1a
  for (const unit of text.trim().toLowerCase()) {
    for (let i = 0; i < unit.length; i++) {
      hash ^= unit.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return (hash >>> 0) % 360;
}

/** The first letter of the first and of the last name in capitals ("Ada Lovelace" is "AL", "ada" is "A"), or "?" when there is no name. */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = Array.from(words[0])[0];
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : '';
  return (first + last).toLocaleUpperCase();
}
