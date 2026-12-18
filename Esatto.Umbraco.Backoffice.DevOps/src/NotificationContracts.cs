namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The mail the notification part sends with. The real one (<see cref="DevOpsMailer"/>) uses the mail server saved on the Notifications tab,
/// and otherwise goes through Umbraco's own sender (<see cref="UmbracoDevOpsMailer"/>) and so the site's SMTP settings.
/// </summary>
public interface IDevOpsMailer
{
    /// <summary>Whether there is a mail server to send through: one saved on the tab, or the site's own (an SMTP host or a pick-up folder).</summary>
    bool IsConfigured { get; }

    /// <summary>The address mail is sent from, when there is one set.</summary>
    string? FromAddress { get; }

    /// <summary>Sends one HTML message to one address. Throws when it cannot.</summary>
    Task SendAsync(string to, string subject, string htmlBody, CancellationToken cancellationToken);
}

/// <summary>Where the board is, as a web address (for the link in a mail). Null outside a request, or when it cannot be worked out.</summary>
public interface IDevOpsLinks
{
    string? BoardUrl { get; }
}

/// <summary>The notification tables. One call is one statement; <see cref="Claim"/> is the one place where "only if it is still in that state" matters.</summary>
public interface INotificationStore
{
    IReadOnlyList<NotificationRuleEntity> Rules();

    NotificationRuleEntity? Rule(string eventKey);

    /// <summary>Inserts the row when <c>Id</c> is 0 (and sets it), otherwise updates it.</summary>
    void SaveRule(NotificationRuleEntity rule);

    /// <summary>The newest rows first, at most <paramref name="limit"/>.</summary>
    IReadOnlyList<NotificationMailEntity> Mails(int limit);

    NotificationMailEntity? Mail(int id);

    /// <summary>Returns the new id and also sets it on <paramref name="row"/>.</summary>
    int Insert(NotificationMailEntity row);

    void Update(NotificationMailEntity row);

    /// <summary>Moves the row from <paramref name="from"/> to <paramref name="to"/> (and sets its changed time) in one statement; false when it was not in <paramref name="from"/>.</summary>
    bool Claim(int id, string from, string to, DateTime nowUtc);

    /// <summary>The ids of the rows in a state, oldest first; with <paramref name="changedBeforeUtc"/> only those not changed since then.</summary>
    IReadOnlyList<int> IdsInState(string state, DateTime? changedBeforeUtc = null);

    /// <summary>Deletes the rows that are done (Sent or Failed) and have not changed since <paramref name="cutoffUtc"/>; gives how many.</summary>
    int DeleteFinishedBefore(DateTime cutoffUtc);
}
