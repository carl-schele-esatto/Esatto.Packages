// The Notifications tab's rules, apart from the element: which events there are, how the typed addresses become a list and back, when a
// row has been changed, and what a refresh does to a row that is being edited. The events, the states and the limit are the server's
// (NotificationEvents, NotificationStates, NotificationConstants.MaxRecipients); a test compares them with the C# source. Pure; no
// Umbraco imports.

/** The things that can happen to a card that an email can be sent about, in the order the tab lists them (the server's NotificationEvents). */
export const NOTIFICATION_EVENTS = [
  'TicketCreated',
  'TicketMoved',
  'StatusChanged',
  'AssigneeChanged',
  'PriorityChanged',
  'CommentAdded',
  'TicketDeleted',
] as const;

/** What can have happened to an email row (the server's NotificationStates). */
export const NOTIFICATION_STATES = ['Pending', 'Sending', 'Sent', 'Failed'] as const;

/** The most addresses one event can send to (NotificationConstants.MaxRecipients); the server refuses more. */
export const MAX_RECIPIENTS = 10;

/** The localization key of an event's name, e.g. `esattoDevOps_notificationEventTicketCreated`. */
export const eventTextKey = (key: string): string => `esattoDevOps_notificationEvent${key}`;

/** The localization key of the sentence under an event's name. */
export const eventHintKey = (key: string): string => `esattoDevOps_notificationEvent${key}Hint`;

/** True for an event this client has texts for; a server newer than the client may list one it does not. */
export const isKnownEvent = (key: string): boolean => (NOTIFICATION_EVENTS as readonly string[]).includes(key);

/** The localization key of a state's name; a state this client does not know gets a neutral one. */
export const stateTextKey = (state: string): string =>
  `esattoDevOps_notificationState_${(NOTIFICATION_STATES as readonly string[]).includes(state) ? state : 'unknown'}`;

/** The `uui-tag` colour of a state: green when sent, red when failed, amber while it is being sent, plain while it waits. */
export const stateTagColor = (state: string): 'positive' | 'danger' | 'warning' | 'default' => {
  switch (state) {
    case 'Sent':
      return 'positive';
    case 'Failed':
      return 'danger';
    case 'Sending':
      return 'warning';
    default:
      return 'default';
  }
};

/** Only an email that failed can be tried again. */
export const canRetryMail = (mail: { state: string }): boolean => mail.state === 'Failed';

/** What the server holds for one event. */
export interface EventRule {
  key: string;
  enabled: boolean;
  recipients: string[];
}

/** What a row shows while it is being edited: the switch, and the addresses as typed. */
export interface EventDraft {
  enabled: boolean;
  text: string;
}

/** The rows being edited, by event key. A row with no entry shows what the server holds. */
export type EventDrafts = Record<string, EventDraft>;

/**
 * Typed addresses to a list: split on new lines, commas and semicolons, trimmed, empty ones dropped, and a repeat dropped whatever its
 * case (the first spelling stays). Whether an address is valid is the server's call: it says which one is not.
 */
export function parseRecipients(text: string): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of text.split(/[\r\n,;]+/)) {
    const address = part.trim();
    if (address === '') continue;
    const folded = address.toLowerCase();
    if (seen.has(folded)) continue;
    seen.add(folded);
    list.push(address);
  }
  return list;
}

/** A list of addresses as the text box shows it: one per line. */
export const formatRecipients = (list: readonly string[]): string => list.join('\n');

/**
 * True when saving the row would change something: the switch differs, or the typed addresses (parsed, so spacing, separators and
 * repeats do not count, nor does upper against lower case) are not the server's list. The order is compared as it stands, so the
 * same addresses in another order count as a change: the order is what gets stored, and it is simple to explain.
 */
export function isEventDirty(server: { enabled: boolean; recipients: readonly string[] }, draft: EventDraft): boolean {
  if (server.enabled !== draft.enabled) return true;

  const typed = parseRecipients(draft.text);
  if (typed.length !== server.recipients.length) return true;
  return typed.some((address, index) => address.toLowerCase() !== server.recipients[index].toLowerCase());
}

const sameRule = (a: EventRule, b: EventRule): boolean => !isEventDirty(a, { enabled: b.enabled, text: formatRecipients(b.recipients) });

/**
 * What the rows being edited become when a new overview arrives (a refresh, or the answer to saving another row).
 *
 * A draft that has a real change in it is kept as it is: a refresh must never overwrite what is being typed. A draft with no real
 * change (nothing typed yet, or typed back to what the server had) follows the server, but only when the server's row changed: while it
 * did not, the draft stays, so a half-typed separator or space is not rewritten under the cursor. A draft whose event the new overview
 * no longer lists is dropped. The drafts passed in are not changed.
 */
export function reconcileDrafts(before: readonly EventRule[], after: readonly EventRule[], drafts: EventDrafts): EventDrafts {
  const result: EventDrafts = {};
  for (const [key, draft] of Object.entries(drafts)) {
    const now = after.find((rule) => rule.key === key);
    if (!now) continue;

    const was = before.find((rule) => rule.key === key);
    const hasRealChange = was === undefined || isEventDirty(was, draft);
    if (hasRealChange || sameRule(was, now)) result[key] = draft;
  }
  return result;
}
