# DevOps email notifications Implementation Plan

> **For agentic workers:** executed inline (superpowers:executing-plans), TDD per task. Steps are the tasks' own; progress is in the ledger `.superpowers/sdd/2026-12-09-devops-board/progress.md` (Batch 10 lines).

**Goal:** a Notifications tab where each card event can be switched on with typed recipient addresses, and a queue that really sends the emails through Umbraco's mail sender.

**Architecture:** the services raise a `TicketEvent` after each commit to `ITicketEventHandler`s (as `ITicketCreatedHandler` does for TicTac); `NotificationService` turns an enabled event into one `Pending` mail row per recipient; `NotificationMailJob` (every 10 s) sends the rows through `IDevOpsMailer` (over Umbraco's `IEmailSender`). Rules and mail rows live in two new tables.

**Tech Stack:** C# / net10.0 / NPoco / Umbraco 18 (server); Lit + TypeScript + Vite + Vitest (client); xUnit.

**Spec:** `docs/superpowers/specs/2026-12-10-devops-notifications-design.md`

## Global Constraints

- Never commit, push or publish without Carl's say-so. Nothing may reach the Lindahls repo.
- No hours, rates or prices in any email. No description, acceptance criteria, comment text or pictures in any email.
- Only fake addresses (`@example.com`) and a stand-in mail server on localhost in tests; a real send only to an address Carl names, with SMTP settings Carl supplies as environment variables (never printed, logged or committed).
- A mail problem never fails or delays a card operation.
- Events and keys: `TicketCreated, TicketMoved, StatusChanged, AssigneeChanged, PriorityChanged, CommentAdded, TicketDeleted` (`NotificationEvents` in `src/NotificationConstants.cs`; the client has the same list in `Client/src/notifications.ts`, compared by a test).

## Review Focus

- A recipient list with a bad address, an eleventh address, duplicates in different case, or line breaks / header injection in an address or in a card title (subject).
- A card title or user name with HTML (`<script>`, `&`) in the email body.
- Two job runs (two servers) must not send the same row twice (`Claim`).
- A site with no SMTP settings: rows fail with a clear reason, the tab warns, cards still work.
- The rules page edited while the list refreshes itself (an unsaved draft must not be overwritten).

## Tasks

1. **Constants, entities, migration** — `NotificationConstants.cs` (events, states, limits), `NotificationEntities.cs` (`NotificationRuleEntity` table `EsattoDevOpsNotificationRules`: id, eventKey, enabled, recipients, updatedUtc; `NotificationMailEntity` table `EsattoDevOpsNotificationMails`: id, eventKey, ticketId, ticketTitle, recipient, subject, body, state, error, createdUtc, changedUtc), `AddNotificationTablesMigration` ("add-notification-tables", after add-priority-column). Tests: entity guard, plan (6 steps), constants.
2. **Store** — `INotificationStore` / `NotificationStore` (+ `InMemoryNotificationStore` in the tests): `Rules()`, `Rule(key)`, `SaveRule`, `Mails(limit)`, `Mail(id)`, `Insert`, `Update`, `Claim`, `IdsInState`, `DeleteOlderThan`. Tests on the in-memory store's contract.
3. **Mail content and recipients** — pure: `NotificationRecipients.Parse/Validate` (split on newline , ;, trim, MailAddress, ≤254, no CR/LF, de-dup case-insensitive, ≤10), `NotificationMail.Compose(TicketEvent, boardUrl)` → (subject, html body; encoded; single-line subject, cut to 200).
4. **Service** — `NotificationService`: `Overview()`, `SaveEvent(key, enabled, recipients)`, `Handle(TicketEvent)` (ITicketEventHandler), `SendTestAsync(address)`, `Retry(id)`, `ProcessPendingAsync(ct)` (recover stuck `Sending`, send, cleanup). `IDevOpsMailer` (+ `UmbracoDevOpsMailer`), `IDevOpsLinks` (+ `UmbracoDevOpsLinks`). New `DevOpsError`s.
5. **Events from the services** — `ITicketEventHandler`, `TicketEvent`; `TicketService` (create, update: status/assignee/priority changes, move to another column, delete) and `CommentService.Add` raise them after the commit; a failing handler is logged and ignored.
6. **API and wiring** — `NotificationsController` (GET, PUT events/{key}, POST test, POST mails/{id}/retry), `NotificationMailJob`, composer registrations, manifest view `Esatto.DevOps.Notifications` (weight 80, pathname `notifications`).
7. **Client** — `notifications.ts` (events, parse/format recipients, row draft/dirty), api calls, `devops-notifications-view.element.ts`, texts, manifest; tests; build.
8. **Live check** — scratch backoffice + a localhost SMTP stand-in: switch on an event, create/move/comment/delete cards, read the mails; no SMTP configured; bad addresses; the tab. Then (only with Carl's SMTP settings and a named address) one real send.
