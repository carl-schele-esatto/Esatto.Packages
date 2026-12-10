namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>The board and its columns. Every method is one transaction: it changes everything or nothing.</summary>
public sealed class BoardService(IDevOpsStore store, IDevOpsUsers users)
{
    /// <summary>The whole board. The first time, when there are no columns at all, it creates <see cref="DevOpsConstants.DefaultColumns"/>.</summary>
    public BoardView Get() => store.InTransaction(data =>
    {
        if (data.Columns().Count == 0)
        {
            for (var position = 0; position < DevOpsConstants.DefaultColumns.Length; position++)
                data.Insert(new DevOpsColumnEntity { Name = DevOpsConstants.DefaultColumns[position], Position = position });
        }

        return Build(data);
    });

    /// <summary>
    /// Replaces the column list: drafts with an id are kept (and renamed), drafts without one are created, positions
    /// follow the draft order, and columns left out are deleted, but only when they hold no tickets.
    /// </summary>
    public BoardView SaveColumns(IReadOnlyList<ColumnDraft> drafts) => store.InTransaction(data =>
    {
        if (drafts.Count == 0)
            throw new DevOpsException(DevOpsError.LastColumn, "A board needs at least one column.");

        var names = new List<string>(drafts.Count);
        var seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var draft in drafts)
        {
            var name = (draft.Name ?? string.Empty).Trim();
            if (name.Length == 0)
                throw new DevOpsException(DevOpsError.NameRequired, "A column needs a name.");
            if (name.Length > DevOpsConstants.ColumnNameMaxLength)
                throw new DevOpsException(DevOpsError.NameTooLong, $"A column name can be at most {DevOpsConstants.ColumnNameMaxLength} characters.");
            if (!seenNames.Add(name))
                throw new DevOpsException(DevOpsError.NameNotUnique, $"There is more than one column called \"{name}\".");
            names.Add(name);
        }

        var existing = data.Columns().ToDictionary(column => column.Id);
        var keptIds = new HashSet<int>();
        foreach (var id in drafts.Where(draft => draft.Id.HasValue).Select(draft => draft.Id!.Value))
        {
            if (!existing.ContainsKey(id))
                throw new DevOpsException(DevOpsError.ColumnNotFound, $"Column {id} no longer exists.");
            if (!keptIds.Add(id))
                throw new DevOpsException(DevOpsError.ColumnNotFound, $"Column {id} is listed more than once.");
        }

        var removed = existing.Values.Where(column => !keptIds.Contains(column.Id)).ToList();
        foreach (var column in removed)
        {
            if (data.TicketCardsInColumn(column.Id).Count > 0)
                throw new DevOpsException(DevOpsError.ColumnNotEmpty, $"Column \"{column.Name}\" still has tickets. Move them first.");
        }

        foreach (var column in removed)
            data.DeleteColumn(column.Id);

        for (var position = 0; position < drafts.Count; position++)
        {
            if (drafts[position].Id is { } id)
            {
                var column = existing[id];
                column.Name = names[position];
                column.Position = position;
                data.Update(column);
            }
            else
            {
                data.Insert(new DevOpsColumnEntity { Name = names[position], Position = position });
            }
        }

        return Build(data);
    });

    /// <summary>
    /// A ticket can be left in a column that no longer exists: someone saved the column list without it, in the same moment someone else
    /// moved a ticket into that (then empty) column or created one in it. Such a ticket is on no column, so on no screen. It goes to
    /// the bottom of the first column, for good, in the order it had; this is not an edit, so <c>UpdatedUtc</c> stays.
    /// </summary>
    private static bool AdoptStrandedTickets(IDevOpsData data, IReadOnlyList<DevOpsColumnEntity> columns, IReadOnlyList<DevOpsTicketCard> tickets)
    {
        if (columns.Count == 0) return false;

        var columnIds = columns.Select(column => column.Id).ToHashSet();
        var stranded = tickets.Where(ticket => !columnIds.Contains(ticket.ColumnId)).OrderBy(ticket => ticket.Position).ThenBy(ticket => ticket.Id).ToList();
        if (stranded.Count == 0) return false;

        var firstId = columns[0].Id;
        var next = tickets.Where(ticket => ticket.ColumnId == firstId).Select(ticket => ticket.Position + 1).DefaultIfEmpty(0).Max();
        foreach (var ticket in stranded)
            data.SetPlacement(ticket.Id, firstId, next++);
        return true;
    }

    private BoardView Build(IDevOpsData data)
    {
        var columnList = data.Columns();
        var tickets = data.TicketCards();
        if (AdoptStrandedTickets(data, columnList, tickets)) tickets = data.TicketCards();
        var assigneeNames = users.Names(tickets.Where(ticket => ticket.AssigneeKey.HasValue).Select(ticket => ticket.AssigneeKey!.Value));
        var ticketsByColumn = tickets.ToLookup(ticket => ticket.ColumnId);

        var columns = columnList
            .Select(column => new ColumnView(
                column.Id,
                column.Name,
                ticketsByColumn[column.Id]
                    .OrderBy(ticket => ticket.Position)
                    .Select(ticket => new CardView(
                        ticket.Id,
                        ticket.Title,
                        ticket.AssigneeKey,
                        ticket.AssigneeKey is { } key ? assigneeNames.GetValueOrDefault(key, DevOpsConstants.UnknownUser) : null,
                        TagList.Parse(ticket.TagsJson),
                        ticket.Status ?? DevOpsConstants.DefaultStatus,
                        ticket.Effort ?? DevOpsConstants.NoEffort,
                        ticket.Priority ?? DevOpsConstants.NoPriority))
                    .ToList()))
            .ToList();

        return new BoardView(columns);
    }
}
