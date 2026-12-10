import { describe, expect, it } from 'vitest';
import type { Ticket } from '../src/api';
import { exceedsPictureLimit, isDirty, toDraft, toEdit, withKnownAssignee } from '../src/ticket-form';
import type { TicketDraft } from '../src/ticket-form';

const ticket = (overrides: Partial<Ticket> = {}): Ticket => ({
  id: 7,
  title: 'Fix the footer',
  description: '<p>Footer overlaps</p>',
  acceptanceCriteria: '<ul><li>No overlap</li></ul>',
  columnId: 10,
  assigneeKey: 'user-1',
  assigneeName: 'Ada',
  tags: ['bug', 'css'],
  status: 'Open',
  effort: 5,
  priority: 2,
  createdByKey: 'user-2',
  createdByName: 'Bo',
  createdUtc: '2026-12-09T10:00:00Z',
  updatedUtc: '2026-12-09T11:00:00Z',
  comments: [],
  ...overrides,
});

const original = (): TicketDraft => toDraft(ticket());

describe('toDraft', () => {
  it('maps the editable fields of a ticket', () => {
    expect(toDraft(ticket())).toEqual({
      title: 'Fix the footer',
      description: '<p>Footer overlaps</p>',
      acceptanceCriteria: '<ul><li>No overlap</li></ul>',
      assigneeKey: 'user-1',
      tags: ['bug', 'css'],
      status: 'Open',
      effort: 5,
      priority: 2,
    });
  });

  it('maps a null assignee to null', () => {
    expect(toDraft(ticket({ assigneeKey: null, assigneeName: null })).assigneeKey).toBeNull();
  });

  it('copies the tags, so editing the draft never touches the ticket', () => {
    const source = ticket();
    toDraft(source).tags.push('extra');

    expect(source.tags).toEqual(['bug', 'css']);
  });
});

describe('withKnownAssignee', () => {
  it('keeps an assignee who is a known user', () => {
    expect(withKnownAssignee(original(), ['user-1', 'user-2']).assigneeKey).toBe('user-1');
  });

  it('clears an assignee who is no longer a user, so saving never sends a key the server refuses', () => {
    expect(withKnownAssignee(original(), ['user-2']).assigneeKey).toBeNull();
  });

  it('leaves an unassigned draft alone and does not change the draft it was given', () => {
    const unassigned = { ...original(), assigneeKey: null };
    const given = original();

    expect(withKnownAssignee(unassigned, []).assigneeKey).toBeNull();
    withKnownAssignee(given, []);
    expect(given.assigneeKey).toBe('user-1');
  });
});

describe('isDirty', () => {
  it('is false for an untouched draft', () => {
    expect(isDirty(original(), original())).toBe(false);
  });

  it('is true after changing any field', () => {
    const changes: Partial<TicketDraft>[] = [
      { title: 'Fix the header' },
      { description: '<p>Different</p>' },
      { acceptanceCriteria: '<p>Different</p>' },
      { assigneeKey: null },
      { assigneeKey: 'user-3' },
      { tags: ['bug'] },
      { tags: ['bug', 'css', 'new'] },
      { tags: ['css', 'bug'] },
      { status: 'Blocked' },
      { effort: 8 },
      { effort: 0 },
      { priority: 4 },
      { priority: 0 },
    ];

    for (const change of changes) {
      expect(isDirty(original(), { ...original(), ...change }), JSON.stringify(change)).toBe(true);
    }
  });

  it('ignores tag case and order-preserving duplicates', () => {
    // The same list once it is tidied: repeats that differ only by case or by spaces are one tag.
    expect(isDirty(original(), { ...original(), tags: ['bug', 'BUG', 'css', ' css '] })).toBe(false);
  });

  it('is true when a tag is only respelled, because the saved spelling would change', () => {
    expect(isDirty(original(), { ...original(), tags: ['Bug', 'css'] })).toBe(true);
  });

  it('ignores spaces around the title', () => {
    expect(isDirty(original(), { ...original(), title: '  Fix the footer ' })).toBe(false);
  });

  it('treats an emptied rich text editor like an empty field', () => {
    const empty = { ...original(), description: '', acceptanceCriteria: '' };

    expect(isDirty(empty, { ...empty, description: '<p></p>' })).toBe(false);
    expect(isDirty(empty, { ...empty, acceptanceCriteria: '<p><br></p>' })).toBe(false);
    expect(isDirty(empty, { ...empty, description: '<p>text</p>' })).toBe(true);
  });
});

describe('toEdit', () => {
  it('trims the title and normalizes tags', () => {
    const edit = toEdit({ ...original(), title: '  New title  ', tags: [' a ', 'A', 'b', '', 'x'.repeat(40)] });

    expect(edit.title).toBe('New title');
    expect(edit.tags).toEqual(['a', 'b', 'x'.repeat(30)]);
  });

  it('sends an emptied rich text editor as an empty string', () => {
    const edit = toEdit({ ...original(), description: '<p></p>', acceptanceCriteria: '<p>kept</p>' });

    expect(edit.description).toBe('');
    expect(edit.acceptanceCriteria).toBe('<p>kept</p>');
  });

  it('sends the status', () => {
    expect(toEdit({ ...original(), status: 'OnHold' }).status).toBe('OnHold');
    expect(toEdit(original()).status).toBe('Open');
  });

  it('sends the story points, and 0 for a ticket that is not estimated (the way to take an estimate away)', () => {
    expect(toEdit({ ...original(), effort: 13 }).effort).toBe(13);
    expect(toEdit(original()).effort).toBe(5);
    expect(toEdit({ ...original(), effort: 0 }).effort).toBe(0);
  });

  it('sends the priority, and 0 for a ticket with none (the way to take it away)', () => {
    expect(toEdit({ ...original(), priority: 5 }).priority).toBe(5);
    expect(toEdit(original()).priority).toBe(2);
    expect(toEdit({ ...original(), priority: 0 }).priority).toBe(0);
  });

  it('passes the assignee through', () => {
    expect(toEdit({ ...original(), assigneeKey: null }).assigneeKey).toBeNull();
    expect(toEdit(original()).assigneeKey).toBe('user-1');
  });
});

describe('exceedsPictureLimit', () => {
  const pictures = (count: number) => Array.from({ length: count }, (_, i) => `<img src="data:image/png;base64,AAAA" alt="p${i}">`).join('');

  it('is false up to five pictures in each field', () => {
    expect(exceedsPictureLimit({ ...original(), description: pictures(5), acceptanceCriteria: pictures(5) })).toBe(false);
    expect(exceedsPictureLimit(original())).toBe(false);
  });

  it('is true for a sixth picture in either field, however it got there (a paste of HTML, say), because the server drops it silently', () => {
    expect(exceedsPictureLimit({ ...original(), description: pictures(6) })).toBe(true);
    expect(exceedsPictureLimit({ ...original(), acceptanceCriteria: pictures(6) })).toBe(true);
  });
});
