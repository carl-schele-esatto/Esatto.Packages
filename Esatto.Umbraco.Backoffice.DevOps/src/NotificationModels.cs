namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>One event as the Notifications tab shows it: whether it sends mail, and to whom. An event nobody has set up is off with no addresses.</summary>
public sealed record NotificationEventView(string Key, bool Enabled, IReadOnlyList<string> Recipients);

public sealed record NotificationMailView(
    int Id,
    string EventKey,
    int TicketId,
    string TicketTitle,
    string Recipient,
    string State,
    string? Error,
    DateTime CreatedUtc,
    DateTime ChangedUtc);

/// <summary>Everything the tab shows. <paramref name="EmailConfigured"/> is whether the site can send mail at all; <paramref name="FromAddress"/> is the address it sends from, if it has one.</summary>
public sealed record NotificationsOverview(
    bool EmailConfigured,
    string? FromAddress,
    IReadOnlyList<NotificationEventView> Events,
    IReadOnlyList<NotificationMailView> Mails);

/// <summary>The answer to "send a test email": it was sent, or why it was not.</summary>
public sealed record TestMailResult(bool Sent, string? Error);

public sealed record SaveNotificationEventRequest(bool Enabled, IReadOnlyList<string>? Recipients);

public sealed record SendTestMailRequest(string? Address);
