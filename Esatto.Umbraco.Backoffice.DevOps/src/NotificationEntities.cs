using NPoco;
using Umbraco.Cms.Infrastructure.Persistence.DatabaseAnnotations;

namespace Esatto.Umbraco.Backoffice.DevOps;

// The two tables of the notification part, prefixed EsattoDevOpsNotification. Public because NPoco and the migration need them.

/// <summary>What to do about one event: send an email or not, and to whom. There is a row only once something was saved for the event; none means off.</summary>
[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class NotificationRuleEntity
{
    public const string TableName = "EsattoDevOpsNotificationRules";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    /// <summary>One of <see cref="NotificationEvents"/>. One row per event.</summary>
    [Column("eventKey")]
    [Length(NotificationConstants.EventKeyMaxLength)]
    [Index(IndexTypes.UniqueNonClustered, Name = "IX_EsattoDevOpsNotificationRules_eventKey")]
    public string EventKey { get; set; } = string.Empty;

    /// <summary>Whether the event sends mail. Switching off keeps the addresses.</summary>
    [Column("enabled")]
    public bool Enabled { get; set; }

    /// <summary>The addresses, one per line, as <see cref="NotificationRecipients"/> made them.</summary>
    [Column("recipients")]
    [Length(NotificationConstants.RecipientsStorageMaxLength)]
    public string Recipients { get; set; } = string.Empty;

    [Column("updatedUtc")]
    public DateTime UpdatedUtc { get; set; }
}

/// <summary>One email to one address: waiting, sent or failed. The subject and body are made when the event happens, so a later rename does not change what was sent.</summary>
[TableName(TableName)]
[PrimaryKey("id", AutoIncrement = true)]
[ExplicitColumns]
public sealed class NotificationMailEntity
{
    public const string TableName = "EsattoDevOpsNotificationMails";

    [Column("id")]
    [PrimaryKeyColumn(AutoIncrement = true, IdentitySeed = 1)]
    public int Id { get; set; }

    /// <summary>One of <see cref="NotificationEvents"/>.</summary>
    [Column("eventKey")]
    [Length(NotificationConstants.EventKeyMaxLength)]
    public string EventKey { get; set; } = string.Empty;

    /// <summary>The card. No foreign key: the row outlives a deleted card.</summary>
    [Column("ticketId")]
    public int TicketId { get; set; }

    /// <summary>The card's title when it happened.</summary>
    [Column("ticketTitle")]
    [Length(DevOpsConstants.TitleMaxLength)]
    public string TicketTitle { get; set; } = string.Empty;

    [Column("recipient")]
    [Length(NotificationConstants.AddressMaxLength)]
    public string Recipient { get; set; } = string.Empty;

    [Column("subject")]
    [Length(NotificationConstants.SubjectMaxLength)]
    public string Subject { get; set; } = string.Empty;

    /// <summary>The message as HTML.</summary>
    [Column("body")]
    [Length(NotificationConstants.BodyMaxLength)]
    public string Body { get; set; } = string.Empty;

    /// <summary>One of <see cref="NotificationStates"/>.</summary>
    [Column("state")]
    [Length(NotificationConstants.StateMaxLength)]
    [Index(IndexTypes.NonClustered, Name = "IX_EsattoDevOpsNotificationMails_state")]
    public string State { get; set; } = NotificationStates.Pending;

    /// <summary>Why the last try failed; null otherwise.</summary>
    [Column("error")]
    [Length(NotificationConstants.ErrorMaxLength)]
    [NullSetting(NullSetting = NullSettings.Null)]
    public string? Error { get; set; }

    [Column("createdUtc")]
    public DateTime CreatedUtc { get; set; }

    [Column("changedUtc")]
    public DateTime ChangedUtc { get; set; }
}
