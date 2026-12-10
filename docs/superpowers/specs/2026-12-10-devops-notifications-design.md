# DevOps board: email notifications

Addendum to the DevOps board design (`2026-12-09-devops-board-design.md`). Requested by Carl: "set up a messaging/notifying system. i don't know for which tasks yet regarding the cards. but send an email to someone when i create a card. make a list of events and let me choose when to email. create an own button next to these". Carl chose **addresses typed in per event** as the recipients, and asked for **real emails** (not a simulation).

## What it is

A third tab, **Notifications**, next to Board and TicTac in the DevOps section. It lists what can happen to a card. For each event you switch it on or off and type the addresses that get an email when it happens. Nothing is on until you switch it on.

```
Board | TicTac | Notifications
 (!) Email is not set up on this site: …            <- only when the site has no SMTP settings

 Event                                   Email   Send to
 A card is created                       [on ]   anna@example.com, per@example.com   [Save]
 A card is moved to another column       [off]
 A card's status changes                 [off]
 A card is assigned to someone else      [off]
 A card's priority changes               [off]
 A comment is added to a card            [off]
 A card is deleted                       [off]

 Send a test email to  [ address ] [Send]

 Recent emails            When   Event   Card   To   State          [Retry]
```

## The events

Each is wired in the service that does it, after the change is committed. The list is one table in `DevOpsConstants`-style code, so a new event is one row plus one call.

| Key | Happens when | The email says |
|---|---|---|
| `TicketCreated` | a card is created | who created it, its title |
| `TicketMoved` | a card changes column (not a reorder inside a column) | from which column to which |
| `StatusChanged` | the status dropdown changes | old status to new status |
| `AssigneeChanged` | the assignee changes, also to or from nobody | old to new assignee |
| `PriorityChanged` | the priority changes | old to new priority |
| `CommentAdded` | a comment is added | who commented |
| `TicketDeleted` | a card is deleted | who deleted it, its title |

Every email also has the card number and title, who did it and a link to the board. **Not in any email:** the description, acceptance criteria, comment text, pictures, tags, effort. Emails leave the backoffice login, so they carry the least that is useful; text can be added later per event. No hours, rates or prices, as everywhere else on the board.

## Recipients and rules

- Per event: **on/off** and **a list of addresses**, at most 10. Shown as **tags** with a cross each, with a box after them for the next one (as the tags of a card; Carl's change after the first version, which had a text area). An address becomes a tag on Enter, comma, semicolon, space or leaving the box, and a pasted list becomes one tag each; Backspace in the empty box takes the last tag away. A tag that cannot be an address is shown red (a hint only: the server's rule is the rule and names the address it refuses). An address still in the box when Save is clicked is saved too. Stored trimmed, case-insensitively de-duplicated.
- An address must be a valid single address (`MailAddress` parse, no display name, no line breaks, at most 254 characters). Anything else is refused with `400 InvalidRecipient` and the row says which.
- An event cannot be switched on without at least one address (`400 NoRecipients`), so the page never shows "on" for something that sends to nobody. Switching it off keeps the addresses.
- One email per recipient (so addresses are not shown to each other and each has its own state).
- The person who did the thing is not left out: if their address is in the list they get the mail.
- Any user with the DevOps section can change the rules (the same access as the rest of the section, as in TicTac).

## Sending

- Mail goes through **Umbraco's own mail sending** (`IEmailSender`), with the site's SMTP settings (`Umbraco:CMS:Global:Smtp`: From, Host, Port, credentials, security). The package has no mail settings of its own and stores no mail password.
- **A queue, like TicTac.** The service writes one `Pending` row per recipient when the event happens (quick, no mail server involved); a background job every 10 seconds sends them, oldest first, one row's trouble never stops the others. A row ends as `Sent` or `Failed` (with the error). **Failed rows are retried by hand** (Retry), not automatically. Rows older than 30 days are deleted.
- **A card is never held up by mail.** If the mail server is down or not set up, the card is created, moved or saved all the same; the row shows `Failed` and why. A handler that throws is logged and ignored, like the TicTac one.
- When the site has no SMTP host (or no From), the tab says so at the top and the rows fail with "Email is not set up on this site"; nothing pretends.
- **Send a test email** sends one message at once (not queued) to an address you type and shows the result or the error on the spot. It is how you find out whether the site's mail settings work.

## API

Under `esatto/devops/notifications`, same access filter as the rest.

- `GET` gives the overview: `emailConfigured`, `fromAddress`, the events (`key`, `enabled`, `recipients` — the names and hints live in the client's language file, like every other text) and the last 50 emails (`id`, `eventKey`, `ticketId`, `ticketTitle`, `recipient`, `state`, `error`, `createdUtc`, `changedUtc`).
- `PUT events/{key}` with `enabled` and `recipients`; gives the overview. Unknown key is `404 NotificationEventNotFound`.
- `POST test` with `address`; gives `sent` and `error`.
- `POST mails/{id}/retry` puts a `Failed` row back to `Pending`; gives the overview.
- The event keys and their order are `NotificationEvents` on the server. The client has the same list in `Client/src/notifications.ts`; a test compares the two, as for effort and priority.

## Storage

Two new tables, from a new migration step `add-notification-tables` (after `add-priority-column`; a site that already has the board gets them on the next start, and the step checks that the tables do not exist first):

- `EsattoDevOpsNotificationRules`: `eventKey` (unique), `enabled`, `recipients` (the addresses, one per line), `updatedUtc`. A missing row means off, no addresses.
- `EsattoDevOpsNotificationMails`: `id`, `eventKey`, `ticketId` (no foreign key: the card may be gone), `ticketTitle`, `recipient`, `subject`, `body`, `state`, `error`, `createdUtc`, `changedUtc`. The subject and body are written when the event happens, so a later rename does not change what was sent.

## Approaches considered

1. **A queue and a background job** (chosen). Slightly more to build, but it is the pattern TicTac already uses here, it survives a mail server that is down or a restart, and the log in the tab shows what happened. Cost: a mail goes out up to about 10 seconds after the event.
2. **Send inside the request, after the commit.** The simplest, and instant, but a slow or broken mail server slows down or breaks creating a card, and there is no record of what was sent.
3. **Fire and forget in the background without a table.** Instant and no table, but a restart loses mail and nothing can be shown or retried.

Recipients: Carl chose typed addresses. Backoffice users or groups, and "the card's assignee or creator", were left out; the assignee could later be a tick-box per event.

## Not done

- No per-user subscriptions, digests, quiet hours or templates; no HTML styling beyond a few plain lines.
- Email is in English only (like the rest of the section's texts today).
- No automatic retry; no delivery or read tracking (`Sent` means the mail server accepted it).
- Nothing for TicTac events, and nothing for edits of the title, description, tags or effort.
- The site's SMTP settings are not edited here; they stay in the site's appsettings.

## How it will be verified

- Server unit tests with an in-memory store and a fake mail sender: the rules (validation, no empty "on"), each event makes the right rows only when on, one row per recipient, the content leaves out the description and comment text, a failing send is recorded and never reaches the card, retry, cleanup, migration plan and table guards, the controller.
- Client unit tests: the event list matches the server's, the texts exist, the draft/dirty logic of a row.
- Live, in the scratch backoffice: a mail server stand-in on localhost that speaks real SMTP (so what is checked is a real send through Umbraco's sender, not a call to a fake), and Umbraco's pick-up folder mode. **A real send needs an SMTP account and an address Carl names; Carl sets the SMTP password himself (environment variable), and it is never printed, logged or committed.**

## As built: one name to know

The controller class is `DevOpsNotificationsController`, not `NotificationsController`: Umbraco refuses to start ("Boot Failed: conflicting routes … multiple controllers with the same name") when two management API controllers anywhere in the site share a class name, and Umbraco has its own `NotificationsController`. A test (`ControllerNamesTests`) keeps every controller of this package starting with `DevOps` or `TicTac`.
