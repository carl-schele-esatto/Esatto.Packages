# DevOps notifications: the package's own mail server settings

Status: approved by Carl on 2026-12-16 (small change; short design). Carl also asked, in the same message, for the Notifications tab's
"Send a test email" and "Recent emails" panels to sit in two columns instead of two rows.

## Intent and why

Notification email goes through Umbraco's own sender, so the mail server has to be set in the site's appsettings
(`Umbraco:CMS:Global:Smtp`); the package deliberately "keeps no mail settings or passwords of its own". Carl wants to set the mail server up in the
backoffice, in the package, and will use one.com for now. one.com: server `send.one.com`, port 587 with STARTTLS (recommended) or 465 with
SSL/TLS, username the full mailbox address, password the mailbox's own (https://help.one.com/hc/en-us/articles/115005594305). The From address
probably has to be that mailbox (not verified).

## Goals

- A "Mail server" form on the Notifications tab: host, port, security (STARTTLS / SSL/TLS / none), username, password, From address (and an
  optional From name). Stored in the database, not in appsettings.
- The password is encrypted with ASP.NET Core Data Protection (the same way as the TicTac API code), is write-only (never sent to the browser;
  blank on save means "keep"), and is never logged.
- If the package settings are filled in they are used for sending; otherwise the site's `Umbraco:CMS:Global:Smtp` is used as before.
- The existing "Send a test email" button tests whichever settings are in use. A failed send says why (the server's own message).
- Layout of the tab: the events panel stays full width; below it two columns: left "Mail server" then "Send a test email", right "Recent emails".

## Non-goals

- OAuth / app passwords flows, several mail servers, per-event From addresses, a one.com preset button (a hint text is enough).
- A switch to accept invalid certificates: certificate checks stay on.
- Copying settings between environments (each environment keeps its own row), or changing the queue/retry behaviour of the mail job.

## Constraints

- Table `EsattoDevOpsMailSettings` is one row; a new migration step `add-mail-settings-table` after `add-notification-tables`. The entity guard and
  migration-plan tests pin names, so they are updated with it.
- MailKit is already a package reference (pinned for security); no new package. Anyone with DevOps section access can change the settings
  (same gate as TicTac); nobody can read the password back. Because the server name and port are free text, that same person can also make
  the site open a connection to any host and port (the test email and the mail job speak SMTP to it); that is inherent to a settable mail
  server, and the reason the gate is the DevOps section and not any backoffice user.
- If the site's Data Protection key ring is replaced, the saved password becomes unreadable: the form then shows "password not set" and a send
  fails with a clear message (same trade-off as TicTac).

## Approaches considered

1. **Package settings in the database with a UI form (chosen)**, modelled on TicTac: matches "set it up in the backoffice", needs no redeploy.
2. Package options bound from appsettings (`IOptions`): no UI, no database, but it is what Carl is moving away from (Umbraco's own setting already does it).
3. A one.com-specific integration: too narrow; a generic SMTP form covers one.com and anything later.

## Design (as decided)

- Storage: `MailSettingsEntity` (id, host, port, security, username, password (encrypted), fromAddress, fromName, updatedUtc), `IMailSettingsStore`,
  `MailPasswordVault` (its own Data Protection purpose string).
- `MailSettingsService`: `Get()` (never the password; says whether the package settings are in use), `Save(request)` with validation, `Remove()`
  (back to the site's own settings), `Current()` (the settings to send with, or null).
- Sending: `DevOpsMailer` replaces `UmbracoDevOpsMailer` as the registered `IDevOpsMailer`: package settings through MailKit (`ISmtpTransport`),
  otherwise the Umbraco sender. `IsConfigured` and `FromAddress` follow whichever is in use.
- API (Notifications controller): `GET/PUT/DELETE notifications/mail-settings`; the test endpoint is unchanged.
- Client: a new `esatto-devops-mail-settings` element (the form, its own save and "use the site's settings" button), pure helpers in `mail-settings.ts`,
  language keys, and the two-column arrangement in the Notifications view.

## Left to the builder

Exact column widths and the narrow-screen fallback, wording of the messages, field order inside the form.
