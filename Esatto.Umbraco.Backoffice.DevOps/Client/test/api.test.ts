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

  describe('the mail server', () => {
    const settings = {
      saved: true,
      host: 'send.one.com',
      port: 587,
      security: 'StartTls',
      username: 'devops@example.com',
      hasPassword: true,
      fromAddress: 'devops@example.com',
      fromName: 'Esatto DevOps',
    };

    it('getMailSettings reads the saved server (never a password)', async () => {
      client.get.mockResolvedValue(ok(settings));

      expect(await api.getMailSettings()).toEqual(settings);
      expect(lastCall('get')).toMatchObject({ url: `${BASE}/notifications/mail-settings`, security, throwOnError: false });
    });

    it('saveMailSettings puts the form (the password in the body, null to keep the saved one) and answers with the saved server', async () => {
      client.put.mockResolvedValue(ok(settings));
      const request = { host: 'send.one.com', port: 587, security: 'StartTls', username: 'devops@example.com', password: null, fromAddress: 'devops@example.com', fromName: '' };

      expect(await api.saveMailSettings(request)).toEqual(settings);
      expect(lastCall('put')).toMatchObject({
        url: `${BASE}/notifications/mail-settings`,
        body: request,
        headers: { 'Content-Type': 'application/json' },
        security,
        throwOnError: false,
      });
    });

    it('removeMailSettings deletes the saved server and answers with the empty form', async () => {
      client.delete.mockResolvedValue(ok({ ...settings, saved: false, host: '' }));

      expect(await api.removeMailSettings()).toMatchObject({ saved: false });
      expect(lastCall('delete')).toMatchObject({ url: `${BASE}/notifications/mail-settings`, security, throwOnError: false });
    });

    it('a refusal keeps the error name and the sentence for the form', async () => {
      client.put.mockResolvedValue(failed({ error: 'MailSettingsInvalid', message: "Enter the mail server's name on its own, like send.one.com (no smtp://, port or path)." }, 400));

      await expect(api.saveMailSettings({ host: 'smtp://x', port: 587, security: 'StartTls', username: '', password: null, fromAddress: 'a@example.com', fromName: '' })).rejects.toMatchObject({
        status: 400,
        code: 'MailSettingsInvalid',
        message: "Enter the mail server's name on its own, like send.one.com (no smtp://, port or path).",
      });
    });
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

describe('the delivery endpoints (the agent)', () => {
  const AGENT = `${BASE}/agent`;
  const json = { 'Content-Type': 'application/json' };

  it('getMe asks who is signed in', async () => {
    client.get.mockResolvedValue(ok({ isEsatto: true }));

    expect(await api.getAgentMe()).toEqual({ isEsatto: true });
    expect(lastCall('get')).toMatchObject({ url: `${AGENT}/me`, security, throwOnError: false });
  });

  it('getRun asks for the newest run of a ticket, and a ticket that never had one (204) is null', async () => {
    client.get.mockResolvedValueOnce(ok({ runId: 3, state: 'Working' }));
    expect(await api.getAgentRun(7)).toEqual({ runId: 3, state: 'Working' });
    expect(lastCall('get')).toMatchObject({ url: `${AGENT}/run/7` });

    client.get.mockResolvedValueOnce(ok(undefined, 204));
    expect(await api.getAgentRun(8)).toBeNull();
    client.get.mockResolvedValueOnce(ok('', 204));
    expect(await api.getAgentRun(9)).toBeNull();
  });

  it('getRuns asks for every card in one call, in pieces of at most 500 tickets, and asks for nothing when there are no tickets', async () => {
    client.get.mockResolvedValue(ok([]));
    expect(await api.getAgentRuns([])).toEqual([]);
    expect(client.get).not.toHaveBeenCalled();

    client.get.mockResolvedValueOnce(ok([{ runId: 1 }]));
    expect(await api.getAgentRuns([3, 4])).toEqual([{ runId: 1 }]);
    expect(lastCall('get')).toMatchObject({ url: `${AGENT}/runs?ticketIds=3&ticketIds=4` });

    client.get.mockReset();
    client.get.mockResolvedValueOnce(ok([{ runId: 1 }])).mockResolvedValueOnce(ok([{ runId: 2 }]));
    const many = Array.from({ length: 501 }, (_, index) => index + 1);
    expect(await api.getAgentRuns(many)).toEqual([{ runId: 1 }, { runId: 2 }]);
    expect(client.get).toHaveBeenCalledTimes(2);
    expect((client.get.mock.calls[1][0] as Call).url).toBe(`${AGENT}/runs?ticketIds=501`);
  });

  it('hand, approve, allow-test and take-off post to the ticket s run, and needs-changes sends what the client wrote', async () => {
    client.post.mockResolvedValue(ok({ runId: 3 }));

    await api.handToClaude(7);
    expect(lastCall('post')).toMatchObject({ url: `${AGENT}/run/7/hand`, security, throwOnError: false });
    await api.approveChange(7);
    expect(lastCall('post')).toMatchObject({ url: `${AGENT}/run/7/approve` });
    await api.allowOnTest(7);
    expect(lastCall('post')).toMatchObject({ url: `${AGENT}/run/7/allow-test` });
    await api.takeOffTest(7);
    expect(lastCall('post')).toMatchObject({ url: `${AGENT}/run/7/take-off` });
    await api.sendBackForChanges(7, 'Knappen ska vara blå');
    expect(lastCall('post')).toMatchObject({ url: `${AGENT}/run/7/needs-changes`, body: { comment: 'Knappen ska vara blå' }, headers: json });
  });

  it('the status, the rebuild of Test and the settings go where the server has them', async () => {
    client.get.mockResolvedValue(ok({ configured: true }));
    client.post.mockResolvedValue({ data: undefined, response: { status: 204 } });
    client.put.mockResolvedValue(ok({ saved: true }));

    await api.getAgentStatus();
    expect(lastCall('get')).toMatchObject({ url: `${AGENT}/status` });
    await api.rebuildTest();
    expect(lastCall('post')).toMatchObject({ url: `${AGENT}/test/rebuild` });
    await api.getAgentSettings();
    expect(lastCall('get')).toMatchObject({ url: `${AGENT}/settings` });
    await api.saveAgentSettings({ repository: 'esatto-ab/lindahls' } as never);
    expect(lastCall('put')).toMatchObject({ url: `${AGENT}/settings`, body: { repository: 'esatto-ab/lindahls' }, headers: json });
  });

  it('a refusal comes out as one DevOpsApiError with the server s code and sentence', async () => {
    client.post.mockResolvedValue(failed({ error: 'AgentRunState', message: 'That change is not on Test, so there is nothing to approve.' }, 400));

    const error = await api.approveChange(7).catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(DevOpsApiError);
    expect(error).toMatchObject({ status: 400, code: 'AgentRunState', message: 'That change is not on Test, so there is nothing to approve.' });
  });
});
