namespace Esatto.Umbraco.Backoffice.DevOps;

public sealed record DevOpsUser(Guid Key, string Name);

/// <summary>The backoffice users, as far as the board needs them.</summary>
public interface IDevOpsUsers
{
    /// <summary>The signed-in backoffice user, or null when there is none.</summary>
    Guid? CurrentKey { get; }

    IReadOnlyList<DevOpsUser> All();

    /// <summary>Display names for the given keys; keys of users that no longer exist are omitted.</summary>
    IReadOnlyDictionary<Guid, string> Names(IEnumerable<Guid> keys);

    bool Exists(Guid key);
}

/// <summary>Reduces rich text to the allow-listed tags and attributes. Null or empty input gives "".</summary>
public interface IRichTextSanitizer
{
    string Sanitize(string? html);
}

/// <summary>
/// A ticket as the board needs it: where it sits and what a card shows. Never the description or acceptance criteria, which can
/// hold pictures: loading the board, or moving a card, must not read (or rewrite) them.
/// </summary>
public sealed record DevOpsTicketCard(int Id, int ColumnId, int Position, string Title, Guid? AssigneeKey, string? TagsJson, string? Status, int? Effort, int? Priority);

public interface IDevOpsStore
{
    /// <summary>Runs <paramref name="work"/> in one transaction: it commits only if the work returns, and any exception rolls everything back.</summary>
    T InTransaction<T>(Func<IDevOpsData, T> work);
}

/// <summary>The three tables. Reads return fresh objects; nothing is saved until <c>Insert</c>/<c>Update</c> is called.</summary>
public interface IDevOpsData
{
    /// <summary>All columns, by Position.</summary>
    IReadOnlyList<DevOpsColumnEntity> Columns();

    DevOpsColumnEntity? Column(int id);

    /// <summary>Returns the new id and also sets it on <paramref name="column"/>.</summary>
    int Insert(DevOpsColumnEntity column);

    void Update(DevOpsColumnEntity column);

    void DeleteColumn(int id);

    /// <summary>Every ticket as a card, by ColumnId then Position.</summary>
    IReadOnlyList<DevOpsTicketCard> TicketCards();

    /// <summary>The cards of one column, by Position.</summary>
    IReadOnlyList<DevOpsTicketCard> TicketCardsInColumn(int columnId);

    /// <summary>One ticket as a card, or null.</summary>
    DevOpsTicketCard? TicketCard(int id);

    /// <summary>
    /// Sets only the column and the position of a ticket, leaving every other field (and its updated time) alone. A ticket that is not
    /// there is an error, as for <c>Update</c>.
    /// </summary>
    void SetPlacement(int ticketId, int columnId, int position);

    /// <summary>One whole ticket, with its description and acceptance criteria. Only for showing or editing that ticket.</summary>
    DevOpsTicketEntity? Ticket(int id);

    /// <summary>Returns the new id and also sets it on <paramref name="ticket"/>.</summary>
    int Insert(DevOpsTicketEntity ticket);

    void Update(DevOpsTicketEntity ticket);

    /// <summary>Deletes the ticket and its comments.</summary>
    void DeleteTicket(int id);

    /// <summary>A ticket's comments, by CreatedUtc then Id.</summary>
    IReadOnlyList<DevOpsCommentEntity> Comments(int ticketId);

    DevOpsCommentEntity? Comment(int id);

    /// <summary>Returns the new id and also sets it on <paramref name="comment"/>.</summary>
    int Insert(DevOpsCommentEntity comment);

    void Update(DevOpsCommentEntity comment);

    void DeleteComment(int id);
}
