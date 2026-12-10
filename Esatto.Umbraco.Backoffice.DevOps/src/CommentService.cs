using Microsoft.Extensions.Logging;

namespace Esatto.Umbraco.Backoffice.DevOps;

/// <summary>
/// Comments on a ticket. They are plain text (the client escapes them when rendering), so unlike descriptions they are
/// stored as typed, trimmed. Anyone with the section can add one; only its author can edit or delete it.
/// </summary>
public sealed class CommentService(
    IDevOpsStore store,
    IDevOpsUsers users,
    TimeProvider time,
    IEnumerable<ITicketEventHandler>? eventHandlers = null,
    ILogger<CommentService>? logger = null)
{
    /// <summary>Adds a comment. Tells the <see cref="ITicketEventHandler"/>s afterwards that a comment was added (who and on which card, not what it says).</summary>
    public CommentView Add(int ticketId, string text)
    {
        string ticketTitle = string.Empty;

        var view = store.InTransaction(data =>
        {
            var author = users.CurrentKey
                ?? throw new DevOpsException(DevOpsError.Forbidden, "You must be signed in to comment.");
            var clean = CleanText(text);
            var ticket = data.TicketCard(ticketId)
                ?? throw new DevOpsException(DevOpsError.TicketNotFound, "That ticket no longer exists.");
            ticketTitle = ticket.Title;

            var now = time.GetUtcNow().UtcDateTime;
            var comment = new DevOpsCommentEntity
            {
                TicketId = ticketId, AuthorKey = author, Text = clean, CreatedUtc = now, UpdatedUtc = now,
            };
            data.Insert(comment);

            return View(comment);
        });

        RaiseAdded(ticketId, ticketTitle);
        return view;
    }

    /// <summary>Tells every event handler, after the commit. A handler's failure is logged and ignored: the comment is there.</summary>
    private void RaiseAdded(int ticketId, string ticketTitle)
    {
        if (eventHandlers is null) return;
        var handlers = eventHandlers.ToList();
        if (handlers.Count == 0) return;

        var actor = users.CurrentKey is { } key && users.Names([key]).TryGetValue(key, out var name) ? name : null;
        var ticketEvent = new TicketEvent(NotificationEvents.CommentAdded, ticketId, ticketTitle, actor);
        foreach (var handler in handlers)
        {
            try
            {
                handler.Handle(ticketEvent);
            }
            catch (Exception exception)
            {
                logger?.LogError(exception, "{Handler} failed for a comment on the ticket {TicketId}; the comment was added.", handler.GetType().Name, ticketId);
            }
        }
    }

    /// <summary>Changes the text and marks the comment edited. The same text again changes nothing.</summary>
    public CommentView Edit(int commentId, string text) => store.InTransaction(data =>
    {
        var comment = Find(data, commentId);
        RequireAuthor(comment);

        var clean = CleanText(text);
        if (!string.Equals(clean, comment.Text, StringComparison.Ordinal))
        {
            comment.Text = clean;
            comment.UpdatedUtc = time.GetUtcNow().UtcDateTime;
            data.Update(comment);
        }

        return View(comment);
    });

    public void Delete(int commentId) => store.InTransaction(data =>
    {
        var comment = Find(data, commentId);
        RequireAuthor(comment);
        data.DeleteComment(commentId);
        return 0;
    });

    private static DevOpsCommentEntity Find(IDevOpsData data, int id) =>
        data.Comment(id) ?? throw new DevOpsException(DevOpsError.CommentNotFound, "That comment no longer exists.");

    private void RequireAuthor(DevOpsCommentEntity comment)
    {
        if (users.CurrentKey is not { } me || me != comment.AuthorKey)
            throw new DevOpsException(DevOpsError.Forbidden, "Only the author can change a comment.");
    }

    private static string CleanText(string? text)
    {
        var clean = (text ?? string.Empty).Trim();
        if (clean.Length == 0)
            throw new DevOpsException(DevOpsError.TextRequired, "A comment can't be empty.");
        if (clean.Length > DevOpsConstants.CommentMaxLength)
            throw new DevOpsException(DevOpsError.TextTooLong, $"A comment can be at most {DevOpsConstants.CommentMaxLength} characters.");
        return clean;
    }

    private CommentView View(DevOpsCommentEntity comment) =>
        comment.ToView(users.Names([comment.AuthorKey]), users.CurrentKey);
}
