namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>Every rule the services enforce has one of these; the API maps each to an HTTP status and a stable code.</summary>
public enum DevOpsError
{
    NameRequired,
    NameTooLong,
    NameNotUnique,
    ColumnNotEmpty,
    LastColumn,
    ColumnNotFound,
    TicketNotFound,
    CommentNotFound,
    TitleRequired,
    TitleTooLong,
    ContentTooLong,
    ContentTooComplex,
    TextRequired,
    TextTooLong,
    TooManyTags,
    TagTooLong,
    AssigneeNotFound,
    InvalidStatus,
    InvalidEffort,
    InvalidPriority,
    Forbidden,
    TicTacNotConfigured,
    TicTacCodeInvalid,
    TicTacProjectNotFound,
    TicTacActivityNotFound,
    TicTacActivityState,
    TicTacFailed,
    InvalidRecipient,
    TooManyRecipients,
    NoRecipients,
    NotificationEventNotFound,
    NotificationMailNotFound,
    NotificationMailState,
}

public sealed class DevOpsException(DevOpsError error, string message) : Exception(message)
{
    public DevOpsError Error { get; } = error;
}
