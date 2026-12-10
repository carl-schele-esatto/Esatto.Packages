import { beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the backoffice's shared HTTP client. Called with throwOnError: false it answers { data, response } for a success
// and { error: <the parsed body, the text, or {}>, response } for an HTTP error; only a request that never got an answer rejects.
const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() }));
vi.mock('@umbraco-cms/backoffice/http-client', () => ({ umbHttpClient: client }));

import * as api from '../src/api';
import { DevOpsApiError } from '../src/api';

const BASE = '/umbraco/management/api/v1/esatto/devops';
const security = [{ scheme: 'bearer', type: 'http' }];

const ok = (data: unknown, status = 200) => ({ data, response: { status } });
const failed = (error: unknown, status: number) => ({ data: undefined, error, response: { status } });

type Call = { url: string; body?: unknown; headers?: Record<string, string>; security?: unknown; throwOnError?: boolean };
const lastCall = (verb: 'get' | 'post' | 'put' | 'delete') => client[verb].mock.calls[client[verb].mock.calls.length - 1][0] as Call;

beforeEach(() => {
  for (const verb of Object.values(client)) verb.mockReset();
});

describe('the endpoints', () => {
  it('getBoard calls the board URL under /umbraco/management/api/v1/esatto/devops', async () => {
    const board = { columns: [] };
    client.get.mockResolvedValue(ok(board));

    expect(await api.getBoard()).toEqual(board);
    expect(lastCall('get')).toMatchObject({ url: `${BASE}/board`, security, throwOnError: false });
  });

  it('moveTicket posts columnId and index', async () => {
    client.post.mockResolvedValue(ok({ columns: [] }));

    await api.moveTicket(7, 20, 3);

    expect(lastCall('post')).toMatchObject({
      url: `${BASE}/tickets/7/move`,
      body: { columnId: 20, index: 3 },
      headers: { 'Content-Type': 'application/json' },
      security,
      throwOnError: false,
    });
  });

  it('saveColumns puts the drafts', async () => {
    client.put.mockResolvedValue(ok({ columns: [] }));

    await api.saveColumns([{ id: 1, name: 'New' }, { id: null, name: 'Blocked' }]);

    expect(lastCall('put')).toMatchObject({ url: `${BASE}/board/columns`, body: { columns: [{ id: 1, name: 'New' }, { id: null, name: 'Blocked' }] } });
  });

  it('createTicket, getTicket, updateTicket and deleteTicket', async () => {
    client.post.mockResolvedValue(ok({ id: 9 }));
    client.get.mockResolvedValue(ok({ id: 9 }));
    client.put.mockResolvedValue(ok({ id: 9 }));
    client.delete.mockResolvedValue({ data: undefined, response: { status: 204 } });
    const edit = { title: 'T', description: '<p>d</p>', acceptanceCriteria: '', assigneeKey: null, tags: ['a'] };

    expect(await api.createTicket('Fix it')).toEqual({ id: 9 });
    expect(lastCall('post')).toMatchObject({ url: `${BASE}/tickets`, body: { title: 'Fix it' } });

    await api.getTicket(9);
    expect(lastCall('get').url).toBe(`${BASE}/tickets/9`);

    await api.updateTicket(9, edit);
    expect(lastCall('put')).toMatchObject({ url: `${BASE}/tickets/9`, body: edit });

    expect(await api.deleteTicket(9)).toBeUndefined();
    expect(lastCall('delete')).toMatchObject({ url: `${BASE}/tickets/9`, security, throwOnError: false });
  });

  it('addComment, editComment, deleteComment and getUsers', async () => {
    client.post.mockResolvedValue(ok({ id: 4 }));
    client.put.mockResolvedValue(ok({ id: 4 }));
    client.delete.mockResolvedValue({ data: undefined, response: { status: 204 } });
    client.get.mockResolvedValue(ok([{ key: 'k', name: 'Ada' }]));

    await api.addComment(9, 'hello');
    expect(lastCall('post')).toMatchObject({ url: `${BASE}/tickets/9/comments`, body: { text: 'hello' } });

    await api.editComment(4, 'hello again');
    expect(lastCall('put')).toMatchObject({ url: `${BASE}/comments/4`, body: { text: 'hello again' } });

    expect(await api.deleteComment(4)).toBeUndefined();
    expect(lastCall('delete').url).toBe(`${BASE}/comments/4`);

    expect(await api.getUsers()).toEqual([{ key: 'k', name: 'Ada' }]);
    expect(lastCall('get').url).toBe(`${BASE}/users`);
  });
});

describe('errors', () => {
  it("a 400 response becomes a DevOpsApiError carrying the server's error name", async () => {
    client.put.mockResolvedValue(failed({ error: 'NameNotUnique', message: 'There is more than one column called "Same".' }, 400));

    const failure = await api.saveColumns([]).catch((error) => error);

    expect(failure).toBeInstanceOf(DevOpsApiError);
    expect(failure).toMatchObject({ status: 400, code: 'NameNotUnique', message: 'There is more than one column called "Same".' });
  });

  it('a 404 response becomes a DevOpsApiError with status 404', async () => {
    client.get.mockResolvedValue(failed({ error: 'TicketNotFound', message: 'That ticket no longer exists.' }, 404));

    const failure = await api.getTicket(99).catch((error) => error);

    expect(failure).toBeInstanceOf(DevOpsApiError);
    expect(failure).toMatchObject({ status: 404, code: 'TicketNotFound' });
  });

  it('a 404 or 403 arrives as the generic problem the backoffice puts in place of our body, so the status is what to go by', async () => {
    // Seen on a real host: the shared client keeps an error body only for some statuses (a 400 keeps its error name, see above) and
    // answers a 404 or 403 with its own { status, title, type } whatever the server sent.
    client.get.mockResolvedValueOnce(failed({ status: 404, title: 'Not Found', type: 'NotFound' }, 404));
    client.put.mockResolvedValueOnce(failed({ status: 403, title: 'Forbidden', type: 'Unauthorized' }, 403));

    expect(await api.getTicket(1).catch((e) => e)).toMatchObject({ status: 404, code: null });
    expect(await api.editComment(1, 'x').catch((e) => e)).toMatchObject({ status: 403, code: null });
  });

  it('an answer without our body (a 403 from the section filter, a 500) has no code', async () => {
    client.get.mockResolvedValueOnce(failed({}, 403));
    client.get.mockResolvedValueOnce(failed('Internal Server Error', 500));

    const results = [await api.getBoard().catch((e) => e), await api.getBoard().catch((e) => e)];

    expect(results[0]).toMatchObject({ status: 403, code: null });
    expect(results[1]).toMatchObject({ status: 500, code: null });
  });

  it('a request that never got an answer is an error with status 0', async () => {
    client.get.mockRejectedValue(new TypeError('Failed to fetch'));

    const failure = await api.getBoard().catch((error) => error);

    expect(failure).toBeInstanceOf(DevOpsApiError);
    expect(failure).toMatchObject({ status: 0, code: null });
  });

  it('an error thrown by the shared client with problem details still gets its status', async () => {
    client.get.mockRejectedValue({ problemDetails: { status: 401, title: 'Unauthorized' } });

    const failure = await api.getBoard().catch((error) => error);

    expect(failure).toMatchObject({ status: 401, code: null });
  });
});

describe('the TicTac endpoints', () => {
  const overview = { codeIsSet: true, enabled: true, projectId: 'p1', projectName: 'Project', activities: [] };

  it('getTicTac reads the overview', async () => {
    client.get.mockResolvedValue(ok(overview));

    expect(await api.getTicTac()).toEqual(overview);
    expect(lastCall('get')).toMatchObject({ url: `${BASE}/tictac`, security, throwOnError: false });
  });

  it('saveTicTacOptions puts the switch and the project', async () => {
    client.put.mockResolvedValue(ok(overview));

    await api.saveTicTacOptions({ enabled: true, projectId: 'p1' });

    expect(lastCall('put')).toMatchObject({ url: `${BASE}/tictac/options`, body: { enabled: true, projectId: 'p1' }, security, throwOnError: false });
  });

  it('saveTicTacCode puts the code, and removeTicTacCode deletes it and answers with the overview', async () => {
    client.put.mockResolvedValue(ok(overview));
    client.delete.mockResolvedValue(ok(overview));

    await api.saveTicTacCode('the-code');
    expect(lastCall('put')).toMatchObject({ url: `${BASE}/tictac/code`, body: { code: 'the-code' } });

    expect(await api.removeTicTacCode()).toEqual(overview);
    expect(lastCall('delete')).toMatchObject({ url: `${BASE}/tictac/code`, security, throwOnError: false });
  });

  it('testTicTac posts, and getTicTacProjects reads the projects', async () => {
    client.post.mockResolvedValue(ok({ ok: true, message: 'Connected.' }));
    client.get.mockResolvedValue(ok([{ id: 'p1', name: 'Project' }]));

    expect(await api.testTicTac()).toEqual({ ok: true, message: 'Connected.' });
    expect(lastCall('post').url).toBe(`${BASE}/tictac/test`);

    expect(await api.getTicTacProjects()).toEqual([{ id: 'p1', name: 'Project' }]);
    expect(lastCall('get').url).toBe(`${BASE}/tictac/projects`);
  });

  it('retryTicTacActivity posts and answers with the overview, and there is no delete for an activity', async () => {
    client.post.mockResolvedValue(ok(overview));

    expect('deleteTicTacActivity' in api).toBe(false);
    expect(await api.retryTicTacActivity(5)).toEqual(overview);
    expect(lastCall('post')).toMatchObject({ url: `${BASE}/tictac/activities/5/retry`, security, throwOnError: false });
  });

  it('a refusal keeps the server error name and sentence', async () => {
    client.put.mockResolvedValue(failed({ error: 'TicTacCodeInvalid', message: 'Tic-Tac did not accept that code.' }, 400));

    await expect(api.saveTicTacCode('bad')).rejects.toMatchObject({ status: 400, code: 'TicTacCodeInvalid', message: 'Tic-Tac did not accept that code.' });
  });
});

describe('the notification endpoints', () => {
  const overview = {
    emailConfigured: true,
    fromAddress: 'devops@example.com',
    events: [{ key: 'TicketCreated', enabled: true, recipients: ['a@example.com'] }],
    mails: [],
  };

  it('getNotifications reads the overview', async () => {
    client.get.mockResolvedValue(ok(overview));

    expect(await api.getNotifications()).toEqual(overview);
    expect(lastCall('get')).toMatchObject({ url: `${BASE}/notifications`, security, throwOnError: false });
  });

  it('saveNotificationEvent puts the switch and the addresses of one event, and answers with the overview', async () => {
    client.put.mockResolvedValue(ok(overview));

    expect(await api.saveNotificationEvent('TicketCreated', true, ['a@example.com', 'b@example.com'])).toEqual(overview);

    expect(lastCall('put')).toMatchObject({
      url: `${BASE}/notifications/events/TicketCreated`,
      body: { enabled: true, recipients: ['a@example.com', 'b@example.com'] },
      headers: { 'Content-Type': 'application/json' },
      security,
      throwOnError: false,
    });
  });

  it('sendTestMail posts the address and answers with the result', async () => {
    client.post.mockResolvedValue(ok({ sent: false, error: 'The mail server did not answer.' }));

    expect(await api.sendTestMail('me@example.com')).toEqual({ sent: false, error: 'The mail server did not answer.' });
    expect(lastCall('post')).toMatchObject({ url: `${BASE}/notifications/test`, body: { address: 'me@example.com' }, security, throwOnError: false });
  });

  it('retryNotificationMail posts and answers with the overview', async () => {
    client.post.mockResolvedValue(ok(overview));

    expect(await api.retryNotificationMail(12)).toEqual(overview);
    expect(lastCall('post')).toMatchObject({ url: `${BASE}/notifications/mails/12/retry`, security, throwOnError: false });
  });

  it('a refusal keeps the server error name and sentence (shown under the row)', async () => {
    client.put.mockResolvedValue(failed({ error: 'InvalidRecipient', message: '"nobody" is not a valid email address.' }, 400));

    await expect(api.saveNotificationEvent('TicketCreated', true, ['nobody'])).rejects.toMatchObject({
      status: 400,
      code: 'InvalidRecipient',
      message: '"nobody" is not a valid email address.',
    });
  });
});
