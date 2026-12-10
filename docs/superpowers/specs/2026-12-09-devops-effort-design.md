# DevOps board: effort on a card

Addendum to the DevOps board design (`2026-12-09-devops-board-design.md`). Requested by Carl: "Add an effort field on the card."

## What it is

A card has an **effort**: its size in story points, picked from a fixed scale: **1, 2, 3, 5, 8, 13**. A card with no estimate has no effort ("Not estimated").

Carl chose story points over a size dropdown (XS to XL) and over hours. The board's standing rule is no hours, rates or prices on tickets, so effort is deliberately a size and not a time. It is not sent to TicTac: activities are still made with rate 0 and `PRICE_IN_PROJECT`.

## Behaviour

- The ticket dialog has an **Effort (story points)** dropdown after Status: "Not estimated", then 1, 2, 3, 5, 8, 13. Save is enabled while the choice differs from what was loaded or saved, like every other field.
- A card on the board shows a small round badge with the number when it has an estimate, and nothing when it has none. Hovering the badge says "N story points".
- Moving a card, or saving the dialog with an older client that does not send the field, leaves the estimate as it was.
- The estimate is not part of the board search.

## API

- `CardView` and `TicketView` carry `effort`: the points, or `0` for not estimated.
- `TicketEdit` carries `effort`: one of the scale, or `0` to take the estimate away; **null or absent leaves it as it is** (an older client that does not know the field, as for `status`). Any other number is refused with `400 InvalidEffort`.
- The scale and the `0` are `DevOpsConstants.EffortPoints` and `DevOpsConstants.NoEffort`. The client has the same values in `Client/src/effort.ts`; a test compares the two files.

## Storage

One new nullable integer column, `effort`, on `EsattoDevOpsTickets` (null is not estimated). Sites that already have the tables get it from a new migration step `add-effort-column` (after `add-tictac-tables`); a new site gets it with the table, and the step then does nothing. Rows from before read as not estimated.

## Not done

- No total of the points per column or on the board.
- No filtering or sorting by effort.
- Not shown to TicTac.

## How it was verified

Unit tests (server 378, client 153), including the scale against the C# source, the refusal of values off the scale, the older-client rule and the migration plan. Live on a backoffice on a database made before the column existed: the upgrade step added it and every earlier card read as not estimated; the dialog saved, changed and cleared an estimate; the badge showed on the card and left it; a move kept the estimate; the dark theme looked right. SQL Server was not run for this change (the same add-column step was verified there for the status column).
