namespace Esatto.Umbraco.Backoffice.DevOps;

// The shapes the Management API sends and receives (System.Text.Json, camelCase).

public sealed record BoardView(IReadOnlyList<ColumnView> Columns);

public sealed record ColumnView(int Id, string Name, IReadOnlyList<CardView> Cards);

/// <param name="Effort">Story points (<see cref="DevOpsConstants.EffortPoints"/>), or <see cref="DevOpsConstants.NoEffort"/> when the card is not estimated.</param>
/// <param name="Priority">1 (highest) to 5 (lowest), or <see cref="DevOpsConstants.NoPriority"/> when none is set.</param>
public sealed record CardView(int Id, string Title, Guid? AssigneeKey, string? AssigneeName, IReadOnlyList<string> Tags, string Status, int Effort, int Priority);

/// <param name="Effort">Story points, or <see cref="DevOpsConstants.NoEffort"/> when the ticket is not estimated.</param>
/// <param name="Priority">1 (highest) to 5 (lowest), or <see cref="DevOpsConstants.NoPriority"/> when none is set.</param>
public sealed record TicketView(
    int Id,
    string Title,
    string Description,
    string AcceptanceCriteria,
    int ColumnId,
    Guid? AssigneeKey,
    string? AssigneeName,
    IReadOnlyList<string> Tags,
    string Status,
    int Effort,
    int Priority,
    Guid CreatedByKey,
    string CreatedByName,
    DateTime CreatedUtc,
    DateTime UpdatedUtc,
    IReadOnlyList<CommentView> Comments);

public sealed record CommentView(
    int Id,
    string Text,
    Guid AuthorKey,
    string AuthorName,
    DateTime CreatedUtc,
    DateTime UpdatedUtc,
    bool IsEdited,
    bool CanModify);

/// <summary>One column in a "save the column list" request: <c>Id</c> is null for a column that is new.</summary>
public sealed record ColumnDraft(int? Id, string Name);

/// <param name="Status">One of <see cref="DevOpsConstants.Statuses"/>; null leaves the status as it is (an older client that does not know it).</param>
/// <param name="Effort">One of <see cref="DevOpsConstants.EffortPoints"/>, or <see cref="DevOpsConstants.NoEffort"/> to take the estimate away; null leaves it as it is (an older client that does not know it).</param>
/// <param name="Priority">One of <see cref="DevOpsConstants.PriorityLevels"/>, or <see cref="DevOpsConstants.NoPriority"/> to take the priority away; null leaves it as it is (an older client that does not know it).</param>
public sealed record TicketEdit(
    string Title, string? Description, string? AcceptanceCriteria, Guid? AssigneeKey, IReadOnlyList<string> Tags, string? Status = null, int? Effort = null, int? Priority = null);

/// <summary>The ticket ids of one column, top to bottom.</summary>
public sealed record ColumnOrder(int ColumnId, IReadOnlyList<int> TicketIds);

/// <summary>After a move: the new order of every column the move touched.</summary>
public sealed record MoveResult(IReadOnlyList<ColumnOrder> Columns);
