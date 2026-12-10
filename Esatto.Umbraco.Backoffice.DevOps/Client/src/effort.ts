// A ticket's effort: story points on a fixed scale, so an estimate is a size and never a number of hours. The scale is the server's
// (DevOpsConstants.EffortPoints), which refuses any other value; a test compares the two. Pure; no Umbraco imports.

export const EFFORT_POINTS = [1, 2, 3, 5, 8, 13] as const;

/** What the server sends for a ticket that is not estimated, and what is sent to take an estimate away. */
export const NO_EFFORT = 0;

export const isEffortPoints = (value: number): boolean => (EFFORT_POINTS as readonly number[]).includes(value);

/** A card that is not estimated stays quiet; an estimate is shown as a small badge. */
export const showsEffortOnCard = (effort: number): boolean => effort !== NO_EFFORT;
