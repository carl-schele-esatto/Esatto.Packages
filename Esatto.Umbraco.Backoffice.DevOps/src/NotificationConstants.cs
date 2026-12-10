namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// The things that can happen to a card that an email can be sent about. The key is what is stored and sent over the API, so a key is never
/// renamed. The client has the same list (<c>Client/src/notifications.ts</c>) and a test compares the two.
/// </summary>
public static class NotificationEvents
{
    public const string TicketCreated = "TicketCreated";
    public const string TicketMoved = "TicketMoved";
    public const string StatusChanged = "StatusChanged";
    public const string AssigneeChanged = "AssigneeChanged";
    public const string PriorityChanged = "PriorityChanged";
    public const string CommentAdded = "CommentAdded";
    public const string TicketDeleted = "TicketDeleted";

    /// <summary>All of them, in the order the Notifications tab lists them.</summary>
    public static readonly IReadOnlyList<string> All =
        [TicketCreated, TicketMoved, StatusChanged, AssigneeChanged, PriorityChanged, CommentAdded, TicketDeleted];

    public static bool IsKnown(string? key) => key is not null && All.Contains(key);
}

/// <summary>The numbers and names of the notification part of the board, in one place.</summary>
public static class NotificationConstants
{
    /// <summary>The most addresses one event can send to.</summary>
    public const int MaxRecipients = 10;

    /// <summary>The longest address accepted (the limit of an address in the mail standard).</summary>
    public const int AddressMaxLength = 254;

    public const int EventKeyMaxLength = 40;

    /// <summary>The addresses of one event, one per line: room for <see cref="MaxRecipients"/> of the longest.</summary>
    public const int RecipientsStorageMaxLength = MaxRecipients * (AddressMaxLength + 2);

    public const int SubjectMaxLength = 200;
    public const int BodyMaxLength = 4000;
    public const int StateMaxLength = 20;
    public const int ErrorMaxLength = 500;

    /// <summary>The most emails the list in the tab shows, newest first.</summary>
    public const int ListLimit = 50;

    /// <summary>How often the background job looks for emails to send.</summary>
    public static readonly TimeSpan JobPeriod = TimeSpan.FromSeconds(10);

    /// <summary>How long a row may stay in <see cref="NotificationStates.Sending"/> before it is taken to have been interrupted (a crash during the send).</summary>
    public static readonly TimeSpan SendingTimeout = TimeSpan.FromMinutes(5);

    /// <summary>How long an email row is kept (the job deletes older ones).</summary>
    public static readonly TimeSpan Retention = TimeSpan.FromDays(30);

    /// <summary>What is said when the site has no mail settings.</summary>
    public const string NotConfiguredMessage = "Email is not set up on this site (Umbraco:CMS:Global:Smtp).";
}

/// <summary>What has happened to an email row. Stored as text, so a value is never renumbered.</summary>
public static class NotificationStates
{
    /// <summary>Waiting for the background job.</summary>
    public const string Pending = "Pending";

    /// <summary>Claimed by the job, the send under way.</summary>
    public const string Sending = "Sending";

    /// <summary>The mail server accepted it.</summary>
    public const string Sent = "Sent";

    /// <summary>It could not be sent; <c>error</c> says why. Can be tried again.</summary>
    public const string Failed = "Failed";
}
