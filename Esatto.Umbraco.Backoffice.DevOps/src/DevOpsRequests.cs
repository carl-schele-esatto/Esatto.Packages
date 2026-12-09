namespace Esatto.Umbraco.Backoffice.DevOps;

// Request bodies. A ticket edit is sent as a TicketEdit.

public sealed record CreateTicketRequest(string Title);

public sealed record SaveColumnsRequest(IReadOnlyList<ColumnDraft> Columns);

public sealed record MoveTicketRequest(int ColumnId, int Index);

public sealed record CommentRequest(string Text);

