// A ticket's priority: 1 (highest) to 5 (lowest). The list is the server's (DevOpsConstants.PriorityLevels), which refuses any other
// value; a test compares the two. Pure; no Umbraco imports.

export const PRIORITIES = [1, 2, 3, 4, 5] as const;

/** What the server sends for a ticket with no priority, and what is sent to take a priority away. */
export const NO_PRIORITY = 0;

export const isPriority = (value: number): boolean => (PRIORITIES as readonly number[]).includes(value);

/** The localization key of a level's name, e.g. `esattoDevOps_priorityLevel1` ("1 (highest)"). */
export const priorityTextKey = (level: number): string => `esattoDevOps_priorityLevel${level}`;

/** A card with no priority stays quiet; any level is shown as a small badge. */
export const showsPriorityOnCard = (priority: number): boolean => priority !== NO_PRIORITY;

const HUES: Record<number, number> = { 1: 2, 2: 28 };

/** The hue (degrees) of the badge for the two most urgent levels (red for 1, orange for 2); every other level is neutral (null). */
export const priorityHue = (priority: number): number | null => HUES[priority] ?? null;
