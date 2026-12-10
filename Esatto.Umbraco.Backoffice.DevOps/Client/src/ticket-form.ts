// The ticket panel's form as plain data: what the user is editing (a draft), whether it differs from what was loaded, and what to send
// to the server. No Umbraco imports, so it is unit-tested.

import type { Ticket, TicketEdit } from './api';
import { normalizeTags } from './board-model';
import { MAX_PICTURES_PER_FIELD, countPictures } from './pictures';

export interface TicketDraft {
  title: string;
  /** HTML from the rich text input. */
  description: string;
  /** HTML from the rich text input. */
  acceptanceCriteria: string;
  assigneeKey: string | null;
  tags: string[];
  status: string;
  /** Story points, 0 when not estimated. */
  effort: number;
  /** 1 (highest) to 5 (lowest), 0 when none is set. */
  priority: number;
}

export function toDraft(ticket: Ticket): TicketDraft {
  return {
    title: ticket.title,
    description: ticket.description,
    acceptanceCriteria: ticket.acceptanceCriteria,
    assigneeKey: ticket.assigneeKey,
    tags: [...ticket.tags],
    status: ticket.status,
    effort: ticket.effort,
    priority: ticket.priority,
  };
}

/**
 * The draft with its assignee cleared when that person is not among the known users. The server refuses any assignee key that has no
 * backoffice user (even an unchanged one), so a ticket whose assignee was deleted would otherwise fail to save whatever was edited.
 */
export function withKnownAssignee(draft: TicketDraft, knownUserKeys: string[]): TicketDraft {
  const known = draft.assigneeKey === null || knownUserKeys.includes(draft.assigneeKey);
  return known ? { ...draft, tags: [...draft.tags] } : { ...draft, assigneeKey: null, tags: [...draft.tags] };
}

// What Tiptap gives for an editor that was typed in and then emptied: no text, only empty paragraphs and line breaks.
const EMPTY_DOCUMENT = /^(?:<p>\s*(?:<br\s*\/?>)?\s*<\/p>\s*)*$/i;

/** The HTML to compare and send: an emptied editor is the same as an editor never touched, an empty string. */
const richText = (html: string): string => (EMPTY_DOCUMENT.test(html.trim()) ? '' : html);

const sameList = (a: string[], b: string[]): boolean => a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * True when saving would change something. Tags are compared as the list the server would keep (tidied: trimmed, no repeats that differ
 * only by case or spaces), so a repeat typed by accident is not an edit, while respelling a tag (`bug` to `Bug`) is.
 */
export function isDirty(original: TicketDraft, draft: TicketDraft): boolean {
  return (
    original.title.trim() !== draft.title.trim() ||
    richText(original.description) !== richText(draft.description) ||
    richText(original.acceptanceCriteria) !== richText(draft.acceptanceCriteria) ||
    original.assigneeKey !== draft.assigneeKey ||
    original.status !== draft.status ||
    original.effort !== draft.effort ||
    original.priority !== draft.priority ||
    !sameList(normalizeTags(original.tags), normalizeTags(draft.tags))
  );
}

/**
 * True when either rich text field holds more pictures than the server keeps. The editor stops a paste at the limit, but HTML pasted into it
 * can bring several at once, and the server drops the extra ones silently, so saving is refused with a message instead.
 */
export const exceedsPictureLimit = (draft: TicketDraft): boolean =>
  countPictures(draft.description) > MAX_PICTURES_PER_FIELD || countPictures(draft.acceptanceCriteria) > MAX_PICTURES_PER_FIELD;

export function toEdit(draft: TicketDraft): TicketEdit {
  return {
    title: draft.title.trim(),
    description: richText(draft.description),
    acceptanceCriteria: richText(draft.acceptanceCriteria),
    assigneeKey: draft.assigneeKey,
    tags: normalizeTags(draft.tags),
    status: draft.status,
    effort: draft.effort,
    priority: draft.priority,
  };
}
