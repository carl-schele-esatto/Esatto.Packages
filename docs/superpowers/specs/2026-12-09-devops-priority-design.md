# DevOps board: priority on a card

Addendum to the DevOps board design (`2026-12-09-devops-board-design.md`), next to the effort addendum. Requested by Carl: "And a priority dropdown 1 to 5."

## What it is

A card has a **priority** from **1 to 5**, or none ("Not set"). **1 is the highest and 5 the lowest.** Carl did not say which way round it goes; 1 = highest is the usual "P1" reading and is my call. If it should be the other way round, the labels `priorityLevel1` and `priorityLevel5` in `lang/en.ts` and the colours in `Client/src/priority.ts` change; the stored numbers and the API do not.

A new card, and every card from before this change, has no priority.

## Behaviour

- The ticket dialog has a **Priority** dropdown between Status and Effort: "Not set", "1 (highest)", 2, 3, 4, "5 (lowest)". Save is enabled while the choice differs from what was loaded or saved.
- A card on the board shows a small **P1 to P5** label when it has a priority, and nothing when it has none. P1 is red and P2 orange (like a status label); P3 to P5 are neutral, so only the urgent cards draw the eye. Hovering says "Priority 1 (highest)", "Priority 2" and so on.
- Moving a card, or saving the dialog with an older client that does not send the field, leaves the priority as it was.
- Priority and effort are independent of each other. Neither is sent to TicTac, and neither is part of the board search.

## API

- `CardView` and `TicketView` carry `priority`: 1 to 5, or `0` for none.
- `TicketEdit` carries `priority`: 1 to 5, or `0` to take it away; **null or absent leaves it as it is** (as for `status` and `effort`). Any other number is refused with `400 InvalidPriority`.
- The list and the `0` are `DevOpsConstants.PriorityLevels` and `DevOpsConstants.NoPriority`; the client has the same values in `Client/src/priority.ts` and a test compares the two files.

## Storage

One new nullable integer column, `priority`, on `EsattoDevOpsTickets` (null is not set), added to existing sites by a new migration step `add-priority-column` (after `add-effort-column`). A new site gets it with the table, and the step then does nothing.

## Not done

Sorting or filtering the board by priority, putting urgent cards on top of a column, and a total or count per priority.

## How it was verified

Unit tests (server 395, client 161), including the levels against the C# source, values off the scale, the older-client rule, priority and effort being independent, and the migration plan. Live on a backoffice whose database already had everything but the new column: the upgrade step added it, earlier cards read as no priority, the dialog saved, changed and cleared a priority, every level showed on the card with the right colour and hover text, a move kept it, and a card with priority, effort and status showed all three badges in the light and dark themes. SQL Server was not run for this change.
