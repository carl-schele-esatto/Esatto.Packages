namespace Esatto.Umbraco.Backoffice.DevOps.Tests;

/// <summary>
/// The store the service tests run on. It keeps the promises the real one makes: ids only go up and are never reused,
/// a transaction that throws changes nothing, deleting a ticket deletes its comments, lists come back in the
/// documented order, and what you read is a copy, so a change counts only once you <c>Update</c> it.
/// Stricter than the database in one way: updating or deleting a row that is not there throws, to surface service bugs.
/// </summary>
public sealed class InMemoryDevOpsStore : IDevOpsStore
{
    private List<DevOpsColumnEntity> _columns = [];
    private List<DevOpsTicketEntity> _tickets = [];
    private List<DevOpsCommentEntity> _comments = [];
    private int _lastColumnId;
    private int _lastTicketId;
    private int _lastCommentId;

    public T InTransaction<T>(Func<IDevOpsData, T> work)
    {
        var columns = _columns.Select(Copy).ToList();
        var tickets = _tickets.Select(Copy).ToList();
        var comments = _comments.Select(Copy).ToList();
        var (lastColumnId, lastTicketId, lastCommentId) = (_lastColumnId, _lastTicketId, _lastCommentId);

        try
        {
            return work(new Data(this));
        }
        catch
        {
            (_columns, _tickets, _comments) = (columns, tickets, comments);
            (_lastColumnId, _lastTicketId, _lastCommentId) = (lastColumnId, lastTicketId, lastCommentId);
            throw;
        }
    }

    private sealed class Data(InMemoryDevOpsStore store) : IDevOpsData
    {
        public IReadOnlyList<DevOpsColumnEntity> Columns() =>
            store._columns.OrderBy(column => column.Position).ThenBy(column => column.Id).Select(Copy).ToList();

        public DevOpsColumnEntity? Column(int id) => store._columns.Where(column => column.Id == id).Select(Copy).SingleOrDefault();

        public int Insert(DevOpsColumnEntity column)
        {
            column.Id = ++store._lastColumnId;
            store._columns.Add(Copy(column));
            return column.Id;
        }

        public void Update(DevOpsColumnEntity column) => Replace(store._columns, column, column.Id, e => e.Id);

        public void DeleteColumn(int id) => Remove(store._columns, id, e => e.Id);

        public IReadOnlyList<DevOpsTicketCard> TicketCards() =>
            store._tickets.OrderBy(ticket => ticket.ColumnId).ThenBy(ticket => ticket.Position).ThenBy(ticket => ticket.Id).Select(ToCard).ToList();

        public IReadOnlyList<DevOpsTicketCard> TicketCardsInColumn(int columnId) =>
            store._tickets.Where(ticket => ticket.ColumnId == columnId)
                .OrderBy(ticket => ticket.Position).ThenBy(ticket => ticket.Id).Select(ToCard).ToList();

        public DevOpsTicketCard? TicketCard(int id) => store._tickets.Where(ticket => ticket.Id == id).Select(ToCard).SingleOrDefault();

        public void SetPlacement(int ticketId, int columnId, int position)
        {
            var index = store._tickets.FindIndex(ticket => ticket.Id == ticketId);
            if (index < 0) throw new InvalidOperationException($"{nameof(DevOpsTicketEntity)} {ticketId} is not in the store.");
            store._tickets[index].ColumnId = columnId;
            store._tickets[index].Position = position;
        }

        private static DevOpsTicketCard ToCard(DevOpsTicketEntity ticket) =>
            new(ticket.Id, ticket.ColumnId, ticket.Position, ticket.Title, ticket.AssigneeKey, ticket.TagsJson, ticket.Status, ticket.Effort, ticket.Priority);

        public DevOpsTicketEntity? Ticket(int id) => store._tickets.Where(ticket => ticket.Id == id).Select(Copy).SingleOrDefault();

        public int Insert(DevOpsTicketEntity ticket)
        {
            ticket.Id = ++store._lastTicketId;
            store._tickets.Add(Copy(ticket));
            return ticket.Id;
        }

        public void Update(DevOpsTicketEntity ticket) => Replace(store._tickets, ticket, ticket.Id, e => e.Id);

        public void DeleteTicket(int id)
        {
            Remove(store._tickets, id, e => e.Id);
            store._comments.RemoveAll(comment => comment.TicketId == id);
        }

        public IReadOnlyList<DevOpsCommentEntity> Comments(int ticketId) =>
            store._comments.Where(comment => comment.TicketId == ticketId)
                .OrderBy(comment => comment.CreatedUtc).ThenBy(comment => comment.Id).Select(Copy).ToList();

        public DevOpsCommentEntity? Comment(int id) => store._comments.Where(comment => comment.Id == id).Select(Copy).SingleOrDefault();

        public int Insert(DevOpsCommentEntity comment)
        {
            comment.Id = ++store._lastCommentId;
            store._comments.Add(Copy(comment));
            return comment.Id;
        }

        public void Update(DevOpsCommentEntity comment) => Replace(store._comments, comment, comment.Id, e => e.Id);

        public void DeleteComment(int id) => Remove(store._comments, id, e => e.Id);

        private static void Replace<T>(List<T> rows, T entity, int id, Func<T, int> idOf) where T : class
        {
            var index = rows.FindIndex(row => idOf(row) == id);
            if (index < 0) throw new InvalidOperationException($"{typeof(T).Name} {id} is not in the store.");
            rows[index] = Copy(entity);
        }

        private static void Remove<T>(List<T> rows, int id, Func<T, int> idOf)
        {
            if (rows.RemoveAll(row => idOf(row) == id) == 0)
                throw new InvalidOperationException($"{typeof(T).Name} {id} is not in the store.");
        }
    }

    private static T Copy<T>(T entity) where T : class => entity switch
    {
        DevOpsColumnEntity c => (T)(object)new DevOpsColumnEntity { Id = c.Id, Name = c.Name, Position = c.Position },
        DevOpsTicketEntity t => (T)(object)new DevOpsTicketEntity
        {
            Id = t.Id, ColumnId = t.ColumnId, Position = t.Position, Title = t.Title, Description = t.Description,
            AcceptanceCriteria = t.AcceptanceCriteria, AssigneeKey = t.AssigneeKey, TagsJson = t.TagsJson, Status = t.Status, Effort = t.Effort, Priority = t.Priority,
            CreatedByKey = t.CreatedByKey, CreatedUtc = t.CreatedUtc, UpdatedUtc = t.UpdatedUtc,
        },
        DevOpsCommentEntity m => (T)(object)new DevOpsCommentEntity
        {
            Id = m.Id, TicketId = m.TicketId, AuthorKey = m.AuthorKey, Text = m.Text, CreatedUtc = m.CreatedUtc, UpdatedUtc = m.UpdatedUtc,
        },
        _ => throw new NotSupportedException(typeof(T).Name),
    };
}
