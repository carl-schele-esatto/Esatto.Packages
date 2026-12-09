// A ticket's status: where it stands, independent of the column it sits in. The list is the server's (DevOpsConstants.Statuses), which
// refuses any other value; a test compares the two. Pure; no Umbraco imports.

export const STATUSES = ['Open', 'OnHold', 'Blocked', 'Resolved'] as const;

export type Status = (typeof STATUSES)[number];

/** What a new ticket has, and what a ticket from before statuses existed counts as. */
export const DEFAULT_STATUS: Status = 'Open';

export const isStatus = (value: string): value is Status => (STATUSES as readonly string[]).includes(value);

/** The localization key of a status's name, e.g. `esattoDevOps_statusOnHold`. */
export const statusTextKey = (status: string): string => `esattoDevOps_status${status}`;

/** The default status is the normal state and stays quiet on a card; any other is shown as a small label. */
export const showsStatusOnCard = (status: string): boolean => status !== DEFAULT_STATUS;

const HUES: Record<Status, number> = { Open: 215, OnHold: 38, Blocked: 2, Resolved: 150 };

/** The hue (degrees) of a status's label: amber for on hold, red for blocked, green for resolved. */
export const statusHue = (status: string): number => (isStatus(status) ? HUES[status] : HUES.Open);
