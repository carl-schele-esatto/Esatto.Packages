using Microsoft.Extensions.Logging;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Email notifications about cards. Which events send mail, and to whom, is set per event (<see cref="SaveEvent"/>). When one happens
/// (<see cref="Handle"/>) it only writes a <see cref="NotificationStates.Pending"/> row per address, so the board never waits for a mail server;
/// <see cref="NotificationMailJob"/> sends them (<see cref="ProcessPendingAsync"/>). Every outcome is a row the Notifications tab shows.
/// </summary>
public sealed class NotificationService(
    INotificationStore store,
    IDevOpsMailer mailer,
    IDevOpsLinks links,
    TimeProvider time,
    ILogger<NotificationService> logger) : ITicketEventHandler
{
    private const string TestSubject = "[DevOps] Test email";
    private const string TestBody = "<p>This is a test email from Esatto DevOps. If you can read it, the site can send mail.</p>";

    // ---- the overview ----

    public NotificationsOverview Overview()
    {
        var rules = store.Rules().ToDictionary(rule => rule.EventKey);
        var events = NotificationEvents.All
            .Select(key => rules.TryGetValue(key, out var rule)
                ? new NotificationEventView(key, rule.Enabled, NotificationRecipients.FromStored(rule.Recipients))
                : new NotificationEventView(key, false, []))
            .ToList();

        return new NotificationsOverview(
            mailer.IsConfigured,
            mailer.FromAddress,
            events,
            store.Mails(NotificationConstants.ListLimit).Select(ToView).ToList());
    }

    private static NotificationMailView ToView(NotificationMailEntity row) =>
        new(row.Id, row.EventKey, row.TicketId, row.TicketTitle, row.Recipient, row.State, row.Error, row.CreatedUtc, row.ChangedUtc);

    // ---- setting an event up ----

    /// <summary>
    /// Saves whether the event sends mail and to which addresses (cleaned; see <see cref="NotificationRecipients.Clean"/>). An event cannot be
    /// switched on for nobody. Switching off keeps the addresses. Refused as a whole: nothing is saved when anything is wrong.
    /// </summary>
    public NotificationsOverview SaveEvent(string key, bool enabled, IReadOnlyList<string>? recipients)
    {
        if (!NotificationEvents.IsKnown(key))
            throw new DevOpsException(DevOpsError.NotificationEventNotFound, "That event does not exist.");

        var addresses = NotificationRecipients.Clean(recipients);
        if (enabled && addresses.Count == 0)
            throw new DevOpsException(DevOpsError.NoRecipients, "Add at least one address before switching the event on.");

        var rule = store.Rule(key) ?? new NotificationRuleEntity { EventKey = key };
        rule.Enabled = enabled;
        rule.Recipients = NotificationRecipients.Format(addresses);
        rule.UpdatedUtc = time.GetUtcNow().UtcDateTime;
        store.SaveRule(rule);
        return Overview();
    }

    // ---- an event happens ----

    /// <summary>Queues one email per address when the event is switched on; nothing otherwise. Quick on purpose: no mail server is called.</summary>
    public void Handle(TicketEvent ticketEvent)
    {
        if (!NotificationEvents.IsKnown(ticketEvent.Kind)) return;
        if (store.Rule(ticketEvent.Kind) is not { Enabled: true } rule) return;

        var addresses = NotificationRecipients.FromStored(rule.Recipients);
        if (addresses.Count == 0) return;

        var (subject, body) = NotificationEvents.IsAgent(ticketEvent.Kind)
            ? (AgentTexts.Subject(ticketEvent.Kind, ticketEvent.Title), AgentTexts.Body(ticketEvent.Kind, ticketEvent.Title, ticketEvent.Links, links.BoardUrl, ticketEvent.Reason))
            : NotificationMail.Compose(ticketEvent, links.BoardUrl);
        var now = time.GetUtcNow().UtcDateTime;
        foreach (var address in addresses)
        {
            store.Insert(new NotificationMailEntity
            {
                EventKey = ticketEvent.Kind,
                TicketId = ticketEvent.TicketId,
                TicketTitle = Cut(ticketEvent.Title, DevOpsConstants.TitleMaxLength),
                Recipient = address,
                Subject = subject,
                Body = body,
                State = NotificationStates.Pending,
                CreatedUtc = now,
                ChangedUtc = now,
            });
        }
    }

    // ---- the test email ----

    /// <summary>Sends one message now (not queued) so that whether the site can send mail is known on the spot; says why when it cannot.</summary>
    public async Task<TestMailResult> SendTestAsync(string? address, CancellationToken cancellationToken)
    {
        var to = address?.Trim() ?? string.Empty;
        if (!NotificationRecipients.IsValid(to))
            throw new DevOpsException(DevOpsError.InvalidRecipient, "That is not a valid email address.");
        if (!mailer.IsConfigured) return new TestMailResult(false, NotificationConstants.NotConfiguredMessage);

        try
        {
            await mailer.SendAsync(to, TestSubject, TestBody, cancellationToken);
            return new TestMailResult(true, null);
        }
        catch (Exception exception) when (exception is not OperationCanceledException)
        {
            logger.LogWarning(exception, "The test email to {Address} could not be sent.", to);
            return new TestMailResult(false, Describe(exception));
        }
    }

    // ---- retry ----

    /// <summary>Puts a Failed email back to Pending, for the job to try again.</summary>
    public NotificationsOverview Retry(int id)
    {
        var row = store.Mail(id) ?? throw NotFound();
        if (row.State != NotificationStates.Failed)
            throw new DevOpsException(DevOpsError.NotificationMailState, "Only an email that failed can be tried again.");
        if (!store.Claim(id, NotificationStates.Failed, NotificationStates.Pending, time.GetUtcNow().UtcDateTime))
            throw new DevOpsException(DevOpsError.NotificationMailState, "It changed while you were doing that. Look at the list again.");

        var again = store.Mail(id)!;
        again.Error = null;
        store.Update(again);
        return Overview();
    }

    // ---- the job ----

    /// <summary>
    /// Sends every Pending email, oldest first; first fails the ones that have been Sending for too long (the site stopped in the middle), and
    /// afterwards deletes the old finished ones. One email's trouble never stops the others. Stopping (the token) puts the email being sent back
    /// to Pending and ends the run.
    /// </summary>
    public async Task ProcessPendingAsync(CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow().UtcDateTime;
        foreach (var id in store.IdsInState(NotificationStates.Sending, now - NotificationConstants.SendingTimeout))
        {
            if (!store.Claim(id, NotificationStates.Sending, NotificationStates.Failed, now)) continue;
            Finish(id, NotificationStates.Failed, "Interrupted: the site stopped while this was being sent. Try it again.");
        }

        foreach (var id in store.IdsInState(NotificationStates.Pending))
        {
            cancellationToken.ThrowIfCancellationRequested();
            if (!store.Claim(id, NotificationStates.Pending, NotificationStates.Sending, time.GetUtcNow().UtcDateTime)) continue; // another server took it

            var row = store.Mail(id);
            if (row is null) continue;

            if (!mailer.IsConfigured)
            {
                Finish(id, NotificationStates.Failed, NotificationConstants.NotConfiguredMessage);
                continue;
            }

            try
            {
                await mailer.SendAsync(row.Recipient, row.Subject, row.Body, cancellationToken);
                Finish(id, NotificationStates.Sent, null);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                store.Claim(id, NotificationStates.Sending, NotificationStates.Pending, time.GetUtcNow().UtcDateTime);
                throw;
            }
            catch (Exception exception)
            {
                logger.LogWarning(exception, "The email {MailId} to {Address} could not be sent.", id, row.Recipient);
                Finish(id, NotificationStates.Failed, Describe(exception));
            }
        }

        store.DeleteFinishedBefore(time.GetUtcNow().UtcDateTime - NotificationConstants.Retention);
    }

    private void Finish(int id, string state, string? error)
    {
        var row = store.Mail(id);
        if (row is null) return;

        row.State = state;
        row.Error = error;
        row.ChangedUtc = time.GetUtcNow().UtcDateTime;
        store.Update(row);
    }

    // ---- helpers ----

    private static DevOpsException NotFound() => new(DevOpsError.NotificationMailNotFound, "That email no longer exists.");

    /// <summary>What went wrong, on one line and short enough for the column.</summary>
    private static string Describe(Exception exception)
    {
        var line = string.Join(' ', exception.Message.Split([' ', '\r', '\n', '\t'], StringSplitOptions.RemoveEmptyEntries));
        if (line.Length == 0) line = exception.GetType().Name;
        return line.Length <= NotificationConstants.ErrorMaxLength ? line : line[..(NotificationConstants.ErrorMaxLength - 1)] + "…";
    }

    private static string Cut(string text, int max) => text.Length <= max ? text : text[..max];
}
