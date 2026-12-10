using Microsoft.Extensions.Logging;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Tickets: create, read, edit, move and delete. Every method is one transaction: it changes everything or nothing. Creating also tells the
/// <see cref="ITicketCreatedHandler"/>s (the TicTac activity), once the ticket is stored.
/// </summary>
public sealed class TicketService(
    IDevOpsStore store,
    IDevOpsUsers users,
    IRichTextSanitizer sanitizer,
    TimeProvider time,
    IEnumerable<ITicketCreatedHandler>? createdHandlers = null,
    ILogger<TicketService>? logger = null)
{
    /// <summary>A new ticket with just a title, at the top of the first column.</summary>
    public TicketView Create(string title)
    {
        var created = CreateStored(title);
        NotifyCreated(created);
        return created;
    }

    /// <summary>Tells each handler after the commit. A handler's failure is logged and ignored: the ticket exists, and that is what was asked for.</summary>
    private void NotifyCreated(TicketView ticket)
    {
        foreach (var handler in createdHandlers ?? [])
        {
            try
            {
                handler.TicketCreated(ticket.Id, ticket.Title);
            }
            catch (Exception exception)
            {
                logger?.LogError(exception, "{Handler} failed for the new ticket {TicketId}; the ticket was created.", handler.GetType().Name, ticket.Id);
            }
        }
    }

    private TicketView CreateStored(string title) => store.InTransaction(data =>
    {
        var author = users.CurrentKey
            ?? throw new DevOpsException(DevOpsError.Forbidden, "You must be signed in to create a ticket.");
        var cleanTitle = CleanTitle(title);
        var column = data.Columns().FirstOrDefault()
            ?? throw new DevOpsException(DevOpsError.ColumnNotFound, "The board has no column to put the ticket in.");

        var now = time.GetUtcNow().UtcDateTime;
        var ticket = new DevOpsTicketEntity
        {
            ColumnId = column.Id,
            Position = 0,
            Title = cleanTitle,
            Status = DevOpsConstants.DefaultStatus,
            CreatedByKey = author,
            CreatedUtc = now,
            UpdatedUtc = now,
        };

        var below = data.TicketCardsInColumn(column.Id);
        for (var i = 0; i < below.Count; i++)
            data.SetPlacement(below[i].Id, column.Id, i + 1);

        data.Insert(ticket);
        return View(data, ticket);
    });

    public TicketView Get(int id) => store.InTransaction(data => View(data, Find(data, id)));

    /// <summary>Saves the edit form: title, description, acceptance criteria, assignee and tags. Never changes column or position.</summary>
    public TicketView Update(int id, TicketEdit edit) => store.InTransaction(data =>
    {
        var ticket = Find(data, id);

        var title = CleanTitle(edit.Title);
        if (edit.AssigneeKey is { } assignee && !users.Exists(assignee))
            throw new DevOpsException(DevOpsError.AssigneeNotFound, "That user no longer exists.");
        var status = edit.Status is null ? ticket.Status : CleanStatus(edit.Status);
        var effort = edit.Effort is null ? ticket.Effort : CleanEffort(edit.Effort.Value);
        var priority = edit.Priority is null ? ticket.Priority : CleanPriority(edit.Priority.Value);
        var tagsJson = TagList.Format(CleanTags(edit.Tags));
        if (tagsJson.Length > DevOpsConstants.TagsStorageMaxLength)
            throw new DevOpsException(DevOpsError.TagTooLong, "The tags are too long together.");
        var description = CleanContent(edit.Description);
        var acceptanceCriteria = CleanContent(edit.AcceptanceCriteria);

        ticket.Title = title;
        ticket.Description = description;
        ticket.AcceptanceCriteria = acceptanceCriteria;
        ticket.AssigneeKey = edit.AssigneeKey;
        ticket.TagsJson = tagsJson;
        ticket.Status = status;
        ticket.Effort = effort;
        ticket.Priority = priority;
        ticket.UpdatedUtc = time.GetUtcNow().UtcDateTime;
        data.Update(ticket);

        return View(data, ticket);
    });

    /// <summary>
    /// Puts the ticket at <paramref name="index"/> in the column (clamped to the column), renumbers the columns it left and
    /// entered, and says what order each now has. A move is not an edit: <c>UpdatedUtc</c> stays.
    /// </summary>
    public MoveResult Move(int id, int columnId, int index) => store.InTransaction(data =>
    {
        var ticket = FindCard(data, id);
        _ = data.Column(columnId)
            ?? throw new DevOpsException(DevOpsError.ColumnNotFound, "That column no longer exists.");

        var sourceId = ticket.ColumnId;
        var left = data.TicketCardsInColumn(sourceId).Where(other => other.Id != id).ToList();
        var entered = sourceId == columnId ? left : data.TicketCardsInColumn(columnId).Where(other => other.Id != id).ToList();

        entered.Insert(Math.Clamp(index, 0, entered.Count), ticket);
        Place(data, columnId, entered);

        var orders = new List<ColumnOrder>();
        if (sourceId != columnId)
        {
            Place(data, sourceId, left);
            orders.Add(new ColumnOrder(sourceId, left.Select(other => other.Id).ToList()));
        }

        orders.Add(new ColumnOrder(columnId, entered.Select(other => other.Id).ToList()));
        return new MoveResult(orders);
    });

    /// <summary>Deletes the ticket and its comments, and closes the gap it leaves in its column.</summary>
    public void Delete(int id) => store.InTransaction(data =>
    {
        var ticket = FindCard(data, id);
        data.DeleteTicket(id);
        Place(data, ticket.ColumnId, data.TicketCardsInColumn(ticket.ColumnId));
        return 0;
    });

    private static DevOpsTicketEntity Find(IDevOpsData data, int id) =>
        data.Ticket(id) ?? throw new DevOpsException(DevOpsError.TicketNotFound, "That ticket no longer exists.");

    private static DevOpsTicketCard FindCard(IDevOpsData data, int id) =>
        data.TicketCard(id) ?? throw new DevOpsException(DevOpsError.TicketNotFound, "That ticket no longer exists.");

    /// <summary>
    /// Puts the tickets in <paramref name="columnId"/> at positions 0..n-1 in list order, writing only the ones whose column or position
    /// is not already that. Only the place is written: the text of a ticket (which can hold pictures) is never read or rewritten here.
    /// </summary>
    private static void Place(IDevOpsData data, int columnId, IReadOnlyList<DevOpsTicketCard> inOrder)
    {
        for (var position = 0; position < inOrder.Count; position++)
        {
            var card = inOrder[position];
            if (card.ColumnId == columnId && card.Position == position) continue;
            data.SetPlacement(card.Id, columnId, position);
        }
    }

    private static string CleanStatus(string status) =>
        DevOpsConstants.Statuses.Contains(status, StringComparer.Ordinal)
            ? status
            : throw new DevOpsException(DevOpsError.InvalidStatus, "That status does not exist.");

    /// <summary>The stored value for a story-point choice: null (not estimated) for <see cref="DevOpsConstants.NoEffort"/>, else the point value if it is on the scale.</summary>
    private static int? CleanEffort(int points) =>
        points == DevOpsConstants.NoEffort ? null
        : DevOpsConstants.EffortPoints.Contains(points) ? points
        : throw new DevOpsException(DevOpsError.InvalidEffort, $"Story points can be {string.Join(", ", DevOpsConstants.EffortPoints)}.");

    /// <summary>The stored value for a priority choice: null (not set) for <see cref="DevOpsConstants.NoPriority"/>, else the level if it is 1 to 5.</summary>
    private static int? CleanPriority(int level) =>
        level == DevOpsConstants.NoPriority ? null
        : DevOpsConstants.PriorityLevels.Contains(level) ? level
        : throw new DevOpsException(DevOpsError.InvalidPriority, $"A priority can be {DevOpsConstants.PriorityLevels[0]} (highest) to {DevOpsConstants.PriorityLevels[^1]} (lowest).");

    private static string CleanTitle(string? title)
    {
        var clean = (title ?? string.Empty).Trim();
        if (clean.Length == 0)
            throw new DevOpsException(DevOpsError.TitleRequired, "A ticket needs a title.");
        if (clean.Length > DevOpsConstants.TitleMaxLength)
            throw new DevOpsException(DevOpsError.TitleTooLong, $"A title can be at most {DevOpsConstants.TitleMaxLength} characters.");
        return clean;
    }

    /// <summary>Trimmed, without empties, without case-insensitive repeats (the first spelling wins).</summary>
    private static List<string> CleanTags(IReadOnlyList<string>? tags)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var clean = new List<string>();
        foreach (var raw in tags ?? [])
        {
            var tag = (raw ?? string.Empty).Trim();
            if (tag.Length == 0) continue;
            if (tag.Length > DevOpsConstants.TagMaxLength)
                throw new DevOpsException(DevOpsError.TagTooLong, $"A tag can be at most {DevOpsConstants.TagMaxLength} characters.");
            if (seen.Add(tag)) clean.Add(tag);
        }

        if (clean.Count > DevOpsConstants.MaxTags)
            throw new DevOpsException(DevOpsError.TooManyTags, $"A ticket can have at most {DevOpsConstants.MaxTags} tags.");
        return clean;
    }

    /// <summary>
    /// The sanitizer's output, which is what is stored and what the limits apply to: the text without its pictures, and the whole. What would
    /// make the parser work too hard is refused first, by its size alone, so a request cannot make the server spend minutes before it is told no.
    /// </summary>
    private string CleanContent(string? html)
    {
        var shape = RichTextSize.Measure(html);
        if (shape.MarkupLength > DevOpsConstants.MaxMarkupLength)
            throw new DevOpsException(DevOpsError.ContentTooLong, $"The text can be at most {DevOpsConstants.RichTextMaxLength} characters.");
        if (shape.Tags > DevOpsConstants.MaxTagsPerField || shape.Links > DevOpsConstants.MaxLinksPerField)
            throw new DevOpsException(DevOpsError.ContentTooComplex, $"The text has too many elements: at most {DevOpsConstants.MaxTagsPerField} tags and {DevOpsConstants.MaxLinksPerField} links.");

        var clean = sanitizer.Sanitize(html) ?? string.Empty;
        if (clean.Length > DevOpsConstants.RichTextTotalMaxLength || RichTextSize.TextLength(clean) > DevOpsConstants.RichTextMaxLength)
            throw new DevOpsException(DevOpsError.ContentTooLong, $"The text can be at most {DevOpsConstants.RichTextMaxLength} characters.");
        return clean;
    }

    private TicketView View(IDevOpsData data, DevOpsTicketEntity ticket)
    {
        var comments = data.Comments(ticket.Id);
        var keys = comments.Select(comment => comment.AuthorKey).Append(ticket.CreatedByKey);
        if (ticket.AssigneeKey is { } assignee) keys = keys.Append(assignee);
        var names = users.Names(keys);

        string NameOf(Guid key) => names.GetValueOrDefault(key, DevOpsConstants.UnknownUser);

        var current = users.CurrentKey;
        return new TicketView(
            ticket.Id,
            ticket.Title,
            ticket.Description ?? string.Empty,
            ticket.AcceptanceCriteria ?? string.Empty,
            ticket.ColumnId,
            ticket.AssigneeKey,
            ticket.AssigneeKey is { } key ? NameOf(key) : null,
            TagList.Parse(ticket.TagsJson),
            ticket.Status ?? DevOpsConstants.DefaultStatus,
            ticket.Effort ?? DevOpsConstants.NoEffort,
            ticket.Priority ?? DevOpsConstants.NoPriority,
            ticket.CreatedByKey,
            NameOf(ticket.CreatedByKey),
            ticket.CreatedUtc,
            ticket.UpdatedUtc,
            comments.Select(comment => comment.ToView(names, current)).ToList());
    }
}
