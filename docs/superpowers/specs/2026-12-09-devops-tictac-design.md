# DevOps board: TicTac activities for new cards (design)

Date: 2026-12-09. Package: `Esatto.Umbraco.Backoffice.DevOps`. A short design, in the same style as the status/tags/pictures addendum.

## What Carl asked

"When I create a card, create an activity in TicTac. I want to be able to delete an activity. The api key can be taken from Esatto Maintenance project. You can also look how I call the api from there. Create a tab in the section saying TicTac where we can store options and a list of created activities."

(He also asked whether cards can be sorted by drag and drop inside a column and moved between columns. They can: each column owns a sorter and all columns share one identifier, and the move is saved by `POST tickets/{id}/move`. Nothing to build.)

## What was checked first

**Esatto.Maintenance** (`src/UmbracoProject/Automate/TicTac`) already talks to Tic-Tac Mobile, and this design follows it:

- REST at `https://www.tictacmobile.com/api/rest/`, the account's API code sent as `Authorization: Bearer <code>`.
- An activity is made with `POST v1/activities` and a body with every field set (project, name, empty description, rates 0, `isActive` true, type `WORKHOURS`, `priceMode` `PRICE_IN_PROJECT`, empty price list). Tic-Tac answers 500 to a shorter body. The answer is `{"activityId": "..."}`.
- Tic-Tac refuses anything but letters, digits, spaces, hyphens and parentheses in an activity name (400), and Maintenance cuts the name to 39 characters. Its name for a card is `<card number> - <title>`.
- Before it makes an activity it asks for the project's activities (never cached) and uses one whose name **starts with the card number** (`12345 - This is a test`; what follows the number does not matter, and `123456` is not `12345`), active or switched off, so neither a retry nor an activity made by hand or by Esatto.Maintenance is ever duplicated or changed. (Carl's rule. Cost: a board card #12 and a Maintenance activity "12 - ..." in the same Tic-Tac project count as the same activity.)
- The API code is not in any configuration file. It is typed into Automate › Settings, kept encrypted in that site's database, never sent back to the browser and never logged. In Maintenance's local database it is there, encrypted (AES-GCM, key derived from that site's callback secret), so it can be read back with that secret.

**Tic-Tac's own API page** (https://www.tictacmobile.com/api/): the Activities resource has **GET, POST and PUT** and no DELETE. PUT is `v1/activities/{id}` with name, description, rates, `isActive`, type and `priceMode`. The only way the page offers to retire an activity is `isActive`. 2,500 calls per 24 hours.

So an activity cannot be deleted through the API, and the board has **no delete** for one (Carl, after the first version had "delete = deactivate": he cannot delete in Tic-Tac either). The list keeps every row; a failed row can be tried again.

## Goals

1. A new card gets an activity in Tic-Tac named after it, on the Tic-Tac project chosen in the TicTac tab, without making the board wait for Tic-Tac.
2. A TicTac tab in the DevOps section: the options (the API code, the project, on/off) and the list of activities made, with what happened to each.
3. An activity that already exists for the card (its name starts with the card number) is used, never duplicated or changed.
4. The API code can be entered in the tab, is kept encrypted, and is never shown again.

## Non-goals

- Booking time on the activity (Maintenance does that on merge; the board does not).
- Renaming the activity when the card is renamed, or touching it when the card is deleted or moved. Time may already be booked on it; deleting the card leaves the activity and its row.
- Several Tic-Tac projects or per-column rules. One project, one switch.
- Hours, rates or prices anywhere on a ticket (a standing rule). The activity is made with rate 0 and `PRICE_IN_PROJECT`, as Maintenance does, so the project decides.

Anti-goal: a card that cannot be created, or is slow to create, because Tic-Tac is down.

## Approaches

| | How | Trade-off |
|---|---|---|
| A | Call Tic-Tac inside the "create card" request | Simplest, but the board waits for a third party (up to its timeout) and a failure has nowhere to live. |
| **B** (chosen) | Creating a card writes a *Pending* row; a recurring background job (every 5 s) makes the activity and marks the row *Created* or *Failed*; *Failed* can be retried | The board never waits; every outcome is a row Carl can see; the job runs only on the scheduling server, so a load-balanced site does not make it twice; a restart loses nothing. Cost: the activity shows up within seconds, not instantly. |
| C | An in-process queue with a hosted service | Faster, but a queue is lost on restart and needs its own recovery. Row-based B already has that. |

## Design

**Storage** (a new migration step `add-tictac-tables`, never an edit of an earlier step):

- `EsattoDevOpsTicTacSettings`: one row. `enabled`, `projectId`, `projectName`, `apiCode` (the protected text).
- `EsattoDevOpsTicTacActivities`: `id`, `ticketId` (no foreign key: the row outlives its card), `ticketTitle` (the title when the card was created), `projectId`, `projectName`, `activityId` (null until made), `name`, `state` (`Pending`, `Creating`, `Failed`, `Created`), `error`, `createdUtc`, `changedUtc`.

**The API code** is protected with ASP.NET Core Data Protection (`IDataProtectionProvider`, purpose `Esatto.DevOps.TicTacApiCode.v1`), the framework's own key ring, so the package needs no secret of its own. A stored code that cannot be read (the key ring was lost) counts as none and is entered again. It is write-only: no endpoint returns it, and every message made from a Tic-Tac answer has it blanked out.

**Flow.** `TicketService.Create` tells any `ITicketCreatedHandler` after the transaction has committed (a failing handler never fails the create). The TicTac handler writes a Pending row, but only when the switch is on and a code and a project are saved. `TicTacActivityJob` (every 5 s, 15 s delay) takes each Pending row: it *claims* it (`Pending` → `Creating`, one writer wins), asks Tic-Tac for the project's activities, uses one whose name starts with the card number (an active one first; the row then shows that activity's name), otherwise creates `<card number> - <title>` (Maintenance's name rules), and saves `Created` with the activity id, or `Failed` with the redacted reason. A row stuck in `Creating` for 5 minutes (a crash) becomes `Failed` ("interrupted: check Tic-Tac, then retry"), and retry looks before it creates (an activity made just before the crash is found by its number), so nothing is made twice.

**API** (the same route and gates as the board: backoffice sign-in and the DevOps section): `GET tictac`, `PUT tictac/options`, `PUT tictac/code`, `DELETE tictac/code`, `POST tictac/test`, `GET tictac/projects`, `POST tictac/activities/{id}/retry`. A refusal is the usual problem answer with `error` and `message`.

**Client.** A second section view, `TicTac` (tab next to Board): an options box (code with Save/Remove/Test, project dropdown loaded from Tic-Tac, the on/off switch) and a table of activities (card, activity, state, when, and Try again for a failed row). While any row is `Pending` or `Creating` the list refreshes by itself every 3 s, otherwise every 20 s (so a card made by someone else shows up), and when the window gets focus. Refreshes are quiet and never undo options being edited.

## Rulings (mine; Carl can overrule)

- No delete: Tic-Tac has none (Carl). A failed row stays until it is tried again and made.
- Anyone with access to the DevOps section can change the options and the code, as with the board's column settings. The code can only be replaced or removed, never read.
- The switch cannot be turned on without a code and a project; removing the code turns it off.
- Names follow Maintenance exactly (`<card number> - <title>`, 39 characters, letters, digits, spaces, hyphens, parentheses).
- A card deleted from the board keeps its activity and its row.

## Verification plan

Unit tests with a fake Tic-Tac client and an in-memory store; the real client against a stub HTTP handler for the exact bodies and the redaction; migration, manifest and composer contracts. Live: the scratch host against a local stub Tic-Tac server (create, fail, retry, an activity made by hand, no delete). A round trip against the real Tic-Tac account is a separate step that needs Carl's go-ahead, since it makes a real activity in the company's account.
