# DevOps mail server settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the DevOps package send its notification email through a mail server set up in the backoffice (one.com first), and put the Notifications tab's test and recent-email panels in two columns.

**Architecture:** One settings row in the database (password encrypted with Data Protection, write-only). A composite `IDevOpsMailer` sends through MailKit when the row exists and otherwise through Umbraco's own sender, as today. A new element holds the form; the Notifications view arranges the tab.

**Tech Stack:** C# / .NET 10, NPoco + Umbraco migrations, MailKit 4.16.0 (already referenced), xunit + NSubstitute; Lit + TypeScript, vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-devops-mail-settings-design.md`

## Global Constraints

- Table `EsattoDevOpsMailSettings`, columns `id,host,port,security,username,password,fromAddress,fromName,updatedUtc`; migration step `add-mail-settings-table` after `add-notification-tables`. Plan key unchanged.
- Data Protection purpose `Esatto.DevOps.MailPassword.v1`. The password is never returned by the API, never logged, never in `ToString()`.
- Security values `None`, `StartTls`, `SslOnConnect`; default port 587 with `StartTls`. Certificate validation stays on. Timeout 30 s.
- A blank password on save keeps the stored one. Package settings win; otherwise the site's `Umbraco:CMS:Global:Smtp`.
- Controller names start with `DevOps`; both gates stay on every endpoint. Nothing is committed.

## Review Focus

- Saved password cannot be decrypted (key ring replaced): the send must fail with a message saying so, not fall back silently to another server.
- A server that never answers must end as a failed send with a message, not a hung job or a 500 (cancellation that is not the caller's).
- Username cleared on save: the stored password goes too (no sign-in without a username).
- Host typed as a URL (`smtp://send.one.com`) or with spaces: refused with a sentence, not saved.
- `ToString()` of the settings and the exception texts never contain the password.

---

### Task 1: Storage (entity, migration, vault, store)

**Files:**
- Create: `src/MailSettingsEntity.cs`, `src/MailPasswordVault.cs`, `src/MailSettingsStore.cs`
- Modify: `src/DevOpsMigrations.cs`
- Create tests: `TestSupport/InMemoryMailSettingsStore.cs`, `MailPasswordVaultTests.cs`
- Modify tests: `DevOpsMigrationPlanTests.cs` (7 steps, final state `add-mail-settings-table`), `DevOpsEntityGuardTests.cs` (new entity, table-name constant)

**Interfaces:**
- Produces: `MailSettingsEntity` (`Id`, `Host`, `Port`, `Security`, `Username`, `Password`, `FromAddress`, `FromName`, `UpdatedUtc`); `MailSecurity` (`None`, `StartTls`, `SslOnConnect`, `IsKnown(string?)`); `MailSettingsConstants` (limits, `PasswordPurpose`); `MailPasswordVault.Protect(string)` / `Unprotect(string?)` (null when unreadable); `IMailSettingsStore { MailSettingsEntity? Settings(); void Save(MailSettingsEntity); void Delete(); }`.

- [ ] Tests first: vault round-trips, returns null for blank / garbage / another key ring, and a different purpose cannot read TicTac's ciphertext; entity guard and plan tests updated and failing.
- [ ] Implement the entity (`[ExplicitColumns]`, single row like `TicTacSettingsEntity`), the vault (same shape as `TicTacCodeVault`, own purpose), `MailSettingsStore` (read the first row ordered by id; insert when `Id == 0`, else update; `Delete()` removes every row), the migration (`if (!TableExists(...)) Create.Table<MailSettingsEntity>().Do();`) and the plan step.
- [ ] Run: `dotnet test` in `Esatto.Umbraco.Backoffice.DevOps.Tests` — all pass.

### Task 2: Settings service and validation

**Files:**
- Create: `src/MailSettingsService.cs` (service + `MailSettingsView`, `SaveMailSettingsRequest`, `MailServerSettings`)
- Modify: `src/DevOpsErrors.cs` (`MailSettingsInvalid`; 400 by default in `ToResult`)
- Create tests: `MailSettingsServiceTests.cs`

**Interfaces:**
- Consumes: `IMailSettingsStore`, `MailPasswordVault`, `TimeProvider`, `NotificationRecipients.IsValid`.
- Produces: `MailSettingsService.Get() / Save(SaveMailSettingsRequest) / Remove()` each returning `MailSettingsView(bool Saved, string Host, int Port, string Security, string Username, bool HasPassword, string FromAddress, string FromName)` (no password; with nothing saved: empty strings, port 587, `StartTls`); `MailSettingsService.Current()` returning `MailServerSettings?` (`Host, Port, Security, Username?, Password?, FromAddress, FromName?`; `ToString()` redacted).

- [ ] Tests: saving then `Get()` shows the values and `HasPassword` but no password anywhere in the view; blank password keeps the old one; a new password replaces it; username given with no password stored or sent is refused; username cleared drops the password; host `smtp://x`, `a b`, empty, 256 characters refused; port 0 and 65536 refused; unknown security refused; From address missing or invalid refused; fields trimmed; `Remove()` makes `Current()` null; `Current()` carries the clear password; `ToString()` has no password; an unreadable stored password gives `HasPassword == false` and `Current().Password == null` (host and username still returned). Refusals are `DevOpsException(DevOpsError.MailSettingsInvalid, …)`, and nothing is saved when one occurs.
- [ ] Implement `Save` as validate-everything-then-write; use `Uri.CheckHostName` for the host.
- [ ] Run the tests — pass.

### Task 3: Sending (transport, composite mailer, wiring, endpoints)

**Files:**
- Create: `src/MailKitSmtpTransport.cs` (`ISmtpTransport`, `MailKitSmtpTransport`), `src/DevOpsMailer.cs`
- Modify: `src/DevOpsComposer.cs`, `src/NotificationConstants.cs` (new `NotConfiguredMessage`), `src/UmbracoDevOpsMail.cs` and `src/NotificationContracts.cs` (doc comments only), `src/DevOpsNotificationsController.cs`
- Create tests: `TestSupport/FakeSmtpTransport.cs`, `TestSupport/StubSmtpServer.cs`, `MailKitSmtpTransportTests.cs`, `DevOpsMailerTests.cs`
- Modify tests: `DevOpsComposerTests.cs`, `DevOpsNotificationsControllerTests.cs` (7 endpoints, new constructor)

**Interfaces:**
- Consumes: `MailSettingsService.Current()`.
- Produces: `ISmtpTransport.SendAsync(MailServerSettings server, string to, string subject, string htmlBody, CancellationToken)`; `DevOpsMailer(MailSettingsService, ISmtpTransport, [FromKeyedServices(DevOpsMailer.SiteMailerKey)] IDevOpsMailer site) : IDevOpsMailer`; endpoints `GET/PUT/DELETE notifications/mail-settings` returning `MailSettingsView` (PUT body `SaveMailSettingsRequest`).

- [ ] Tests, `DevOpsMailerTests` (fake transport + `FakeMailer` as the site's): with package settings, send goes to the transport with those settings and not to the site; without, goes to the site; `IsConfigured` is true if either; `FromAddress` prefers the package's; username set but password unreadable throws a message naming the password and sends nothing (no fallback).
- [ ] Tests, `MailKitSmtpTransportTests` against a small in-process SMTP stub (security `None`): the message arrives with From (name and address), To, Subject, an HTML body; sign-in is used only when a username is set and the stub sees the right credentials; a wrong password surfaces as an exception that does not contain the password; a server that never answers ends in a `TimeoutException` (transport timeout set to a few hundred ms) while the caller's own cancellation stays an `OperationCanceledException`; an unreachable port throws.
- [ ] Tests, composer: the container can build `IDevOpsMailer` (real composer registrations, with the store, Data Protection and Umbraco's sender replaced), `ISmtpTransport` and `MailSettingsService` are registered as singletons; controller tests for the three endpoints (view without password, refusal is 400 `MailSettingsInvalid`, delete returns the empty view), still gated.
- [ ] Implement. Transport: MimeKit message, `SecureSocketOptions` from the security value (`StartTls` required, not opportunistic), authenticate only with a username, linked token with the 30 s timeout turned into `TimeoutException`. Register the site mailer as a keyed singleton and `DevOpsMailer` as the `IDevOpsMailer`. New `NotConfiguredMessage`: "Email is not set up. Fill in the Mail server settings, or set Umbraco:CMS:Global:Smtp on the site."
- [ ] Run the whole C# suite — pass.

### Task 4: Client (form, layout, language, tests)

**Files:**
- Create: `Client/src/mail-settings.ts` (pure helpers), `Client/src/devops-mail-settings.element.ts`, `Client/test/mail-settings.test.ts`
- Modify: `Client/src/api.ts`, `Client/src/lang/en.ts`, `Client/src/devops-notifications-view.element.ts`, the file that registers elements if the build lists them, and the Danish/other language files if any exist

**Interfaces:**
- Produces: in `api.ts` `MailSettings`, `SaveMailSettings`, `getMailSettings()`, `saveMailSettings(body)`, `removeMailSettings()`; in `mail-settings.ts` `MAIL_SECURITIES`, `DEFAULT_PORT_FOR(security)`, `formFrom(view)`, `requestFrom(form)`, `canSave(form)`; the element `<esatto-devops-mail-settings>` with property `emailConfigured`, firing `mail-settings-change` after a save or removal.

- [ ] Tests (vitest, no DOM): port follows the security choice (587 / 465 / 25) only while the port still holds the previous default; `requestFrom` sends no password when the box is blank; `canSave` needs host and From; a username without a password is allowed only when one is saved.
- [ ] Implement the card: host, port, security select, username, password (placeholder "Saved — leave blank to keep" when `hasPassword`), From address, From name; Save, and "Use the site's settings" when saved; a hint with the one.com values (`send.one.com`, 587 STARTTLS, the full mailbox address as username, From = that mailbox); error text from the API's `message`. The yellow banner is replaced by the card's own state line.
- [ ] Layout: events panel full width; below it a grid `repeat(auto-fit, minmax(min(100%, 460px), 1fr))` with the Mail server card above Send a test email in the left column and Recent emails on the right. Reload the overview on `mail-settings-change`.
- [ ] Run: `npm run build`, `npm test`, `npx tsc --noEmit` in `Esatto.Umbraco.Backoffice.DevOps/Client`.

### Task 5: Verify in the running site

- [ ] Stop only the site process I started, `dotnet build` the site, start it with `dotnet run --launch-profile Umbraco.Web.UI`; the new table exists in the local SQLite database; `GET …/notifications/mail-settings` without sign-in is 401; no errors about the mailer in the log once the background jobs have started (about 60 s after listening).
- [ ] Headless Chrome with a mock of the API: the tab shows the events panel, then the two columns; at a narrow width the columns stack; the card shows both states (nothing saved, saved with a password).
- [ ] Say plainly in the report: a real one.com send was not tried (no credentials), and the form was not seen inside the real backoffice.
