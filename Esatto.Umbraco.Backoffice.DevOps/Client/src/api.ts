// The board's endpoints (DevOpsController) and their shapes — camelCase mirrors of the C# records in src/DevOpsModels.cs.
// Every call goes through the backoffice's shared HTTP client with the user's bearer token, and every failure comes out as one
// DevOpsApiError, so a view never has to look at HTTP details.

import { umbHttpClient } from '@umbraco-cms/backoffice/http-client';
import type { AgentRun, AgentStatus } from './agent.js';
import type { AgentSettings, SaveAgentSettings } from './agent-settings.js';
import type { MailSettings, SaveMailSettings } from './mail-settings.js';
import type { TicTacOptions, TicTacOverview, TicTacProjectOption, TicTacTestResult } from './tictac.js';

export interface Card {
  id: number;
  title: string;
  assigneeKey: string | null;
  assigneeName: string | null;
  tags: string[];
  /** One of the statuses in status.ts. */
  status: string;
  /** Story points (effort.ts), or 0 when the card is not estimated. */
  effort: number;
  /** 1 (highest) to 5 (lowest) (priority.ts), or 0 when none is set. */
  priority: number;
}

export interface Column {
  id: number;
  name: string;
  cards: Card[];
}

export interface Board {
  columns: Column[];
}

export interface Comment {
  id: number;
  text: string;
  authorKey: string;
  authorName: string;
  createdUtc: string;
  updatedUtc: string;
  isEdited: boolean;
  canModify: boolean;
}

export interface Ticket {
  id: number;
  title: string;
  /** Sanitized HTML. */
  description: string;
  /** Sanitized HTML. */
  acceptanceCriteria: string;
  columnId: number;
  assigneeKey: string | null;
  assigneeName: string | null;
  tags: string[];
  status: string;
  /** Story points (effort.ts), or 0 when the ticket is not estimated. */
  effort: number;
  /** 1 (highest) to 5 (lowest), or 0 when none is set. */
  priority: number;
  createdByKey: string;
  createdByName: string;
  createdUtc: string;
  updatedUtc: string;
  comments: Comment[];
}

export interface TicketEdit {
  title: string;
  description: string;
  acceptanceCriteria: string;
  assigneeKey: string | null;
  tags: string[];
  status: string;
  /** Story points, or 0 to take the estimate away. */
  effort: number;
  /** 1 to 5, or 0 to take the priority away. */
  priority: number;
}

/** One column of a "save the column list" request: `id` is null for a column that is new. */
export interface ColumnDraft {
  id: number | null;
  name: string;
}

export interface MoveResult {
  columns: { columnId: number; ticketIds: number[] }[];
}

export interface DevOpsUser {
  key: string;
  name: string;
}

/**
 * A failed request. `status` is the HTTP status (0 when nothing came back); `code` is the server's error name (`NameNotUnique`,
 * `ColumnNotEmpty`, ...) when the answer carried one, otherwise null; `message` is the server's sentence for it.
 *
 * Only a 400 keeps its body: the backoffice's shared client replaces the body of a 404 or a 403 with a generic problem of its own
 * (checked on a running backoffice), so for those the status is all there is: 404 = the ticket, column or comment is gone,
 * 403 = not allowed (someone else's comment, or no access to the section).
 */
export class DevOpsApiError extends Error {
  readonly status: number;
  readonly code: string | null;

  constructor(status: number, code: string | null, message?: string) {
    super(message ?? `The request failed (${status || 'no answer'}${code ? `, ${code}` : ''}).`);
    this.name = 'DevOpsApiError';
    this.status = status;
    this.code = code;
  }
}

export const BASE = '/umbraco/management/api/v1/esatto/devops';

// `security: [bearer]` makes the shared backoffice client attach the user's token.
const security = () => [{ scheme: 'bearer' as const, type: 'http' as const }];
const json = { 'Content-Type': 'application/json' };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function toApiError(failure: unknown, status?: number): DevOpsApiError {
  if (failure instanceof DevOpsApiError) return failure;

  // The shared client's own errors carry the problem as `problemDetails`; ours arrive as the parsed { error, message } body.
  const body = isRecord(failure) && isRecord(failure.problemDetails) ? failure.problemDetails : failure;
  if (!isRecord(body)) return new DevOpsApiError(status ?? 0, null);

  return new DevOpsApiError(
    status ?? (typeof body.status === 'number' ? body.status : 0),
    typeof body.error === 'string' ? body.error : null,
    typeof body.message === 'string' ? body.message : undefined,
  );
}

interface Answer {
  data?: unknown;
  error?: unknown;
  response?: { status: number };
}

async function send<T>(request: () => Promise<unknown>): Promise<T> {
  let answer: Answer;
  try {
    answer = (await request()) as Answer;
  } catch (failure) {
    throw toApiError(failure);
  }

  if (answer.error !== undefined) throw toApiError(answer.error, answer.response?.status);
  return answer.data as T;
}

const get = <T>(path: string) => send<T>(() => umbHttpClient.get({ url: `${BASE}/${path}`, security: security(), throwOnError: false }));
const post = <T>(path: string, body: unknown) =>
  send<T>(() => umbHttpClient.post({ url: `${BASE}/${path}`, body, headers: json, security: security(), throwOnError: false }));
const put = <T>(path: string, body: unknown) =>
  send<T>(() => umbHttpClient.put({ url: `${BASE}/${path}`, body, headers: json, security: security(), throwOnError: false }));
const del = <T>(path: string) => send<T>(() => umbHttpClient.delete({ url: `${BASE}/${path}`, security: security(), throwOnError: false }));
const remove = (path: string) => del<undefined>(path);

export const getBoard = () => get<Board>('board');

/** Replaces the column list: drafts with an id are kept (and renamed), the rest are new, positions follow the order, columns left out are deleted. */
export const saveColumns = (columns: ColumnDraft[]) => put<Board>('board/columns', { columns });

export const createTicket = (title: string) => post<Ticket>('tickets', { title });
export const getTicket = (id: number) => get<Ticket>(`tickets/${id}`);
export const updateTicket = (id: number, edit: TicketEdit) => put<Ticket>(`tickets/${id}`, edit);

/** `index` is where the ticket ends up in the column, counted without the ticket itself. */
export const moveTicket = (id: number, columnId: number, index: number) => post<MoveResult>(`tickets/${id}/move`, { columnId, index });
export const deleteTicket = (id: number) => remove(`tickets/${id}`);

export const addComment = (ticketId: number, text: string) => post<Comment>(`tickets/${ticketId}/comments`, { text });
export const editComment = (id: number, text: string) => put<Comment>(`comments/${id}`, { text });
export const deleteComment = (id: number) => remove(`comments/${id}`);

export const getUsers = () => get<DevOpsUser[]>('users');

// The TicTac tab. The API code is only ever sent in: no answer carries it.
export const getTicTac = () => get<TicTacOverview>('tictac');
export const saveTicTacOptions = (options: TicTacOptions) => put<TicTacOverview>('tictac/options', options);
export const saveTicTacCode = (code: string) => put<TicTacOverview>('tictac/code', { code });
export const removeTicTacCode = () => del<TicTacOverview>('tictac/code');
export const testTicTac = () => post<TicTacTestResult>('tictac/test', undefined);
export const getTicTacProjects = () => get<TicTacProjectOption[]>('tictac/projects');

/** Puts a failed row back in the queue. There is no delete for an activity: Tic-Tac has none. Answers with the list as it is now. */
export const retryTicTacActivity = (id: number) => post<TicTacOverview>(`tictac/activities/${id}/retry`, undefined);

// The Notifications tab (NotificationsController): which card events send email, to whom, and the log of what was sent. camelCase mirrors
// of the C# records. Times are ISO text in UTC.

/** One card event: whether it sends email, and to which addresses (kept when it is switched off). */
export interface NotificationEvent {
  /** One of NOTIFICATION_EVENTS (notifications.ts); a server newer than this client may send another. */
  key: string;
  enabled: boolean;
  recipients: string[];
}

/** One email in the log: queued as `Pending`, taken by the background job as `Sending`, then `Sent` or `Failed` (with `error`). */
export interface NotificationMail {
  id: number;
  eventKey: string;
  ticketId: number;
  /** The card's title when the email was written; the card may be gone or renamed since. */
  ticketTitle: string;
  recipient: string;
  state: 'Pending' | 'Sending' | 'Sent' | 'Failed';
  error: string | null;
  createdUtc: string;
  changedUtc: string;
}

export interface NotificationsOverview {
  /** False when there is no mail server (none saved on the tab, and none in Umbraco:CMS:Global:Smtp): emails are listed as failed. */
  emailConfigured: boolean;
  /** The address emails are sent from, when there is one. */
  fromAddress: string | null;
  events: NotificationEvent[];
  /** The latest emails, newest first. */
  mails: NotificationMail[];
}

export interface TestMailResult {
  sent: boolean;
  error: string | null;
}

export const getNotifications = () => get<NotificationsOverview>('notifications');

/** Sets one event's switch and addresses. 400s: `InvalidRecipient`, `TooManyRecipients`, `NoRecipients` (on with nobody to send to). Answers with the overview. */
export const saveNotificationEvent = (key: string, enabled: boolean, recipients: string[]) =>
  put<NotificationsOverview>(`notifications/events/${encodeURIComponent(key)}`, { enabled, recipients });

/** Sends one email at once (not queued) to the address and says whether it went. */
export const sendTestMail = (address: string) => post<TestMailResult>('notifications/test', { address });

/** Puts a failed email back in the queue. Answers with the overview as it is now. */
export const retryNotificationMail = (id: number) => post<NotificationsOverview>(`notifications/mails/${id}/retry`, undefined);

// The mail server form on the Notifications tab. The password only ever travels from here to the server: no answer carries it.

/** The saved mail server, or (`saved: false`) what a new form starts with while the site's own mail settings are in use. */
export const getMailSettings = () => get<MailSettings>('notifications/mail-settings');

/** Saves the form. A `null` password keeps the saved one. 400 `MailSettingsInvalid` says what is wrong in `message`. Answers with the saved server. */
export const saveMailSettings = (settings: SaveMailSettings) => put<MailSettings>('notifications/mail-settings', settings);

/** Forgets the saved mail server and its password; the site's own mail settings are used again. */
export const removeMailSettings = () => del<MailSettings>('notifications/mail-settings');

// The delivery side (DevOpsAgentController, under agent/): where a ticket is in the agent loop, and what a person can do about it. camelCase
// mirrors of the C# records (AgentRunView, AgentStatus, AgentSettingsView); the shapes are in agent.ts and agent-settings.ts.

/** Who is signed in, for deciding which actions to offer. The server decides again on every call. */
export interface AgentMe {
  isEsatto: boolean;
}

export const getAgentMe = () => get<AgentMe>('agent/me');

/** The newest run of a ticket, or null when it never had one (the server answers 204). */
export const getAgentRun = async (ticketId: number): Promise<AgentRun | null> => (await get<AgentRun | '' | undefined>(`agent/run/${ticketId}`)) || null;

/** The most tickets the server answers for in one call (AgentService.RunsMax). */
export const RUNS_PER_CALL = 500;

/** The newest run of each of the tickets, for a board that shows every card's state; a ticket without a run is left out. Asks in pieces when there are many. */
export async function getAgentRuns(ticketIds: number[]): Promise<AgentRun[]> {
  const pieces: number[][] = [];
  for (let start = 0; start < ticketIds.length; start += RUNS_PER_CALL) pieces.push(ticketIds.slice(start, start + RUNS_PER_CALL));

  const answers = await Promise.all(pieces.map((piece) => get<AgentRun[]>(`agent/runs?${piece.map((id) => `ticketIds=${id}`).join('&')}`)));
  return answers.flat();
}

// What a person does about a run. Each answers with the run as it is now; a refusal is a 400 whose `message` is the server's sentence.
export const handToClaude = (ticketId: number) => post<AgentRun>(`agent/run/${ticketId}/hand`, undefined);
export const approveChange = (ticketId: number) => post<AgentRun>(`agent/run/${ticketId}/approve`, undefined);
export const sendBackForChanges = (ticketId: number, comment: string) => post<AgentRun>(`agent/run/${ticketId}/needs-changes`, { comment });
export const allowOnTest = (ticketId: number) => post<AgentRun>(`agent/run/${ticketId}/allow-test`, undefined);
export const takeOffTest = (ticketId: number) => post<AgentRun>(`agent/run/${ticketId}/take-off`, undefined);

/** Whether the loop can do its work (Esatto only). */
export const getAgentStatus = () => get<AgentStatus>('agent/status');

/** Asks for Test to be rebuilt at the next poll (Esatto only). */
export const rebuildTest = () => post<undefined>('agent/test/rebuild', undefined);

// The Agent settings (Esatto only). The private key only ever travels from here to the server: no answer carries it.
export const getAgentSettings = () => get<AgentSettings>('agent/settings');

/** Saves the form. A `null` private key keeps the saved one. 400 `AgentSettingsInvalid` says what is wrong in `message`. */
export const saveAgentSettings = (settings: SaveAgentSettings) => put<AgentSettings>('agent/settings', settings);
