import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import en from '../src/lang/en';
import {
  MAX_RECIPIENTS,
  NOTIFICATION_EVENTS,
  NOTIFICATION_STATES,
  addRecipients,
  canRetryMail,
  eventHintKey,
  eventTextKey,
  formatRecipients,
  isEventDirty,
  looksLikeAddress,
  parseRecipients,
  reconcileDrafts,
  removeRecipient,
  mailStateHue,
  stateTextKey,
} from '../src/notifications';

// The server's list of events (and its limit) is the authority; the client's copy is checked against the C# source.
const constants = readFileSync(new URL('../../src/NotificationConstants.cs', import.meta.url), 'utf8');
const classBody = (name: string): string => new RegExp(`static class ${name}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(constants)?.[1] ?? '';
const constStrings = (body: string): string[] => [...body.matchAll(/public const string (\w+) = "(\w+)";/g)].map((match) => match[2]);

const serverEvents = constStrings(classBody('NotificationEvents'));
const serverStates = constStrings(classBody('NotificationStates'));
const serverMaxRecipients = Number(/MaxRecipients = (\d+);/.exec(constants)?.[1]);

const texts = en.esattoDevOps as Record<string, string>;
const textOf = (key: string): string | undefined => texts[key.replace('esattoDevOps_', '')];

describe('the events', () => {
  it('are the ones the server knows, in the same order', () => {
    expect(serverEvents.length).toBeGreaterThan(1);
    expect([...NOTIFICATION_EVENTS]).toEqual(serverEvents);
  });

  it('each have a name and a hint in English, and no two share a text', () => {
    for (const key of NOTIFICATION_EVENTS) {
      expect(textOf(eventTextKey(key)), `${key} name`).toBeTruthy();
      expect(textOf(eventHintKey(key)), `${key} hint`).toBeTruthy();
    }
    const names = NOTIFICATION_EVENTS.map((key) => textOf(eventTextKey(key)));
    expect(new Set(names).size).toBe(names.length);
  });

  it('read the way the design says', () => {
    expect(textOf(eventTextKey('TicketCreated'))).toBe('A card is created');
    expect(textOf(eventTextKey('TicketMoved'))).toBe('A card is moved to another column');
    expect(textOf(eventHintKey('TicketMoved'))).toBe('Not when it is only reordered inside a column.');
    expect(textOf(eventTextKey('StatusChanged'))).toBe("A card's status changes");
    expect(textOf(eventTextKey('AssigneeChanged'))).toBe('A card is assigned to someone else');
    expect(textOf(eventHintKey('AssigneeChanged'))).toBe('Also when the assignee is removed.');
    expect(textOf(eventTextKey('PriorityChanged'))).toBe("A card's priority changes");
    expect(textOf(eventTextKey('CommentAdded'))).toBe('A comment is added to a card');
    expect(textOf(eventTextKey('TicketDeleted'))).toBe('A card is deleted');
    expect(textOf(eventTextKey('AgentReadyOnTest'))).toBe('A change is ready for the client to review on Test');
    expect(textOf(eventHintKey('AgentReadyOnTest'))).toBe('Sent in Swedish, with the Test links. Meant for the client.');
    expect(textOf(eventTextKey('AgentLive'))).toBe('A change the client approved is live');
    expect(textOf(eventHintKey('AgentLive'))).toBe('Sent in Swedish. Meant for the client.');
    expect(textOf(eventTextKey('AgentNeedsChanges'))).toBe('The client asks for changes to a change on Test');
    expect(textOf(eventHintKey('AgentNeedsChanges'))).toBe('Sent in English, with what the client wrote. Meant for Esatto.');
    expect(textOf(eventTextKey('AgentFailed'))).toBe('A run could not be finished');
    expect(textOf(eventHintKey('AgentFailed'))).toBe('Sent in English, with the reason. Meant for Esatto.');
    expect(textOf(eventTextKey('AgentApproved'))).toBe('The client approved a change on Test');
    expect(textOf(eventHintKey('AgentApproved'))).toBe('Sent in English. Meant for Esatto, who may still have to approve the pull request.');
  });

  it('get their text keys from the event key', () => {
    expect(eventTextKey('TicketCreated')).toBe('esattoDevOps_notificationEventTicketCreated');
    expect(eventHintKey('TicketCreated')).toBe('esattoDevOps_notificationEventTicketCreatedHint');
  });
});

describe('the most recipients', () => {
  it('is what the server accepts', () => {
    expect(serverMaxRecipients).toBeGreaterThan(0);
    expect(MAX_RECIPIENTS).toBe(serverMaxRecipients);
  });
});

describe('the states of an email', () => {
  it('are the ones the server writes', () => {
    expect(serverStates.length).toBe(4);
    expect([...NOTIFICATION_STATES].sort()).toEqual([...serverStates].sort());
  });

  it('each have an English text, and an unknown state gets a neutral one rather than a crash', () => {
    for (const state of NOTIFICATION_STATES) expect(textOf(stateTextKey(state)), state).toBeTruthy();
    expect(stateTextKey('Whatever')).toBe('esattoDevOps_notificationState_unknown');
    expect(textOf(stateTextKey('Whatever'))).toBeTruthy();
  });

  it('get a hue for their label and the edge of their row: green when sent, red when failed, amber while it is being sent, none while it waits', () => {
    expect(mailStateHue('Sent')).toBe(150);
    expect(mailStateHue('Failed')).toBe(2);
    expect(mailStateHue('Sending')).toBe(38);
    expect(mailStateHue('Pending')).toBeNull();
    expect(mailStateHue('Whatever')).toBeNull();
  });

  it('can be tried again only when failed', () => {
    expect(canRetryMail({ state: 'Failed' })).toBe(true);
    for (const state of ['Pending', 'Sending', 'Sent']) expect(canRetryMail({ state }), state).toBe(false);
  });
});

describe('no text of the tab talks about hours, rates or prices', () => {
  it('holds for every notification text', () => {
    const own = Object.entries(texts).filter(([key]) => key.startsWith('notification'));
    expect(own.length).toBeGreaterThan(10);
    for (const [key, text] of own) expect(text, key).not.toMatch(/\b(hours?|rates?|prices?|pricing)\b/i);
  });
});

describe('parseRecipients', () => {
  it('splits on new lines, commas and semicolons', () => {
    expect(parseRecipients('a@x.com\nb@x.com,c@x.com;d@x.com')).toEqual(['a@x.com', 'b@x.com', 'c@x.com', 'd@x.com']);
    expect(parseRecipients('a@x.com\r\nb@x.com')).toEqual(['a@x.com', 'b@x.com']);
  });

  it('trims each address and drops the empty ones', () => {
    expect(parseRecipients('  a@x.com  ,, ; \n\n   \n b@x.com ;')).toEqual(['a@x.com', 'b@x.com']);
  });

  it('drops a repeat whatever its case, and keeps the first spelling', () => {
    expect(parseRecipients('Anna@X.com\nb@x.com\nanna@x.COM, ANNA@x.com')).toEqual(['Anna@X.com', 'b@x.com']);
  });

  it('gives an empty list for nothing', () => {
    expect(parseRecipients('')).toEqual([]);
    expect(parseRecipients('   \n , ; ')).toEqual([]);
  });

  it('does not judge an address: that is the server\'s job (it says which is wrong)', () => {
    expect(parseRecipients('not an address, a@x.com')).toEqual(['not an address', 'a@x.com']);
  });
});

describe('formatRecipients', () => {
  it('writes one address per line', () => {
    expect(formatRecipients(['a@x.com', 'b@x.com'])).toBe('a@x.com\nb@x.com');
    expect(formatRecipients(['a@x.com'])).toBe('a@x.com');
    expect(formatRecipients([])).toBe('');
  });

  it('is undone by parseRecipients', () => {
    const list = ['a@x.com', 'b@x.com', 'c@x.com'];
    expect(parseRecipients(formatRecipients(list))).toEqual(list);
  });
});

describe('addRecipients: what typing or pasting into the tag box adds', () => {
  it('adds one address after the ones there', () => {
    expect(addRecipients('a@x.com', 'b@x.com')).toBe('a@x.com\nb@x.com');
    expect(addRecipients('', 'a@x.com')).toBe('a@x.com');
  });

  it('adds every address of a pasted list: commas, semicolons, new lines and spaces all separate', () => {
    expect(addRecipients('a@x.com', 'b@x.com, c@x.com;d@x.com\ne@x.com f@x.com')).toBe('a@x.com\nb@x.com\nc@x.com\nd@x.com\ne@x.com\nf@x.com');
  });

  it('ignores a separator left at the end or the start of what was typed (the comma that ended the address)', () => {
    expect(addRecipients('a@x.com', 'b@x.com,')).toBe('a@x.com\nb@x.com');
    expect(addRecipients('a@x.com', ' ,; b@x.com ')).toBe('a@x.com\nb@x.com');
  });

  it('does not add an address that is already there, whatever its case', () => {
    expect(addRecipients('Anna@x.com', 'anna@X.COM')).toBe('Anna@x.com');
    expect(addRecipients('a@x.com', 'b@x.com, B@x.com')).toBe('a@x.com\nb@x.com');
  });

  it('changes nothing when nothing real was typed', () => {
    expect(addRecipients('a@x.com', '')).toBe('a@x.com');
    expect(addRecipients('a@x.com', '  , ; \n')).toBe('a@x.com');
  });

  it('keeps what does not look like an address (it shows up red in the box and the server says why)', () => {
    expect(addRecipients('', 'not-an-address')).toBe('not-an-address');
  });
});

describe('removeRecipient', () => {
  it('takes one address out and keeps the order of the rest', () => {
    expect(removeRecipient('a@x.com\nb@x.com\nc@x.com', 'b@x.com')).toBe('a@x.com\nc@x.com');
  });

  it('matches whatever the case, and takes out the last one to an empty text', () => {
    expect(removeRecipient('Anna@x.com', 'anna@X.com')).toBe('');
  });

  it('leaves the list as it is for an address that is not in it', () => {
    expect(removeRecipient('a@x.com\nb@x.com', 'c@x.com')).toBe('a@x.com\nb@x.com');
  });
});

describe('looksLikeAddress: a hint for the box, not the rule (the server decides)', () => {
  it('is true for ordinary addresses', () => {
    for (const address of ['a@x.com', 'anna.svensson@example.se', 'anna+devops@sub.example.com', 'a@b']) expect(looksLikeAddress(address), address).toBe(true);
  });

  it('is false for what cannot be one: no at sign, nothing before or after it, two of them, a space, a bracket or a quote', () => {
    for (const address of ['not-an-address', 'a@', '@x.com', 'a@@x.com', 'a@b@c.com', 'a b@x.com', 'Anna <a@x.com>', '"a"@x.com', '']) {
      expect(looksLikeAddress(address), address).toBe(false);
    }
  });
});

describe('isEventDirty', () => {
  const server = { enabled: true, recipients: ['a@x.com', 'b@x.com'] };

  it('is false when the draft says what the server says', () => {
    expect(isEventDirty(server, { enabled: true, text: 'a@x.com\nb@x.com' })).toBe(false);
    expect(isEventDirty({ enabled: false, recipients: [] }, { enabled: false, text: '' })).toBe(false);
  });

  it('is true when only the switch differs', () => {
    expect(isEventDirty(server, { enabled: false, text: 'a@x.com\nb@x.com' })).toBe(true);
  });

  it('is true when only the addresses differ (one more, one fewer, another)', () => {
    expect(isEventDirty(server, { enabled: true, text: 'a@x.com\nb@x.com\nc@x.com' })).toBe(true);
    expect(isEventDirty(server, { enabled: true, text: 'a@x.com' })).toBe(true);
    expect(isEventDirty(server, { enabled: true, text: 'a@x.com\nz@x.com' })).toBe(true);
    expect(isEventDirty(server, { enabled: true, text: '' })).toBe(true);
  });

  it('is false for the same list written with other spacing or other separators', () => {
    expect(isEventDirty(server, { enabled: true, text: '  a@x.com ,  b@x.com\n\n' })).toBe(false);
    expect(isEventDirty(server, { enabled: true, text: 'a@x.com; b@x.com;' })).toBe(false);
  });

  it('is false for a repeat of an address, since it is dropped when saved', () => {
    expect(isEventDirty(server, { enabled: true, text: 'a@x.com\nA@X.com\nb@x.com' })).toBe(false);
  });

  it('is true when the same addresses come in another order (the order is kept as typed)', () => {
    expect(isEventDirty(server, { enabled: true, text: 'b@x.com\na@x.com' })).toBe(true);
  });

  it('does not count a change of upper and lower case alone (addresses are not told apart by it)', () => {
    expect(isEventDirty(server, { enabled: true, text: 'A@X.com\nB@x.com' })).toBe(false);
  });
});

describe('reconcileDrafts: what a refresh does to what is being typed', () => {
  const row = (key: string, enabled: boolean, recipients: string[]) => ({ key, enabled, recipients });
  const before = [row('TicketCreated', false, []), row('TicketMoved', true, ['a@x.com'])];

  it('keeps a draft that differs from the server, whatever the server now says', () => {
    const drafts = { TicketCreated: { enabled: true, text: 'new@x.com' } };
    const after = [row('TicketCreated', false, ['someone@x.com']), before[1]];

    expect(reconcileDrafts(before, after, drafts)).toEqual(drafts);
  });

  it('keeps a draft that differs from the server when the server did not change', () => {
    const drafts = { TicketCreated: { enabled: false, text: 'typing' } };

    expect(reconcileDrafts(before, before, drafts)).toEqual(drafts);
  });

  it('keeps a draft that only looks different (typed a separator and a space), so the field is not rewritten under the cursor', () => {
    const drafts = { TicketMoved: { enabled: true, text: 'a@x.com, ' } };

    expect(reconcileDrafts(before, before, drafts)).toEqual(drafts);
  });

  it('lets a row follow the server when the user changed nothing real and the server changed', () => {
    const drafts = { TicketMoved: { enabled: true, text: 'a@x.com, ' } }; // same as the server had
    const after = [before[0], row('TicketMoved', false, ['a@x.com', 'b@x.com'])];

    expect(reconcileDrafts(before, after, drafts)).toEqual({});
  });

  it('judges each row on its own', () => {
    const drafts = { TicketCreated: { enabled: true, text: 'typing@x.com' }, TicketMoved: { enabled: true, text: 'a@x.com' } };
    const after = [row('TicketCreated', false, ['x@x.com']), row('TicketMoved', true, ['other@x.com'])];

    expect(reconcileDrafts(before, after, drafts)).toEqual({ TicketCreated: drafts.TicketCreated });
  });

  it('drops the draft of an event the server no longer lists', () => {
    const drafts = { Gone: { enabled: true, text: 'a@x.com' } };

    expect(reconcileDrafts([row('Gone', false, [])], before, drafts)).toEqual({});
  });

  it('does not change the drafts it was given', () => {
    const drafts = { TicketMoved: { enabled: true, text: 'a@x.com' } };
    const copy = structuredClone(drafts);

    reconcileDrafts(before, [before[0], row('TicketMoved', false, [])], drafts);

    expect(drafts).toEqual(copy);
  });
});
