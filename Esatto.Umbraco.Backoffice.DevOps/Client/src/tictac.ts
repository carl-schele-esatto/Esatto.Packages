// The TicTac tab's rules, apart from the element: what a row's state means, what can be done to a row, and when the options have changed.
// The states are the server's (TicTacStates); a test compares the two. Pure; no Umbraco imports.

/** The states a row can be in (the server's TicTacStates). */
export const TICTAC_STATES = ['Pending', 'Creating', 'Failed', 'Created'] as const;

/** One row of the list: the activity made (or waiting to be made, or failed) for a card. Times are ISO text in UTC. */
export interface TicTacActivity {
  id: number;
  ticketId: number;
  ticketTitle: string;
  name: string;
  activityId: string | null;
  projectName: string;
  state: string;
  error: string | null;
  createdUtc: string;
  changedUtc: string;
}

/** The options and the list. The API code is never in it: the server only says whether one is saved. */
export interface TicTacOverview {
  codeIsSet: boolean;
  /** On, with a readable code and a project: what decides whether a new card gets an activity. */
  enabled: boolean;
  projectId: string | null;
  projectName: string | null;
  activities: TicTacActivity[];
}

export interface TicTacProjectOption {
  id: string;
  name: string;
}

export interface TicTacTestResult {
  ok: boolean;
  message: string;
}

export interface TicTacOptions {
  enabled: boolean;
  projectId: string | null;
}

/** The longest code the server takes (TicTacConstants.MaxCodeLength); a test compares the two. */
export const MAX_CODE_LENGTH = 4000;

/** The localization key of a state's name, e.g. `esattoDevOps_tictacState_Failed`; a state this client does not know gets a neutral one. */
export const stateTextKey = (state: string): string =>
  `esattoDevOps_tictacState_${(TICTAC_STATES as readonly string[]).includes(state) ? state : 'unknown'}`;

const HUES: Record<string, number> = { Pending: 38, Creating: 215, Failed: 2, Created: 150 };

/** The hue (degrees) of a state's label: amber while waiting, blue while being made, red when failed, green when made. */
export const stateHue = (state: string): number => HUES[state] ?? 215;

/** Only a row that failed can be tried again. */
export const canRetry = (row: TicTacActivity): boolean => row.state === 'Failed';

/** True while a row waits for the background job or is being made: the list is worth reloading until that is over. */
export const hasWorkInProgress = (rows: readonly TicTacActivity[]): boolean => rows.some((row) => row.state === 'Pending' || row.state === 'Creating');

/** How long the open list waits before looking again: a few seconds while a row is on its way, otherwise often enough to catch a card made by someone else. */
export const refreshDelayMs = (rows: readonly TicTacActivity[]): number => (hasWorkInProgress(rows) ? 3000 : 20000);

/** No project and an empty one are the same thing. */
export const optionsAreChanged = (saved: TicTacOptions, shown: TicTacOptions): boolean =>
  saved.enabled !== shown.enabled || (saved.projectId ?? '') !== (shown.projectId ?? '');

/** A code worth sending: something other than blanks, and no longer than the server takes. */
export const isCodeAcceptable = (code: string): boolean => code.trim().length > 0 && code.length <= MAX_CODE_LENGTH;
