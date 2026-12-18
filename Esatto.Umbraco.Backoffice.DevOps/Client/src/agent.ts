// The delivery side of a ticket, apart from the elements: what a run is (the server's AgentRunView), which actions a person is offered on it,
// what a client is and is not shown, and the labels. The states, the sentences the client has to recognise and the limits are the server's
// (AgentStates, DeliveryRules, AgentReasons, DevOpsConstants); a test compares them with the C# source. The server decides again on every call:
// what is offered here is only what would not be refused. Pure; no Umbraco imports.

/** Where a ticket is in the agent loop, in the order of a change on its way (the server's AgentStates). */
export const AGENT_STATES = ['Queued', 'Working', 'InReview', 'OnTest', 'NeedsChanges', 'Held', 'Deploying', 'Live', 'Failed'] as const;

/** The things a person can do to a run. */
export const AGENT_ACTIONS = ['hand', 'approve', 'needsChanges', 'allowTest', 'takeOff'] as const;

export type AgentAction = (typeof AGENT_ACTIONS)[number];

/** The newest run of a ticket (the server's AgentRunView, camelCase). A client is sent no pull request, no cost and no machinery reasons. */
export interface AgentRun {
  runId: number;
  ticketId: number;
  /** One of AGENT_STATES; a server newer than this client may send another. */
  state: string;
  /** Esatto: the server's own English sentence. A client: a plain Swedish note, or null when there is none. */
  reason: string | null;
  prNumber: number | null;
  prUrl: string | null;
  /** What the writer said it did, in Swedish. */
  summarySv: string | null;
  /** Where to look at the change on Test, while it is there. */
  testLinks: string[];
  /** The client has said OK to the change as it is now. */
  clientOk: boolean;
  /** US dollars; Esatto only. */
  costUsd: number | null;
  /** The merge is being asked for: the change can no longer be sent back or taken off Test. */
  merging: boolean;
}

/** Whether the loop can do its work (the server's AgentStatus); Esatto only. */
export interface AgentStatus {
  configured: boolean;
  /** What is wrong with reaching GitHub, or with the saved key; null when nothing is. */
  problem: string | null;
  lastReadUtc: string | null;
  /** Says when Test is stuck. */
  testProblem: string | null;
}

/** DeliveryRules.NeedsDecision: a change in review that the reviewer could not settle. Esatto sees this reason as it is. */
export const NEEDS_DECISION_REASON = 'Needs an Esatto decision.';

/** DeliveryRules.DeployFailed: merged, and the deploy to Live failed. Esatto sees this reason as it is. */
export const DEPLOY_FAILED_REASON = 'The deploy failed.';

/** What a reason starts with when the change waits for a clash to clear (AgentReasons.IsConflict). */
export const CONFLICT_REASON_PREFIX = 'conflicts with ';

/** The most a client can write when asking for changes: a comment's limit (DevOpsConstants.CommentMaxLength) less the words the server puts in front. */
export const NEEDS_CHANGES_MAX_LENGTH = 4000 - 'Behöver ändras: '.length;

/** How many links to Test one change shows (AgentConstants.TestLinksMax). */
const TEST_LINKS_MAX = 10;

const isState = (state: string): boolean => (AGENT_STATES as readonly string[]).includes(state);

/** The localization key of a state's label; a state this client does not know gets a neutral one. */
export const stateLabelKey = (state: string): string => `esattoDevOps_agentState_${isState(state) ? state : 'unknown'}`;

export type StateTone = 'quiet' | 'busy' | 'attention' | 'good' | 'bad';

/** How a state looks: the one that asks the client to look is the loudest, a change that is live is green, one that failed is red. */
export function stateTone(state: string): StateTone {
  switch (state) {
    case 'OnTest':
      return 'attention';
    case 'Live':
      return 'good';
    case 'Failed':
      return 'bad';
    case 'Working':
    case 'InReview':
    case 'Deploying':
      return 'busy';
    default:
      return 'quiet';
  }
}

// A run that nothing will move until a person decides: on hold, waiting out a clash with main or with another change, or merged with a deploy
// that failed. A new hand-over replaces it (the server ends the old run quietly).
const isReplaceable = (run: AgentRun): boolean =>
  run.state === 'Held' ||
  (run.state === 'Queued' && (run.reason ?? '').startsWith(CONFLICT_REASON_PREFIX)) ||
  (run.state === 'Deploying' && run.reason === DEPLOY_FAILED_REASON);

// A run that has ended: it is not going to do anything more, a new hand-over makes a new run.
const isOver = (run: AgentRun): boolean => run.state === 'Live' || run.state === 'Failed' || run.state === 'NeedsChanges';

/**
 * The actions to offer. A client gets only the answers to a change on Test (approve it, unless that is done, or send it back) and not while it
 * is being merged. Esatto gets those too (it is how the loop is tried out), and hands a ticket over when nothing is going on or nothing will
 * move without it, takes a change off Test, and lets a change that needs a decision onto it.
 */
export function availableActions(run: AgentRun | null, isEsatto: boolean): AgentAction[] {
  if (run === null) return isEsatto ? ['hand'] : [];

  // A state this client does not know matches none of the rules below, so it offers nothing.
  const actions: AgentAction[] = [];
  if (isEsatto && (isOver(run) || isReplaceable(run))) actions.push('hand');

  if (run.state === 'OnTest' && !run.merging) {
    if (!run.clientOk) actions.push('approve');
    actions.push('needsChanges');
  }

  if (isEsatto) {
    if (run.state === 'InReview' && run.reason === NEEDS_DECISION_REASON) actions.push('allowTest');
    if ((run.state === 'InReview' || run.state === 'OnTest') && !run.merging) actions.push('takeOff');
  }

  return actions;
}

/** "Hand to Claude" for a ticket that never had a run, "Rerun" when there was one. */
export const handLabelKey = (run: AgentRun | null): string => (run === null ? 'esattoDevOps_agentHand' : 'esattoDevOps_agentRerun');

/** The run as a person may see it. The server already leaves these out for a client; this is the second lock. */
export function runForRole(run: AgentRun, isEsatto: boolean): AgentRun {
  return isEsatto ? run : { ...run, prNumber: null, prUrl: null, costUsd: null };
}

/** Esatto always sees the section (to hand a ticket over); a client only once there is a run. */
export const showsDeliverySection = (run: AgentRun | null, isEsatto: boolean): boolean => isEsatto || run !== null;

/** The runs by ticket id; of two runs of one ticket the newer (the higher run id) is kept. */
export function indexRuns(runs: AgentRun[]): Record<number, AgentRun> {
  const byTicket: Record<number, AgentRun> = {};
  for (const run of runs) if (byTicket[run.ticketId] === undefined || run.runId > byTicket[run.ticketId].runId) byTicket[run.ticketId] = run;
  return byTicket;
}

/** Whether an address from the server is one to link to: a web address, nothing that runs script. */
export const isWebAddress = (link: string): boolean => /^https?:\/\/[^\s]+$/i.test(link);

/** The addresses to look at on Test: web addresses only, at most ten. */
export function testLinksOf(run: AgentRun): string[] {
  return run.testLinks.filter(isWebAddress).slice(0, TEST_LINKS_MAX);
}

/** What the client wrote is sent back as a comment: something, and not more than a comment takes. */
export function needsChangesValid(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.length > 0 && trimmed.length <= NEEDS_CHANGES_MAX_LENGTH;
}
